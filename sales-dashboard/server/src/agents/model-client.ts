// Model client: one JSON completion per call, against the Azure OpenAI v1 API (/openai/v1/chat/completions).
// `stream` returns the same result but reports the text as it is written, so a dashboard can render while the model writes it.
// The v1 API needs no api-version parameter. The key is read from the environment and only ever sent to Azure.
// Agents depend on the ModelClient interface, so another client can be substituted.

export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export type ResponseFormat =
  | { type: 'json_object' }
  | { type: 'json_schema'; json_schema: { name: string; strict: true; schema: Record<string, unknown> } };

export type ModelRequest = {
  /** Which configured deployment to use. */
  role: 'intent' | 'dashboard';
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  responseFormat: ResponseFormat;
  reasoningEffort?: ReasoningEffort;
  maxCompletionTokens: number;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type ModelUsage = { prompt: number; completion: number; reasoning: number; cached: number; total: number };
export type ModelResponse = { content: string; model: string; deployment: string; usage: ModelUsage; ms: number };

export interface ModelClient {
  complete(req: ModelRequest): Promise<ModelResponse>;
  /** Like complete, calling onText with each piece of the answer as it arrives. Optional: callers fall back to complete. */
  stream?(req: ModelRequest, onText: (text: string) => void): Promise<ModelResponse>;
}

/** Streams when the client can, otherwise completes and reports the whole answer at once. */
export async function completeStreaming(client: ModelClient, req: ModelRequest, onText: (text: string) => void): Promise<ModelResponse> {
  if (client.stream) return client.stream(req, onText);
  const res = await client.complete(req);
  onText(res.content);
  return res;
}

export type AiErrorCode = 'not_configured' | 'timeout' | 'cancelled' | 'rate_limited' | 'http' | 'refusal' | 'truncated' | 'invalid_output';

export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly status?: number;
  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export type AzureOpenAiConfig = {
  endpoint: string;
  apiKey: string;
  deployments: { intent: string; dashboard: string };
};

/** Reads the Azure OpenAI settings from the environment. Returns null when any required setting is missing. */
export function readAzureOpenAiConfig(env: NodeJS.ProcessEnv = process.env): AzureOpenAiConfig | null {
  const endpoint = env.AZURE_OPENAI_ENDPOINT?.trim();
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim();
  const intent = env.AZURE_OPENAI_INTENT_DEPLOYMENT?.trim();
  const dashboard = env.AZURE_OPENAI_DASHBOARD_DEPLOYMENT?.trim() || intent;
  if (!endpoint || !apiKey || !intent || !dashboard) return null;
  return { endpoint: endpoint.replace(/\/+$/, ''), apiKey, deployments: { intent, dashboard } };
}

const DEFAULT_TIMEOUT_MS = 90_000;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

/** One server-sent chunk of a streamed completion; the last one carries the usage. */
type StreamChunk = {
  model?: string;
  choices?: { delta?: { content?: string | null; refusal?: string | null }; finish_reason?: string | null }[];
  usage?: ChatCompletion['usage'];
};

type ChatCompletion = {
  model?: string;
  choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: { code?: string; message?: string };
};

export class AzureOpenAiClient implements ModelClient {
  private readonly config: AzureOpenAiConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: AzureOpenAiConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  async complete(req: ModelRequest): Promise<ModelResponse> {
    const deployment = this.config.deployments[req.role];
    const started = performance.now();
    const res = await this.send(this.body(req, deployment), req);
    return this.parse(await res.json() as ChatCompletion, deployment, started);
  }

  async stream(req: ModelRequest, onText: (text: string) => void): Promise<ModelResponse> {
    const deployment = this.config.deployments[req.role];
    const started = performance.now();
    const res = await this.send({ ...this.body(req, deployment), stream: true, stream_options: { include_usage: true } }, req);
    if (!res.body) throw new AiError('invalid_output', 'The model returned no stream.');
    let content = '';
    let refusal = '';
    let finish: string | null | undefined;
    let model: string | undefined;
    let usage: ChatCompletion['usage'];
    const decoder = new TextDecoder();
    let buffer = '';
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          const chunk = JSON.parse(data) as StreamChunk;
          // Azure sends an empty model name on its first streamed chunk; keep the first real one.
          if (chunk.model) model ??= chunk.model;
          if (chunk.usage) usage = chunk.usage;
          const choice = chunk.choices?.[0];
          if (!choice) continue;
          if (choice.finish_reason) finish = choice.finish_reason;
          if (choice.delta?.refusal) refusal += choice.delta.refusal;
          if (choice.delta?.content) { content += choice.delta.content; onText(choice.delta.content); }
        }
      }
    } catch (e) {
      if (req.signal?.aborted) throw new AiError('cancelled', 'The request was cancelled.');
      if (e instanceof AiError) throw e;
      throw new AiError('http', `The answer stream from Azure OpenAI broke off: ${(e as Error).message}`);
    }
    return this.parse({ model, usage, choices: [{ finish_reason: finish ?? undefined, message: { content, ...(refusal ? { refusal } : {}) } }] }, deployment, started);
  }

  private body(req: ModelRequest, deployment: string) {
    return {
      model: deployment,
      messages: [{ role: 'system', content: req.system }, ...req.messages],
      response_format: req.responseFormat,
      max_completion_tokens: req.maxCompletionTokens,
      ...(req.reasoningEffort ? { reasoning_effort: req.reasoningEffort } : {})
    };
  }

  /** Posts the request, retrying once when Azure is busy. Returns only an OK response. */
  private async send(body: unknown, req: ModelRequest): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      const res = await this.post(body, req);
      if (res.ok) return res;
      const detail = await res.json().catch(() => ({})) as ChatCompletion;
      if (attempt === 1 && RETRYABLE.has(res.status)) {
        const wait = Math.min(Number(res.headers.get('retry-after') ?? 2) * 1000 || 2000, 5000);
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      const message = detail.error?.message ?? `Azure OpenAI returned HTTP ${res.status}.`;
      // Azure's content filter blocks some prompts outright (for example prompt-injection attempts): that is a refusal, not an outage.
      if (res.status === 400 && detail.error?.code === 'content_filter') throw new AiError('refusal', message, res.status);
      throw new AiError(res.status === 429 ? 'rate_limited' : 'http', message, res.status);
    }
  }

  private async post(body: unknown, req: ModelRequest): Promise<Response> {
    const timeout = AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
    try {
      return await this.fetchImpl(`${this.config.endpoint}/openai/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'api-key': this.config.apiKey },
        body: JSON.stringify(body),
        signal
      });
    } catch (e) {
      if (req.signal?.aborted) throw new AiError('cancelled', 'The request was cancelled.');
      if (timeout.aborted) throw new AiError('timeout', `The model did not answer within ${Math.round((req.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000)} s.`);
      throw new AiError('http', `Could not reach Azure OpenAI: ${(e as Error).message}`);
    }
  }

  private parse(data: ChatCompletion, deployment: string, started: number): ModelResponse {
    const choice = data.choices?.[0];
    if (choice?.message?.refusal) throw new AiError('refusal', choice.message.refusal);
    if (choice?.finish_reason === 'length') throw new AiError('truncated', 'The model ran out of output tokens before finishing.');
    const content = choice?.message?.content;
    if (!content) throw new AiError('invalid_output', 'The model returned an empty answer.');
    const u = data.usage ?? {};
    return {
      content,
      model: data.model || deployment,
      deployment,
      ms: Math.round(performance.now() - started),
      usage: {
        prompt: u.prompt_tokens ?? 0,
        completion: u.completion_tokens ?? 0,
        reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0,
        cached: u.prompt_tokens_details?.cached_tokens ?? 0,
        total: u.total_tokens ?? 0
      }
    };
  }
}

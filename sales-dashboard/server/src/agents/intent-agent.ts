// Intent agent: classifies the user's message and, for a dashboard request, states the intent in one sentence.
// It never sees query results, so it cannot put a figure in front of the user.
import { z } from 'zod';
import { AiError, type ModelClient, type ModelUsage } from './model-client.ts';
import { INTENT_ACTIONS, INTENT_RESPONSE_FORMAT, INTENT_TYPES, intentSystemPrompt } from './prompts.ts';

export type ConversationTurn = { question: string; intent?: string; action?: 'new' | 'edit' };

const IntentResultSchema = z.object({
  type: z.enum(INTENT_TYPES),
  /** For a dashboard request: change the dashboard on screen, or build a new one. */
  action: z.enum(INTENT_ACTIONS).default('new'),
  intent: z.string().max(400),
  reply: z.string().max(600),
  suggestions: z.array(z.string().max(160)).max(3)
});
export type IntentResult = z.infer<typeof IntentResultSchema>;

export type AgentCall = { agent: 'intent' | 'dashboard'; attempt: number; model: string; deployment: string; ms: number; usage: ModelUsage };

const SYSTEM = intentSystemPrompt();

/** Earlier turns, oldest first, so a follow-up ("now by channel") is read in context. At most the last three. */
function historyMessages(history: ConversationTurn[]) {
  return history.slice(-3).flatMap((t) => [
    { role: 'user' as const, content: t.question },
    { role: 'assistant' as const, content: JSON.stringify({ type: 'dashboard', action: t.action ?? 'new', intent: t.intent ?? '', reply: '', suggestions: [] }) }
  ]);
}

/** The dashboard on screen, by title and summary only, so the model can tell a change to it from a new question. */
export type CurrentDashboard = { title: string; summary: string };

function latestMessage(question: string, current?: CurrentDashboard): string {
  if (!current) return question;
  return `${question}\n\n(Current dashboard: "${current.title}". ${current.summary})`;
}

export async function classifyMessage(client: ModelClient, question: string, history: ConversationTurn[] = [], signal?: AbortSignal, current?: CurrentDashboard): Promise<{ result: IntentResult; call: AgentCall }> {
  const res = await client.complete({
    role: 'intent',
    system: SYSTEM,
    messages: [...historyMessages(history), { role: 'user', content: latestMessage(question, current) }],
    responseFormat: INTENT_RESPONSE_FORMAT,
    // Sorting a message needs no reasoning: without it the router answers in about a second instead of several,
    // so the dashboard starts streaming sooner.
    reasoningEffort: 'none',
    maxCompletionTokens: 2_000,
    timeoutMs: 45_000,
    signal
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(res.content);
  } catch {
    throw new AiError('invalid_output', 'The intent model did not return JSON.');
  }
  const result = IntentResultSchema.safeParse(parsed);
  if (!result.success) throw new AiError('invalid_output', `The intent model's answer did not match the expected shape: ${result.error.issues[0]?.message}`);
  if (result.data.type === 'dashboard' && !result.data.intent.trim()) {
    throw new AiError('invalid_output', 'The intent model classified a dashboard request without stating the intent.');
  }
  // "edit" only means something when there is a dashboard to change.
  const data = { ...result.data, action: result.data.type === 'dashboard' && current ? result.data.action : 'new' as const };
  return { result: data, call: { agent: 'intent', attempt: 1, model: res.model, deployment: res.deployment, ms: res.ms, usage: res.usage } };
}

// Client for the dashboard streams (Server-Sent Events). One reader for every endpoint: the reference dashboard (GET),
// AI generation, data refresh and version restore (POST). Each event is handed to the caller as it arrives.
import type { GuardEntry } from '@sales/a2ui/component-guard';
import type { DashboardDocument } from '@sales/a2ui/types';

export type ModelUsage = { prompt: number; completion: number; reasoning: number; cached: number; total: number };

export type LogEntry =
  | { kind: 'model'; at: number; agent: 'intent' | 'dashboard'; attempt: number; model: string; ms: number; usage: ModelUsage }
  | { kind: 'plan_issue'; at: number; message: string }
  | { kind: 'guard'; at: number; entry: GuardEntry }
  | { kind: 'query'; at: number; path: string; tool: string; ms: number; rows: number; notes: string[] }
  | { kind: 'query_failed'; at: number; path: string; tool: string; ms: number; code: string; message: string; details?: string[] };

export type Summary = { ms: number; messages: number; components: number; queries: number; failed: number; scope: string };
export type IntentResult = {
  type: 'dashboard' | 'export' | 'definition' | 'missing_data' | 'ambiguous' | 'out_of_scope' | 'unsafe';
  /** For a dashboard request: change the dashboard on screen, or build a new one. */
  action: 'new' | 'edit';
  intent: string;
  reply: string;
  suggestions: string[];
};
/** The dashboard being streamed: a new one (`create`), or a change to the one on screen (`edit`, `restore`). */
export type PlanEvent = {
  mode: 'create' | 'edit' | 'restore';
  document: DashboardDocument;
  changed?: { components: string[]; queries: string[]; unchanged: number };
};
export type { DashboardDocument };
export type ConversationTurn = { question: string; intent?: string; action?: 'new' | 'edit' };

export type StreamHandlers = {
  onA2ui?: (message: Record<string, unknown>) => void;
  onLog?: (entry: LogEntry) => void;
  onStatus?: (status: { stage: string; message: string }) => void;
  onIntent?: (intent: IntentResult) => void;
  /** The new dashboard as the AI writes it: its title once known, and how many components and queries so far. */
  onDraft?: (draft: { title?: string; components: number; queries: number }) => void;
  onPlan?: (plan: PlanEvent) => void;
  onDone?: (summary: Summary) => void;
  onError?: (message: string) => void;
  /** The session ended (signed out elsewhere, or expired). */
  onSignedOut?: () => void;
};

const UNREACHABLE = 'Couldn\'t reach the sales server. Check your connection and try again. If you run the app yourself, start the server with "npm start".';
const TIMED_OUT = 'The connection to the server timed out. Try again.';
/** Answers from a proxy or tunnel in front of the server: the request may succeed when sent again. */
const TRANSIENT = new Set([408, 502, 503, 504]);

function dispatch(event: string, data: string, h: StreamHandlers) {
  const value = JSON.parse(data);
  switch (event) {
    case 'a2ui': return h.onA2ui?.(value);
    case 'log': return h.onLog?.(value);
    case 'status': return h.onStatus?.(value);
    case 'intent': return h.onIntent?.(value);
    case 'draft': return h.onDraft?.(value);
    case 'plan': return h.onPlan?.(value);
    case 'done': return h.onDone?.(value);
    case 'error': return h.onError?.(value.message);
  }
}

/** Sends the request; when `retry` is set, sends it once more after a dropped connection or a proxy timeout. */
async function send(request: () => Promise<Response>, retry: boolean, signal?: AbortSignal): Promise<Response | 'unreachable'> {
  for (let attempt = 0; ; attempt++) {
    const last = !retry || attempt > 0;
    try {
      const res = await request();
      if (last || !TRANSIENT.has(res.status)) return res;
    } catch {
      if (last || signal?.aborted) return 'unreachable';
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    if (signal?.aborted) return 'unreachable';
  }
}

/**
 * Reads an SSE response to the end. Resolves when the stream closes; reports HTTP and network errors through onError.
 * Requests that only read (never an AI request) are sent again once after a dropped connection or a timeout.
 */
async function readStream(request: () => Promise<Response>, h: StreamHandlers, signal?: AbortSignal, retry = true): Promise<void> {
  const res = await send(request, retry, signal);
  if (res === 'unreachable') {
    if (!signal?.aborted) h.onError?.(UNREACHABLE);
    return;
  }
  if (res.status === 401) {
    h.onSignedOut?.();
    return;
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    h.onError?.(body?.error ?? (TRANSIENT.has(res.status) ? TIMED_OUT : res.status >= 500 ? UNREACHABLE : `The server answered ${res.status}.`));
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let end: number;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = /^event: (.+)$/m.exec(frame)?.[1];
        const data = /^data: (.+)$/m.exec(frame)?.[1];
        if (event && data) dispatch(event, data, h);
      }
    }
  } catch {
    if (!signal?.aborted) h.onError?.('The connection to the server was interrupted. Try again.');
  }
}

const postJson = (url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });

/** The reference dashboard. `part: 'data'` asks for data only, for a surface the page already has. */
export const openReferenceDashboard = (part: 'all' | 'data', h: StreamHandlers, signal?: AbortSignal) =>
  readStream(() => fetch(`/api/dashboards/reference/stream?part=${part}`, { signal }), h, signal);

/**
 * Asks about sales with Azure OpenAI. With the dashboard on screen, a follow-up that changes it streams only the
 * changes to that surface; a new question streams a new dashboard.
 */
export const generateDashboard = (question: string, history: ConversationTurn[], dashboard: DashboardDocument | null, h: StreamHandlers, signal?: AbortSignal) =>
  readStream(() => postJson('/api/dashboards/generate', { question, history, ...(dashboard ? { dashboard } : {}) }, signal), h, signal, false);

/** Re-runs a dashboard's queries in the signed-in account's scope: new data for the same layout. */
export const refreshDashboard = (dashboard: DashboardDocument, h: StreamHandlers, signal?: AbortSignal) =>
  readStream(() => postJson('/api/dashboards/refresh', { surfaceId: dashboard.surfaceId, queries: dashboard.queries }, signal), h, signal);

/** Brings the surface on screen to another version of the same dashboard (undo, redo): only the differences are sent. */
/** A dashboard opened again (saved, or built earlier this session): the same layout on a new surface, with fresh data. */
export const openDashboard = (dashboard: DashboardDocument, unsupportedPart: boolean, h: StreamHandlers, signal?: AbortSignal) =>
  readStream(() => postJson('/api/dashboards/open', { document: dashboard, ...(unsupportedPart ? { unsupportedPart: true } : {}) }, signal), h, signal);

export const restoreDashboard = (current: DashboardDocument, target: DashboardDocument, h: StreamHandlers, signal?: AbortSignal) =>
  readStream(() => postJson('/api/dashboards/restore', { current, target }, signal), h, signal);

export type DashboardFilters = { range?: 'last_month' | 'last_quarter' | 'ytd' | 'last_12_months'; region?: string | null; channel?: string | null };

/** Applies a period, region or channel to the dashboard on screen. The server rewrites the queries; the AI is not called. */
export const filterDashboard = (current: DashboardDocument, filters: DashboardFilters, h: StreamHandlers, signal?: AbortSignal) =>
  readStream(() => postJson('/api/dashboards/filter', { current, filters }, signal), h, signal);

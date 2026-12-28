// The facts the Build log screen shows, worked out from what the page received for the last build: model calls,
// guard log, query log and the A2UI messages. Nothing here is estimated; a step with no record shows as not run.
import type { DashboardDocument } from '@sales/a2ui/types';
import type { GuardEntry } from '@sales/a2ui/component-guard';
import type { LogEntry, Summary } from '../api/dashboard-stream';
import type { StreamRecord } from './stream-records';

type ModelCall = Extract<LogEntry, { kind: 'model' }>;
type QueryEntry = Extract<LogEntry, { kind: 'query' | 'query_failed' }>;

export type ComponentRow = { id: string; component: string; data: string; status: 'passed' | 'changed' | 'dropped'; note: string };
export type QueryRow = { name: string; tool: string; inputs: string; rows: number | null; ms: number; path: string; failed?: string };
export type Step = { name: string; detail: string; ms: number | null; state: 'done' | 'failed' | 'skipped' };

type Component = Record<string, unknown> & { id: string; component: string };

const SHOWS_DATA = (c: string) => c.startsWith('Syncfusion') || c === 'KpiTile';

/** Where a component takes its data from: its own binding, or its first series' binding. */
function dataPath(c: Component): string {
  const path = (v: unknown) => (v && typeof v === 'object' && typeof (v as { path?: unknown }).path === 'string' ? (v as { path: string }).path : '');
  return path(c.data) || path(c.dataSource) || path((c.series as unknown[] | undefined)?.[0] && (c.series as Record<string, unknown>[])[0].dataSource) || '';
}

export function componentRows(doc: DashboardDocument | null, guard: GuardEntry[]): ComponentRow[] {
  const byId = new Map(guard.map((g) => [g.id, g]));
  const rows: ComponentRow[] = ((doc?.components ?? []) as Component[]).filter((c) => SHOWS_DATA(c.component)).map((c) => {
    const g = byId.get(c.id);
    const changes = [g?.removed.length ? `removed ${g.removed.join(', ')}` : '', ...(g?.notes ?? [])].filter(Boolean);
    return { id: c.id, component: c.component, data: dataPath(c), status: changes.length ? 'changed' : 'passed', note: changes.join('; ') };
  });
  for (const g of guard) if (g.dropped) rows.push({ id: g.id, component: g.component, data: '', status: 'dropped', note: g.dropped });
  return rows;
}

/** A short reading of a query's inputs, such as "last_quarter · by region". */
function inputs(args: Record<string, unknown> | undefined): string {
  if (!args) return '';
  return Object.entries(args).filter(([, v]) => v !== undefined && v !== null && typeof v !== 'object').map(([k, v]) => (k === 'range' ? String(v) : `${k} ${String(v)}`)).join(' · ');
}

export function queryRows(doc: DashboardDocument | null, log: QueryEntry[]): QueryRow[] {
  const planned = new Map((doc?.queries ?? []).map((q) => [q.path, q]));
  return log.map((e) => {
    const q = planned.get(e.path);
    return {
      name: e.path.replace('/data/', ''), tool: e.tool, inputs: inputs(q?.args as Record<string, unknown> | undefined), path: e.path, ms: e.ms,
      rows: e.kind === 'query' ? e.rows : null, failed: e.kind === 'query_failed' ? e.message : undefined
    };
  });
}

export function buildFacts(input: { calls: ModelCall[]; records: StreamRecord[]; queries: QueryEntry[]; guard: GuardEntry[]; summary: Summary | null }) {
  const { calls, records, queries, guard, summary } = input;
  const sum = (agent: 'intent' | 'dashboard') => calls.filter((c) => c.agent === agent);
  const ms = (list: ModelCall[]) => (list.length ? list.reduce((t, c) => t + c.ms, 0) : null);
  const firstPart = records.find((r) => r.kind === 'updateComponents');
  const last = records.at(-1);
  const dropped = guard.filter((g) => g.dropped).length;
  const changed = guard.filter((g) => !g.dropped && (g.removed.length || g.notes?.length)).length;
  const failed = queries.filter((q) => q.kind === 'query_failed').length;
  const intent = sum('intent');
  const dashboard = sum('dashboard');
  const steps: Step[] = [
    { name: 'Router', detail: intent.length ? 'Read the question and decided what kind of answer it needs. No data.' : 'Not called: this dashboard was opened again, not asked for.', ms: ms(intent), state: intent.length ? 'done' : 'skipped' },
    { name: 'Dashboard model', detail: dashboard.length ? `Chose components, layout and named queries${dashboard.length > 1 ? `, with ${dashboard.length - 1} repair` : ''}. Saw table and column names only.` : 'Not called: the layout came from a saved or earlier version.', ms: ms(dashboard), state: dashboard.length ? 'done' : 'skipped' },
    { name: 'Checks', detail: dropped || changed ? `${dropped} dropped, ${changed} changed against the catalog schemas.` : 'Every component passed the catalog schemas.', ms: null, state: 'done' },
    { name: 'Query queue', detail: queries.length ? `${queries.length - failed} of ${queries.length} read-only queries${failed ? `, ${failed} failed` : ''}, one at a time, in the account's scope.` : 'No queries ran.', ms: summary?.queries ? summary.ms : null, state: failed ? 'failed' : queries.length ? 'done' : 'skipped' },
    { name: 'Streamed', detail: records.length ? `${records.length} A2UI messages to the page.` : 'Nothing sent yet.', ms: last ? last.at : null, state: records.length ? 'done' : 'skipped' }
  ];
  const tokens = calls.reduce((t, c) => ({ input: t.input + c.usage.prompt, output: t.output + c.usage.completion }), { input: 0, output: 0 });
  return {
    totalMs: last?.at ?? null,
    firstPartMs: firstPart?.at ?? null,
    tokens,
    /** Wall time of the query queue for this build, start to finish; null before it has finished. */
    queryMs: summary?.queries ? summary.ms : null,
    dropped, changed, failed, steps,
    /** The message to show first: the first one that places charts or tiles. */
    sample: records.find((r) => r.kind === 'updateComponents' && JSON.stringify(r.message).includes('"Syncfusion')) ?? firstPart ?? null
  };
}

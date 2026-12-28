// Builds the A2UI message stream for a dashboard, in the order the browser needs it:
// createSurface, then the guarded components with presets applied, then one updateDataModel per query as each finishes.
// A follow-up to a dashboard already on screen streams only the changed components and the changed queries' data.
// The database queue runs one query at a time, KPIs first, so headline numbers arrive before the charts.
// Alongside the A2UI messages it emits a build log (guard changes, each query's duration and row count)
// for the "How it was built" panel.
import { guardComponents, type GuardEntry } from '@sales/a2ui/component-guard';
import type { A2uiComponent, DataQuery } from '@sales/a2ui/types';
import { applyPresets } from '@sales/a2ui/component-presets';
import { A2UI_VERSION, QUERY_DATA_ROOT, QUERY_META_ROOT } from '@sales/a2ui/constants';
import type { ToolContext } from '../tools/common.ts';
import { runTool } from '../tools/registry.ts';
import { toDataModel } from './data-model.ts';
import { queryShapes, resultColumns } from './query-shapes.ts';
import type { ModelUsage } from '../agents/model-client.ts';

export type BuildLogEntry =
  | { kind: 'model'; at: number; agent: 'intent' | 'dashboard'; attempt: number; model: string; ms: number; usage: ModelUsage }
  | { kind: 'plan_issue'; at: number; message: string }
  | { kind: 'guard'; at: number; entry: GuardEntry }
  | { kind: 'query'; at: number; path: string; tool: string; ms: number; rows: number; notes: string[] }
  | { kind: 'query_failed'; at: number; path: string; tool: string; ms: number; code: string; message: string; details?: string[] };

export type StreamEvent =
  | { type: 'a2ui'; message: Record<string, unknown> }
  | { type: 'log'; entry: BuildLogEntry }
  | { type: 'done'; summary: { ms: number; messages: number; components: number; queries: number; failed: number; scope: string } };

export type StreamOptions = {
  surfaceId: string;
  catalogId: string;
  components: A2uiComponent[];
  queries: DataQuery[];
  /** 'data' sends only the data messages, for a surface the browser already has (a refresh). */
  part?: 'all' | 'data';
};


export async function* dashboardStream(ctx: ToolContext, opts: StreamOptions): AsyncGenerator<StreamEvent> {
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const counter = { messages: 0 };
  const a2ui = messageFactory(counter);
  let components = 0;

  if (opts.part !== 'data') {
    yield a2ui({ createSurface: { surfaceId: opts.surfaceId, catalogId: opts.catalogId } });
    const { components: kept, log } = guardComponents(structuredClone(opts.components), { queries: queryShapes(opts.queries) });
    for (const entry of log) yield { type: 'log', entry: { kind: 'guard', at: at(), entry } };
    const ready = applyPresets(kept, ctx.grid);
    components = ready.length;
    yield a2ui({ updateComponents: { surfaceId: opts.surfaceId, components: ready } });
  }

  const failed = yield* queryEvents(ctx, opts.surfaceId, opts.queries, a2ui, at);
  yield { type: 'done', summary: { ms: at(), messages: counter.messages, components, queries: opts.queries.length, failed, scope: ctx.scope.label } };
}

export type PatchStreamOptions = {
  surfaceId: string;
  /** Every component of the new version, validated (planPatch). Presets are applied across all of them here. */
  document: A2uiComponent[];
  /** Ids of the new and changed components: only these are sent. */
  changed: string[];
  /** Queries to run: only the new and changed ones. */
  queries: DataQuery[];
  guardLog?: GuardEntry[];
  /** Queries already started while the model was still writing, by queryKey; their results are reused. */
  prefetched?: Map<string, Promise<QueryOutcome>>;
};

export type QueryOutcome = { result: Awaited<ReturnType<typeof runTool>>; ms: number };
/** Identifies a query by what it runs, so a run started early can be reused. */
export const queryKey = (q: DataQuery) => `${q.tool} ${JSON.stringify(q.args)}`;
/** Starts a query and times it. */
export function startQuery(ctx: ToolContext, q: DataQuery): Promise<QueryOutcome> {
  const started = performance.now();
  return runTool(q.tool, q.args, ctx).then((result) => ({ result, ms: Math.round(performance.now() - started) }));
}

/** Updates a surface the browser already shows: changed components first, then the data for changed queries. */
export async function* patchStream(ctx: ToolContext, opts: PatchStreamOptions): AsyncGenerator<StreamEvent> {
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const counter = { messages: 0 };
  const a2ui = messageFactory(counter);
  for (const entry of opts.guardLog ?? []) yield { type: 'log', entry: { kind: 'guard', at: at(), entry } };
  const changed = new Set(opts.changed);
  const send = applyPresets(structuredClone(opts.document), ctx.grid).filter((c) => changed.has(c.id));
  if (send.length) yield a2ui({ updateComponents: { surfaceId: opts.surfaceId, components: send } });
  const failed = yield* queryEvents(ctx, opts.surfaceId, opts.queries, a2ui, at, opts.prefetched);
  yield { type: 'done', summary: { ms: at(), messages: counter.messages, components: send.length, queries: opts.queries.length, failed, scope: ctx.scope.label } };
}

export const messageFactory = (counter: { messages: number }) => (message: Record<string, unknown>): StreamEvent => {
  counter.messages++;
  return { type: 'a2ui', message: { version: A2UI_VERSION, ...message } };
};

/**
 * Starts every query; the database queue decides the order (KPIs first). Sends each result as soon as it is back.
 * Returns the number of queries that failed.
 */
async function* queryEvents(
  ctx: ToolContext, surfaceId: string, queries: DataQuery[],
  a2ui: (message: Record<string, unknown>) => StreamEvent, at: () => number,
  prefetched?: Map<string, Promise<QueryOutcome>>
): AsyncGenerator<StreamEvent, number> {
  const pending = new Map(queries.map((q, i) => {
    const run = prefetched?.get(queryKey(q)) ?? startQuery(ctx, q);
    return [i, run.then(({ result, ms }) => ({ i, q, result, ms }))] as const;
  }));
  let failed = 0;
  while (pending.size) {
    const { i, q, result, ms } = await Promise.race(pending.values());
    pending.delete(i);
    if (!result.ok) failed++;
    yield* resultEvents(surfaceId, q, result, ms, a2ui, at);
  }
  return failed;
}

/** The data messages and the log entry for one finished query. */
export function resultEvents(
  surfaceId: string, q: DataQuery, result: Awaited<ReturnType<typeof runTool>>, ms: number,
  a2ui: (message: Record<string, unknown>) => StreamEvent, at: () => number
): StreamEvent[] {
  if (!result.ok) {
    return [{ type: 'log', entry: { kind: 'query_failed', at: at(), path: q.path, tool: q.tool, ms, code: result.error.code, message: result.error.message, details: result.error.details } }];
  }
  const out: StreamEvent[] = [];
  const { value: mapped, rows, notes } = toDataModel(q.path, result);
  const value = withAllColumns(mapped, resultColumns(q.tool, q.args));
  out.push(a2ui({ updateDataModel: { surfaceId, path: q.path, value } }));
  // A query that caps its rows says how many matched; the panel around a grid bound to it shows that line.
  if (typeof result.meta.footer === 'string') {
    out.push(a2ui({ updateDataModel: { surfaceId, path: `${QUERY_META_ROOT}${q.path.slice(QUERY_DATA_ROOT.length)}`, value: { footer: result.meta.footer } } }));
  }
  out.push({ type: 'log', entry: { kind: 'query', at: at(), path: q.path, tool: q.tool, ms, rows, notes } });
  return out;
}

/**
 * Gives every row every declared column, null where there is no value (a region outside the account's scope, a split
 * group with no sales in a period). The shape of a query's rows then never depends on who asks, and a chart sees a
 * change when a value disappears: Syncfusion compares only the keys present in the new rows.
 */
function withAllColumns(value: unknown, columns: string[] | null): unknown {
  if (!columns || !Array.isArray(value)) return value;
  return value.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const full: Record<string, unknown> = {};
    for (const c of columns) full[c] = (row as Record<string, unknown>)[c] ?? null;
    return { ...full, ...(row as Record<string, unknown>) };
  });
}

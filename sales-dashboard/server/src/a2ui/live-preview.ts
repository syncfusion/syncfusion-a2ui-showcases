// Renders a new dashboard while the model is still writing it. Each component the model finishes is checked by the
// same guard and styled by the same presets as the final dashboard, and only what is reachable from the root is sent;
// a container shows once it has content. Queries start as soon as the model has listed them, and their rows are sent
// as they arrive, so the data is often there before the last component is. When the model has finished, the reviewed
// plan is reconciled with what was sent: only differences go out, and no query runs twice.
import { applyPresets } from '@sales/a2ui/component-presets';
import { guardComponents } from '@sales/a2ui/component-guard';
import type { A2uiComponent, DataQuery } from '@sales/a2ui/types';
import type { ToolContext } from '../tools/common.ts';
import { runTool } from '../tools/registry.ts';
import { reachableFromRoot } from './dashboard-patch.ts';
import { messageFactory, resultEvents, type StreamEvent } from './dashboard-stream.ts';
import { nameComparisonSeries } from './period-series-names.ts';
import { queryShapes } from './query-shapes.ts';
import { DATA_COMPONENTS } from '@sales/a2ui/constants';

type QueryResult = { result: Awaited<ReturnType<typeof runTool>>; ms: number };
type QueryRun = { q: DataQuery; promise: Promise<QueryResult>; value?: QueryResult; sent: boolean };

/** Containers whose children are drawn as placeholders until written (see the host app's Row, Section and KpiRow). */
const SLOT_CONTAINERS = new Set(['Section', 'Row', 'KpiRow', 'Panel']);

/** Ids that a slot container names but that haven't been written yet. */
function pendingIds(components: A2uiComponent[]): Set<string> {
  const have = new Set(components.map((c) => c.id));
  const out = new Set<string>();
  for (const c of components) {
    if (!SLOT_CONTAINERS.has(c.component)) continue;
    const refs = [...(Array.isArray(c.children) ? (c.children as unknown[]) : []), ...(c.child !== undefined ? [c.child] : [])];
    for (const id of refs) if (typeof id === 'string' && !have.has(id)) out.add(id);
  }
  return out;
}

const keyOf = (q: DataQuery) => `${q.path} ${q.tool} ${JSON.stringify(q.args)}`;

export class LivePreview {
  private readonly counter = { messages: 0 };
  private readonly a2ui = messageFactory(this.counter);
  private readonly t0 = performance.now();
  private queries: DataQuery[] = [];
  private readonly arrived = new Map<string, A2uiComponent>();
  /** What the browser has, by id, as sent. */
  private readonly sent = new Map<string, string>();
  private readonly runs = new Map<string, QueryRun>();
  private created = false;
  /** When the first query started and the last one finished, for the time the queries took. */
  private queriesFrom: number | null = null;
  private queriesTo = 0;

  /** `notify` is called when a query started here finishes, so the caller can stream its rows. */
  private readonly ctx: ToolContext;
  readonly surfaceId: string;
  private readonly catalogId: string;
  private readonly notify: () => void;

  constructor(ctx: ToolContext, surfaceId: string, catalogId: string, notify: () => void) {
    this.ctx = ctx;
    this.surfaceId = surfaceId;
    this.catalogId = catalogId;
    this.notify = notify;
  }

  get started(): boolean { return this.created; }
  get componentCount(): number { return this.arrived.size; }
  get queryCount(): number { return this.queries.length; }

  private at = () => Math.round(performance.now() - this.t0);

  /** The model has listed its queries (already reviewed): start them now. */
  setQueries(queries: DataQuery[]): void {
    this.queries = queries;
    for (const q of queries) this.start(q);
  }

  private start(q: DataQuery): QueryRun {
    const key = keyOf(q);
    let run = this.runs.get(key);
    if (run) return run;
    const started = performance.now();
    this.queriesFrom ??= started;
    const promise = runTool(q.tool, q.args, this.ctx).then((result) => ({ result, ms: Math.round(performance.now() - started) }));
    run = { q, promise, sent: false };
    const r = run;
    // Registered first, so the value is set before anyone else awaiting the promise resumes.
    void promise.then((x) => { r.value = x; this.queriesTo = Math.max(this.queriesTo, performance.now()); this.notify(); });
    this.runs.set(key, run);
    return run;
  }

  /** A component the model has finished. Returns the messages that bring the browser up to date. */
  addComponent(c: Record<string, unknown>): StreamEvent[] {
    if (typeof c.id !== 'string' || typeof c.component !== 'string') return [];
    this.arrived.set(c.id, c as A2uiComponent);
    return this.render([...this.arrived.values()], this.queries);
  }

  /** Rows of queries that have finished and not been sent yet (only once the surface exists). */
  readyData(): StreamEvent[] {
    if (!this.created) return [];
    const out: StreamEvent[] = [];
    for (const run of this.runs.values()) {
      if (run.sent || !run.value) continue;
      run.sent = true;
      out.push(...this.resultNow(run));
    }
    return out;
  }

  private resultNow(run: QueryRun): StreamEvent[] {
    return run.value ? resultEvents(this.surfaceId, run.q, run.value.result, run.value.ms, this.a2ui, this.at) : [];
  }

  /** Checks, styles and sends what is reachable from the root, as differences from what the browser has. */
  private render(components: A2uiComponent[], queries: DataQuery[]): StreamEvent[] {
    if (!components.some((c) => c.id === 'root')) return [];
    const named = nameComparisonSeries(structuredClone(components), queries, this.ctx);
    // Children a section, row, KPI row or panel already names but the model hasn't written yet stay as placeholders,
    // so each container shows as soon as it is named, at its final size. Basic columns list only what exists.
    const pending = pendingIds(named);
    for (const c of named) {
      if (c.component === 'Column' && Array.isArray(c.children)) c.children = (c.children as unknown[]).filter((id) => typeof id === 'string' && !pending.has(id));
    }
    const { components: kept } = guardComponents(named, { queries: queryShapes(queries), pending });
    const ready = applyPresets(reachableFromRoot(kept), this.ctx.grid);
    // The surface opens once there is something to look at (a section or a data component): never an empty frame.
    if (!this.created && !ready.some((c) => c.component === 'Section' || DATA_COMPONENTS.has(c.component))) return [];
    const changed = ready.filter((c) => this.sent.get(c.id) !== JSON.stringify(c));
    const out: StreamEvent[] = [];
    if (!this.created) {
      this.created = true;
      out.push(this.a2ui({ createSurface: { surfaceId: this.surfaceId, catalogId: this.catalogId } }));
    }
    if (changed.length) {
      for (const c of changed) this.sent.set(c.id, JSON.stringify(c));
      out.push(this.a2ui({ updateComponents: { surfaceId: this.surfaceId, components: changed } }));
    }
    return out;
  }

  /** Removes the preview, when the model's answer turned out unusable. */
  discard(): StreamEvent[] {
    return this.created ? [this.a2ui({ deleteSurface: { surfaceId: this.surfaceId } })] : [];
  }

  /**
   * The reviewed plan: sends whatever differs from the preview (with the guard's log), then the rows of every query
   * the plan uses, reusing queries already run.
   */
  async *finish(components: A2uiComponent[], queries: DataQuery[]): AsyncGenerator<StreamEvent> {
    // The final plan is sent like a non-streamed one: every kept component, styled.
    const { components: kept, log } = guardComponents(structuredClone(components), { queries: queryShapes(queries) });
    for (const entry of log) yield { type: 'log', entry: { kind: 'guard', at: this.at(), entry } };
    if (!this.created) {
      this.created = true;
      yield this.a2ui({ createSurface: { surfaceId: this.surfaceId, catalogId: this.catalogId } });
    }
    const ready = applyPresets(kept, this.ctx.grid);
    const changed = ready.filter((c) => this.sent.get(c.id) !== JSON.stringify(c));
    if (changed.length) {
      for (const c of changed) this.sent.set(c.id, JSON.stringify(c));
      yield this.a2ui({ updateComponents: { surfaceId: this.surfaceId, components: changed } });
    }
    const runs = queries.map((q) => this.start(q));
    let failed = 0;
    const pending = new Set(runs);
    const failedRun = (r: QueryRun) => r.value !== undefined && !r.value.result.ok;
    for (const run of runs) if (run.sent) { pending.delete(run); if (failedRun(run)) failed++; }
    while (pending.size) {
      const run = await Promise.race([...pending].map((r) => r.promise.then(() => r)));
      pending.delete(run);
      if (run.sent) continue;
      run.sent = true;
      if (failedRun(run)) failed++;
      yield* this.resultNow(run);
    }
    // The time the queries took, start to finish; they may have run while the model was still writing.
    const ms = this.queriesFrom === null ? 0 : Math.round(this.queriesTo - this.queriesFrom);
    yield { type: 'done', summary: { ms, messages: this.counter.messages, components: ready.length, queries: queries.length, failed, scope: this.ctx.scope.label } };
  }
}

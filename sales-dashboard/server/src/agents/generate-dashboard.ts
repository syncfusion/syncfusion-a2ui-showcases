// Dashboard generation, end to end, as one event stream:
//   1. intent agent: classify the message; answer directly when it is not a dashboard request
//   2. dashboard agent: components + named queries, with one repair attempt; for a follow-up, only the changes
//   3. dashboard stream: guard, presets, then each query result as it arrives; for a follow-up, only the changed
//      components and the changed queries' data, on the surface the browser already shows
// The model never sees query results, and the account's data scope is applied by the server.
import { randomUUID } from 'node:crypto';
import { CATALOG_ID, DATA_COMPONENTS } from '@sales/a2ui/constants';
import { guardComponents } from '@sales/a2ui/component-guard';
import type { A2uiComponent, DashboardDocument } from '@sales/a2ui/types';
import { planPatch, reachableFromRoot } from '../a2ui/dashboard-patch.ts';
import { nameComparisonSeries } from '../a2ui/period-series-names.ts';
import { applyFilters, type DashboardFilters } from '../a2ui/dashboard-filters.ts';
import { patchStream, queryKey, startQuery, type BuildLogEntry, type QueryOutcome, type StreamEvent } from '../a2ui/dashboard-stream.ts';
import { queryShapes } from '../a2ui/query-shapes.ts';
import type { ToolContext } from '../tools/common.ts';
import { designDashboard, editDashboard, reviewQueries } from './dashboard-agent.ts';
import { LivePreview } from '../a2ui/live-preview.ts';
import { AsyncQueue } from './async-queue.ts';
import type { DraftEvent } from './plan-stream-parser.ts';
import { classifyMessage, type AgentCall, type ConversationTurn, type IntentResult } from './intent-agent.ts';
import { AiError, type ModelClient } from './model-client.ts';

export type GenerationEvent =
  | StreamEvent
  | { type: 'status'; stage: 'intent' | 'layout' | 'data'; message: string }
  /** The new dashboard as the model writes it: its title once known, and how many components and queries so far. */
  | { type: 'draft'; title?: string; components: number; queries: number }
  | { type: 'intent'; result: IntentResult }
  | { type: 'plan'; plan: PlanEvent }
  | { type: 'error'; code: string; message: string };

/**
 * The dashboard being streamed. `create` replaces whatever is on screen; `edit` and `restore` update the surface the
 * browser already shows, and `changed` says what they send.
 */
export type PlanEvent = {
  mode: 'create' | 'edit' | 'restore';
  document: DashboardDocument;
  changed?: { components: string[]; queries: string[]; unchanged: number };
};

export type GenerationRequest = {
  question: string;
  history?: ConversationTurn[];
  /** The dashboard on screen. A follow-up that changes it is applied to it instead of building a new one. */
  dashboard?: DashboardDocument;
};

/** A dashboard with nothing left to show is reported, not streamed: the user never gets a blank canvas. */
const showsSomething = (components: A2uiComponent[]) => components.some((c) => DATA_COMPONENTS.has(c.component));

const modelLog = (call: AgentCall, at: number): GenerationEvent => ({
  type: 'log',
  entry: { kind: 'model', at, agent: call.agent, attempt: call.attempt, model: call.model, ms: call.ms, usage: call.usage } satisfies BuildLogEntry
});

/** User-facing wording for a failure. Details stay in the server log. */
function failure(e: unknown): GenerationEvent {
  if (e instanceof AiError) {
    const message: Record<string, string> = {
      timeout: 'The AI service took too long to answer. Please try again.',
      rate_limited: 'The AI service is busy right now. Please try again in a moment.',
      refusal: 'The AI service declined this request.',
      truncated: 'The dashboard was too large to finish. Try a narrower question.',
      invalid_output: 'The AI service returned a dashboard that could not be used. Please try again or rephrase the question.',
      cancelled: 'The request was cancelled.'
    };
    return { type: 'error', code: e.code, message: message[e.code] ?? 'The AI service could not be reached. Please try again.' };
  }
  return { type: 'error', code: 'internal', message: 'Something went wrong while building the dashboard.' };
}

export async function* generateDashboard(client: ModelClient, ctx: ToolContext, req: GenerationRequest, signal?: AbortSignal): AsyncGenerator<GenerationEvent> {
  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  try {
    yield { type: 'status', stage: 'intent', message: 'Reading the question' };
    const current = req.dashboard;
    let intent: Awaited<ReturnType<typeof classifyMessage>>;
    try {
      intent = await classifyMessage(client, req.question, req.history ?? [], signal, current && { title: current.title, summary: current.summary });
    } catch (e) {
      // A message the AI service refuses to read is answered as a declined request; the dashboard on screen stays.
      if (e instanceof AiError && e.code === 'refusal') {
        yield { type: 'intent', result: { type: 'unsafe', action: 'new', intent: '', reply: 'I can only help with questions about the sales data, and I can’t act on that request.', suggestions: ['How did sales do last quarter?'] } };
        return;
      }
      throw e;
    }
    yield modelLog(intent.call, at());
    yield { type: 'intent', result: intent.result };
    if (intent.result.type !== 'dashboard') return;

    if (current && intent.result.action === 'edit') {
      yield { type: 'status', stage: 'layout', message: 'Changing the dashboard' };
      // The change is read as the model writes it: progress is reported per component, and new or changed queries
      // start as soon as they are listed, so their data is often ready when the change is complete.
      const before = new Set(current.queries.map(queryKey));
      const prefetched = new Map<string, Promise<QueryOutcome>>();
      const drafts = new AsyncQueue<DraftEvent>();
      let drafted = 0;
      const editing = editDashboard(client, intent.result.intent, req.question, current, signal, (e) => drafts.push(e)).finally(() => drafts.close());
      editing.catch(() => { /* reported when awaited below */ });
      for await (const e of drafts) {
        if (e.type === 'queries') {
          for (const q of reviewQueries(e.value).queries) {
            const key = queryKey(q);
            if (!before.has(key) && !prefetched.has(key)) prefetched.set(key, startQuery(ctx, q));
          }
        } else if (e.type === 'component') {
          drafted++;
          yield { type: 'draft', title: current.title, components: drafted, queries: prefetched.size };
        }
      }
      const design = await editing;
      for (const call of design.calls) yield modelLog(call, at());
      for (const issue of design.issues) yield { type: 'log', entry: { kind: 'plan_issue', at: at(), message: issue.message } };
      // Comparison series are named by the dates their query covers, so the legend follows a change of period.
      const next = { ...design.plan, components: nameComparisonSeries(design.plan.components, design.plan.queries, ctx) };
      const patch = planPatch(current, next, { revision: current.revision + 1, remountChanged: true, grid: ctx.grid });
      if (!patch.components.length && !patch.queries.length && patch.document.title === current.title && patch.document.summary === current.summary) {
        // Nothing to change (the dashboard already does what was asked): no new version, nothing streamed.
        yield { type: 'plan', plan: { mode: 'edit', document: current, changed: changedSummary(patch) } };
        yield { type: 'done', summary: { ms: at(), messages: 0, components: 0, queries: 0, failed: 0, scope: ctx.scope.label } };
        return;
      }
      if (!showsSomething(patch.document.components)) {
        for (const entry of patch.log) yield { type: 'log', entry: { kind: 'guard', at: at(), entry } };
        yield { type: 'error', code: 'invalid_output', message: 'The AI changed the dashboard in a way that could not be shown, so it was left as it was. Please try again or rephrase.' };
        return;
      }
      yield { type: 'plan', plan: { mode: 'edit', document: patch.document, changed: changedSummary(patch) } };
      yield { type: 'status', stage: 'data', message: patch.queries.length ? 'Running the changed queries' : 'Updating the layout' };
      yield* patchStream(ctx, { surfaceId: current.surfaceId, document: patch.document.components, changed: patch.components.map((c) => c.id), queries: patch.queries, guardLog: patch.log, prefetched });
      return;
    }

    yield { type: 'status', stage: 'layout', message: 'Designing the dashboard' };
    // The model's answer is read as it is written: components render as they are finished, queries start as soon as
    // they are listed. Everything still goes through the guard; the reviewed plan is reconciled at the end.
    const surfaceId = `dashboard-${randomUUID().slice(0, 8)}`;
    type Item = { kind: 'draft'; event: DraftEvent } | { kind: 'data' };
    const queue = new AsyncQueue<Item>();
    const live = new LivePreview(ctx, surfaceId, CATALOG_ID, () => queue.push({ kind: 'data' }));
    let title: string | undefined;
    const designing = designDashboard(client, intent.result.intent, req.question, signal, (event) => queue.push({ kind: 'draft', event }))
      .finally(() => queue.close());
    designing.catch(() => { /* reported when awaited below */ });
    for await (const item of queue) {
      if (item.kind === 'data') { yield* live.readyData(); continue; }
      const e = item.event;
      if (e.type === 'title') title = e.value;
      else if (e.type === 'queries') live.setQueries(reviewQueries(e.value).queries);
      else if (e.type === 'component') { yield* live.addComponent(e.value); yield* live.readyData(); }
      if (e.type !== 'summary') yield { type: 'draft', title, components: live.componentCount, queries: live.queryCount };
    }
    let design;
    try {
      design = await designing;
    } catch (e) {
      yield* live.discard();
      throw e;
    }
    for (const call of design.calls) yield modelLog(call, at());
    for (const issue of design.issues) yield { type: 'log', entry: { kind: 'plan_issue', at: at(), message: issue.message } };

    const plan = { ...design.plan, components: nameComparisonSeries(design.plan.components, design.plan.queries, ctx) };
    const preview = guardComponents(structuredClone(plan.components), { queries: queryShapes(plan.queries) });
    const shown = reachableFromRoot(preview.components);
    if (!showsSomething(shown)) {
      for (const entry of preview.log) yield { type: 'log', entry: { kind: 'guard', at: at(), entry } };
      yield* live.discard();
      yield { type: 'error', code: 'invalid_output', message: 'The AI designed a dashboard that could not be shown. Please try again or rephrase the question.' };
      return;
    }

    const document: DashboardDocument = { surfaceId, revision: 1, title: plan.title, summary: plan.summary, queries: plan.queries, components: shown };
    yield { type: 'plan', plan: { mode: 'create', document } };
    yield { type: 'status', stage: 'data', message: 'Running the queries' };
    yield* live.finish(plan.components, plan.queries);
  } catch (e) {
    if (!(e instanceof AiError)) console.error('Dashboard generation failed:', e);
    yield failure(e);
  }
}

const changedSummary = (patch: ReturnType<typeof planPatch>) => ({
  components: patch.components.map((c) => c.id),
  queries: patch.queries.map((q) => q.path.slice('/data/'.length)),
  unchanged: patch.unchanged
});

/**
 * Applies filters (period, region, channel) to the dashboard on screen without calling the AI. The layout stays; the
 * queries are rewritten on the server, comparison series are renamed for the new period, and only the queries and
 * components that changed are sent. The result is a new version, so undo works as for any edit.
 */
export async function* filterDashboard(ctx: ToolContext, current: DashboardDocument, filters: DashboardFilters): AsyncGenerator<GenerationEvent> {
  const queries = current.queries.map((q) => applyFilters(q, filters));
  const components = nameComparisonSeries(structuredClone(current.components), queries, ctx);
  const patch = planPatch(current, { title: current.title, summary: current.summary, queries, components }, { revision: current.revision + 1, remountChanged: false, grid: ctx.grid });
  if (!patch.queries.length && !patch.components.length) {
    yield { type: 'plan', plan: { mode: 'edit', document: current, changed: changedSummary(patch) } };
    yield { type: 'done', summary: { ms: 0, messages: 0, components: 0, queries: 0, failed: 0, scope: ctx.scope.label } };
    return;
  }
  yield { type: 'plan', plan: { mode: 'edit', document: patch.document, changed: changedSummary(patch) } };
  yield* patchStream(ctx, { surfaceId: current.surfaceId, document: patch.document.components, changed: patch.components.map((c) => c.id), queries: patch.queries, guardLog: patch.log });
}

/**
 * Brings the surface on screen back to an earlier (or later) version, for undo and redo. No model call: the target
 * version is validated again and only the components and queries that differ are sent.
 */
export async function* restoreDashboard(ctx: ToolContext, current: DashboardDocument, target: DashboardDocument): AsyncGenerator<GenerationEvent> {
  const patch = planPatch(current, { ...target }, { revision: target.revision, remountChanged: false, grid: ctx.grid });
  if (!showsSomething(patch.document.components)) {
    yield { type: 'error', code: 'invalid_output', message: 'That version could not be shown.' };
    return;
  }
  yield { type: 'plan', plan: { mode: 'restore', document: { ...patch.document, surfaceId: current.surfaceId }, changed: changedSummary(patch) } };
  yield* patchStream(ctx, { surfaceId: current.surfaceId, document: patch.document.components, changed: patch.components.map((c) => c.id), queries: patch.queries, guardLog: patch.log });
}

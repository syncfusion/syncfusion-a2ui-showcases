// Dashboard agent: turns an intent into a dashboard plan (A2UI components + named typed queries), or changes the
// dashboard on screen for a follow-up. The plan's structure, every query's arguments and every component the guard
// would remove are checked here. When something is wrong the model gets one repair attempt with the exact problems
// listed; whatever is still wrong after that is removed, never guessed.
// The component guard then checks every component and binding before anything is streamed.
import { z } from 'zod';
import { QUERY_NAME_PATTERN } from '@sales/a2ui/constants';
import { guardComponents } from '@sales/a2ui/component-guard';
import type { A2uiComponent, DashboardDocument, DataQuery } from '@sales/a2ui/types';
import { mergeEdit, type DashboardEdit } from '../a2ui/dashboard-patch.ts';
import { queryShapes } from '../a2ui/query-shapes.ts';
import { TOOLS } from '../tools/registry.ts';
import { AiError, completeStreaming, type ModelClient } from './model-client.ts';
import { PlanStreamParser, type DraftEvent } from './plan-stream-parser.ts';
import { dashboardSystemPrompt } from './prompts.ts';
import type { AgentCall } from './intent-agent.ts';

const MAX_QUERIES = 8;
const MAX_COMPONENTS = 60;

const QuerySchema = z.object({ name: z.string(), tool: z.string(), args: z.record(z.unknown()).default({}) });

const PlanSchema = z.object({
  title: z.string().min(1).max(80),
  summary: z.string().max(400).default(''),
  queries: z.array(QuerySchema).min(1).max(MAX_QUERIES),
  components: z.array(z.object({ id: z.string().min(1).max(80), component: z.string().min(1) }).passthrough()).min(1).max(MAX_COMPONENTS)
});

export type DashboardPlan = { title: string; summary: string; queries: DataQuery[]; components: A2uiComponent[] };
export type PlanIssue = { scope: 'plan' | 'query'; name?: string; message: string };

const toolsByName = new Map(TOOLS.map((t) => [t.name, t]));
const SYSTEM = dashboardSystemPrompt();

/** Checks each query's name, tool and arguments. Returns the usable queries (as data paths) and the problems found. */
export function reviewQueries(raw: unknown[]): { queries: DataQuery[]; issues: PlanIssue[] } {
  const issues: PlanIssue[] = [];
  const queries: DataQuery[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MAX_QUERIES)) {
    const parsed = QuerySchema.safeParse(item);
    if (!parsed.success) { issues.push({ scope: 'query', message: 'a query needs a name, a tool and arguments' }); continue; }
    const q = parsed.data;
    if (!QUERY_NAME_PATTERN.test(q.name)) { issues.push({ scope: 'query', name: q.name, message: `query name "${q.name}" must be lowercase letters, digits or underscores` }); continue; }
    if (seen.has(q.name)) { issues.push({ scope: 'query', name: q.name, message: `query name "${q.name}" is used twice` }); continue; }
    seen.add(q.name);
    const tool = toolsByName.get(q.tool);
    if (!tool) { issues.push({ scope: 'query', name: q.name, message: `tool "${q.tool}" does not exist` }); continue; }
    const args = tool.args.safeParse(q.args);
    if (!args.success) {
      issues.push({ scope: 'query', name: q.name, message: `${q.tool} arguments: ${args.error.issues.map((i) => `${i.path.join('.') || '(arguments)'}: ${i.message}`).join('; ')}` });
      continue;
    }
    queries.push({ path: `/data/${q.name}`, tool: q.tool, args: q.args });
  }
  return { queries, issues };
}

/** Checks the plan's structure and each query's arguments. Returns the usable plan and the problems found. */
export function reviewPlan(raw: unknown): { plan: DashboardPlan | null; issues: PlanIssue[] } {
  const parsed = PlanSchema.safeParse(raw);
  if (!parsed.success) {
    return { plan: null, issues: parsed.error.issues.slice(0, 8).map((i) => ({ scope: 'plan', message: `${i.path.join('.') || '(answer)'}: ${i.message}` })) };
  }
  const { queries, issues } = reviewQueries(parsed.data.queries);
  const components = parsed.data.components as A2uiComponent[];
  const ids = new Set<string>();
  for (const c of components) {
    if (ids.has(c.id)) issues.push({ scope: 'plan', message: `component id "${c.id}" is used twice` });
    ids.add(c.id);
  }
  const root = components.find((c) => c.id === 'root');
  if (!root || root.component !== 'Column') issues.push({ scope: 'plan', message: 'there must be a Column with id "root"' });
  const missing = new Set<string>();
  for (const c of components) {
    const refs = [...(Array.isArray(c.children) ? c.children : []), ...(typeof c.child === 'string' ? [c.child] : [])];
    for (const r of refs) if (typeof r === 'string' && !ids.has(r)) missing.add(r);
  }
  if (missing.size) issues.push({ scope: 'plan', message: `these ids are referenced but not defined: ${[...missing].join(', ')}` });

  if (!root || root.component !== 'Column') return { plan: null, issues };
  const unique = components.filter((c, i) => components.findIndex((x) => x.id === c.id) === i);
  return { plan: { title: parsed.data.title, summary: parsed.data.summary, queries, components: unique }, issues };
}

function parseJson(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    const m = /\{[\s\S]*\}/.exec(content);
    if (m) {
      try { return JSON.parse(m[0]); } catch { /* reported below */ }
    }
    return undefined;
  }
}

export type DesignResult = { plan: DashboardPlan; issues: PlanIssue[]; calls: AgentCall[] };
export type EditResult = DesignResult & { edit: DashboardEdit };

/**
 * Components the guard would remove entirely, as problems the model can fix. Removed styling props are not reported:
 * the guard strips those silently and the dashboard is no worse for it.
 */
function guardIssues(plan: DashboardPlan): PlanIssue[] {
  const { log } = guardComponents(structuredClone(plan.components), { queries: queryShapes(plan.queries) });
  return log.filter((e) => e.dropped).map((e) => ({ scope: 'plan' as const, message: `component "${e.id}" (${e.component}) would be removed: ${e.dropped}` }));
}

type Attempt<T> = { result: T | null; issues: PlanIssue[]; repairable: PlanIssue[] };

/**
 * One model call, then at most one repair call that lists the exact problems. `evaluate` turns the parsed answer into
 * a result and its problems; `repairable` problems trigger the repair but do not by themselves make the answer unusable.
 */
async function askWithRepair<T>(
  client: ModelClient, request: string, evaluate: (raw: unknown) => Attempt<T>, signal: AbortSignal | undefined, calls: AgentCall[],
  onDraft?: (e: DraftEvent) => void
): Promise<Attempt<T>> {
  const messages: { role: 'user' | 'assistant'; content: string }[] = [{ role: 'user', content: request }];
  let last: Attempt<T> = { result: null, issues: [], repairable: [] };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const req = {
      role: 'dashboard' as const,
      system: SYSTEM,
      messages,
      responseFormat: { type: 'json_object' as const },
      reasoningEffort: 'low' as const,
      maxCompletionTokens: 16_000,
      timeoutMs: 120_000,
      signal
    };
    // The first answer is read while it is written, so the dashboard can start to render; a repair is read whole.
    let res;
    if (attempt === 1 && onDraft) {
      const parser = new PlanStreamParser();
      res = await completeStreaming(client, req, (text) => { for (const e of parser.push(text)) onDraft(e); });
    } else {
      res = await client.complete(req);
    }
    calls.push({ agent: 'dashboard', attempt, model: res.model, deployment: res.deployment, ms: res.ms, usage: res.usage });
    const raw = parseJson(res.content);
    last = raw === undefined ? { result: null, issues: [{ scope: 'plan', message: 'the answer was not valid JSON' }], repairable: [] } : evaluate(raw);
    const problems = [...last.issues, ...last.repairable];
    if (last.result && !problems.length) return last;
    if (attempt === 2) break;
    messages.push(
      { role: 'assistant', content: res.content },
      { role: 'user', content: `The answer has problems. Fix them and return the complete corrected JSON:\n${problems.map((i) => `- ${i.message}`).join('\n')}` }
    );
  }
  return last;
}

/** Asks the model for a new dashboard plan, with one repair attempt. Throws when no usable plan comes back. */
export async function designDashboard(
  client: ModelClient, intent: string, question: string, signal?: AbortSignal, onDraft?: (e: DraftEvent) => void
): Promise<DesignResult> {
  const calls: AgentCall[] = [];
  const last = await askWithRepair(client, `Question: ${question}\nIntent: ${intent}\nReturn the dashboard JSON.`, (raw) => {
    const { plan, issues } = reviewPlan(raw);
    return { result: plan, issues, repairable: plan && !issues.length ? guardIssues(plan) : [] };
  }, signal, calls, onDraft);
  if (!last.result || !last.result.queries.length) {
    throw new AiError('invalid_output', `The dashboard model did not return a usable dashboard: ${last.issues.map((i) => i.message).join('; ')}`);
  }
  return { plan: last.result, issues: last.issues, calls };
}

const EditSchema = z.object({
  /** The dashboard already does what was asked. */
  noChange: z.boolean().optional(),
  title: z.string().max(80).optional(),
  summary: z.string().max(400).optional(),
  queries: z.array(z.object({ name: z.string(), tool: z.string(), args: z.record(z.unknown()).default({}) })).max(MAX_QUERIES).default([]),
  removeQueries: z.array(z.string()).max(MAX_QUERIES).default([]),
  components: z.array(z.object({ id: z.string().min(1).max(80), component: z.string().min(1) }).passthrough()).max(MAX_COMPONENTS).default([]),
  removeComponents: z.array(z.string()).max(MAX_COMPONENTS).default([])
});

/** What the model sees of the current dashboard: its queries by name, and its validated components without presets. */
function describeCurrent(doc: DashboardDocument): string {
  return JSON.stringify({
    title: doc.title,
    summary: doc.summary,
    queries: doc.queries.map((q) => ({ name: q.path.slice('/data/'.length), tool: q.tool, args: q.args })),
    components: doc.components
  });
}

/**
 * Asks the model to change the current dashboard. It returns only the changes; they are merged here and the whole
 * result is reviewed, with one repair attempt. Throws when no usable change comes back.
 */
export async function editDashboard(
  client: ModelClient, intent: string, question: string, current: DashboardDocument, signal?: AbortSignal, onDraft?: (e: DraftEvent) => void
): Promise<EditResult> {
  const calls: AgentCall[] = [];
  const request = `Change the current dashboard.\nRequested change: ${question}\nIn other words: ${intent}\nCurrent dashboard: ${describeCurrent(current)}\nMake only the requested change. Return only the changed or new components and queries, and the ids or names to remove, as JSON.`;
  const last = await askWithRepair<{ plan: DashboardPlan; edit: DashboardEdit }>(client, request, (raw) => {
    const parsed = EditSchema.safeParse(raw);
    if (!parsed.success) {
      return { result: null, issues: parsed.error.issues.slice(0, 8).map((i) => ({ scope: 'plan', message: `${i.path.join('.') || '(answer)'}: ${i.message}` })), repairable: [] };
    }
    const edit = parsed.data as DashboardEdit;
    if (parsed.data.noChange) return { result: { plan: reviewPlan(mergeEdit(current, {})).plan!, edit: {} }, issues: [], repairable: [] };
    const empty = !edit.title && !edit.summary && !edit.queries?.length && !edit.removeQueries?.length && !edit.components?.length && !edit.removeComponents?.length;
    const { plan, issues } = reviewPlan(mergeEdit(current, edit));
    const repairable = empty ? [{ scope: 'plan' as const, message: 'the answer changes nothing. Return the components and queries the request changes, or {"noChange": true} if the dashboard already does what was asked' }]
      : plan && !issues.length ? guardIssues(plan) : [];
    return { result: plan ? { plan, edit } : null, issues, repairable };
  }, signal, calls, onDraft);
  if (!last.result) {
    throw new AiError('invalid_output', `The dashboard model did not return a usable change: ${last.issues.map((i) => i.message).join('; ')}`);
  }
  return { plan: last.result.plan, edit: last.result.edit, issues: last.issues, calls };
}

// Follow-up changes to a dashboard the browser already shows. The model returns only what changes; this module
// merges that into the current dashboard, validates the result as a whole, and works out the smallest update:
// the components whose definition changed and the queries whose arguments changed. Everything else stays on screen
// untouched, with its data.
import { guardComponents, type GuardEntry } from '@sales/a2ui/component-guard';
import { applyPresets } from '@sales/a2ui/component-presets';
import type { A2uiComponent, DashboardDocument, DataQuery, GridFeatures } from '@sales/a2ui/types';
import { queryShapes } from './query-shapes.ts';

/** What the model returns for a follow-up: replacements by id or name, and removals. */
export type DashboardEdit = {
  title?: string;
  summary?: string;
  queries?: { name: string; tool: string; args: Record<string, unknown> }[];
  removeQueries?: string[];
  components?: A2uiComponent[];
  removeComponents?: string[];
};

/** The plan for one update: the new document, and what has to be sent for the browser to match it. */
export type DashboardPatch = {
  document: DashboardDocument;
  /**
   * Components to send in updateComponents: new, or changed since the current version once presets are applied
   * (a panel's new size changes its chart's height even when the chart itself is unchanged).
   */
  components: A2uiComponent[];
  /** Queries to run: new, or with different arguments. Unchanged queries keep the data the browser already has. */
  queries: DataQuery[];
  /** Guard findings for the new and changed components only. */
  log: GuardEntry[];
  unchanged: number;
};

/** JSON with object keys sorted, so two definitions compare equal whatever order the model wrote them in. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v);
}

/**
 * Each component as it will be streamed for the account (presets applied), as comparable JSON by id. The account's grid
 * features count: a panel whose download buttons come or go must be sent again.
 */
const presetted = (components: A2uiComponent[], grid?: GridFeatures) => new Map(applyPresets(structuredClone(components), grid).map((c) => [c.id, stableJson(c)]));

const queryName = (q: DataQuery) => q.path.slice('/data/'.length);

/**
 * The components reachable from the root, in their original order. Removing a Section in an edit leaves its rows,
 * panels and charts without a parent; they are not part of the dashboard any more.
 */
export function reachableFromRoot(components: A2uiComponent[]): A2uiComponent[] {
  const byId = new Map(components.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const visit = (id: unknown) => {
    if (typeof id !== 'string' || seen.has(id) || !byId.has(id)) return;
    seen.add(id);
    const c = byId.get(id)!;
    if (Array.isArray(c.children)) c.children.forEach(visit);
    visit(c.child);
  };
  visit('root');
  return components.filter((c) => seen.has(c.id));
}

/**
 * Applies an edit to the current components and queries. Replacements are whole: a component in the edit replaces
 * the one with the same id. Removed ids are also taken out of every parent. The result still has to be reviewed.
 */
export function mergeEdit(current: DashboardDocument, edit: DashboardEdit) {
  const components = new Map(current.components.map((c) => [c.id, structuredClone(c)]));
  const replaced = new Set((edit.components ?? []).map((c) => c.id));
  // A component both removed and replaced counts as replaced. The root is never removed.
  const removed = new Set((edit.removeComponents ?? []).filter((id) => id !== 'root' && !replaced.has(id)));
  for (const id of removed) components.delete(id);
  for (const c of edit.components ?? []) components.set(c.id, c);
  for (const c of components.values()) {
    if (Array.isArray(c.children)) c.children = (c.children as unknown[]).filter((id) => !(typeof id === 'string' && removed.has(id)));
    if (typeof c.child === 'string' && removed.has(c.child)) delete c.child;
  }

  const queries = new Map(current.queries.map((q) => [queryName(q), { name: queryName(q), tool: q.tool, args: q.args }]));
  for (const name of edit.removeQueries ?? []) queries.delete(name);
  for (const q of edit.queries ?? []) queries.set(q.name, q);

  return {
    title: edit.title?.trim() || current.title,
    summary: edit.summary?.trim() || current.summary,
    queries: [...queries.values()],
    components: [...components.values()]
  };
}

/**
 * Plans the update from the current version to the next. `next.components` may come straight from the model: they are
 * validated here against the next version's queries. A chart whose definition changed gets a new id, so the browser
 * draws it fresh (a Syncfusion chart loads its series modules when it is first drawn), and its panel points at the new id.
 */
export function planPatch(
  current: DashboardDocument,
  next: { title: string; summary: string; queries: DataQuery[]; components: A2uiComponent[] },
  options: { revision: number; remountChanged: boolean; grid?: GridFeatures }
): DashboardPatch {
  const before = new Map(current.components.map((c) => [c.id, stableJson(c)]));
  const beforeReady = presetted(current.components, options.grid);
  const untouched = new Set(next.components.filter((c) => before.get(c.id) === stableJson(c)).map((c) => c.id));
  const guardResult = guardComponents(structuredClone(next.components), { queries: queryShapes(next.queries) });
  const guarded = reachableFromRoot(guardResult.components);
  const log = guardResult.log;

  if (options.remountChanged) {
    const ready = presetted(guarded, options.grid);
    const renamed = new Map<string, string>();
    for (const c of guarded) {
      if (!c.component.startsWith('Syncfusion') || !beforeReady.has(c.id) || beforeReady.get(c.id) === ready.get(c.id)) continue;
      renamed.set(c.id, `${c.id.replace(/--r\d+$/, '')}--r${options.revision}`);
    }
    for (const c of guarded) {
      const id = renamed.get(c.id);
      if (id) c.id = id;
      if (typeof c.child === 'string' && renamed.has(c.child)) c.child = renamed.get(c.child);
      if (Array.isArray(c.children)) c.children = (c.children as string[]).map((x) => renamed.get(x) ?? x);
    }
  }

  const readyNow = presetted(guarded, options.grid);
  const changed = guarded.filter((c) => beforeReady.get(c.id) !== readyNow.get(c.id));
  const previousQueries = new Map(current.queries.map((q) => [q.path, stableJson({ tool: q.tool, args: q.args })]));
  const queries = next.queries.filter((q) => previousQueries.get(q.path) !== stableJson({ tool: q.tool, args: q.args }));

  return {
    document: { surfaceId: current.surfaceId, revision: options.revision, title: next.title, summary: next.summary, queries: next.queries, components: guarded },
    components: changed,
    queries,
    log: log.filter((e) => e.dropped || !untouched.has(e.id)),
    unchanged: guarded.length - changed.length
  };
}

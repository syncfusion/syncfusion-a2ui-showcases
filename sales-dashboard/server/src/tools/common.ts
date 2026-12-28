// Shared pieces for the typed query tools: arguments, filters, scope, running a query, results.
import type { GridFeatures } from '@sales/a2ui/types';
import { z } from 'zod';
import { BRANDS, CATEGORIES, CHANNELS, REGIONS, SEGMENTS, idOf } from '../db/config.ts';
import { isRealDate } from '../db/dates.ts';
import type { DbQueue, QueryRequest } from '../db/queue.ts';
import { METRICS, type MetricKey } from './metrics.ts';
import { NAMED_RANGES, BadRangeError, compareRange, defaultCompare, resolveRange, type CompareMode, type CompareRange, type Range, type RangeInput } from './ranges.ts';

const names = <T extends string>(list: readonly T[]) => list as unknown as [T, ...T[]];
export const REGION_NAMES = names(REGIONS.map((r) => r.name));
export const CHANNEL_NAMES = names(CHANNELS);
export const SEGMENT_NAMES = names(SEGMENTS);
export const BRAND_NAMES = names(BRANDS.map((b) => b.name));
export const CATEGORY_NAMES = names(CATEGORIES.map((c) => c.name));

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.').refine(isRealDate, 'Not a real date.');
export const RangeArg = z
  .union([z.enum(NAMED_RANGES), z.object({ from: Day, to: Day }).strict()])
  .describe('A named range, or {from, to} dates within the data.');
export const CompareArg = z.enum(['prev_period', 'last_year', 'none']).describe('What to compare with. Default: the same dates last year for ytd, otherwise the period just before.');
export const FiltersArg = z
  .object({
    region: z.array(z.enum(REGION_NAMES)).min(1).optional(),
    channel: z.array(z.enum(CHANNEL_NAMES)).min(1).optional(),
    segment: z.array(z.enum(SEGMENT_NAMES)).min(1).optional(),
    brand: z.array(z.enum(BRAND_NAMES)).min(1).optional(),
    category: z.array(z.enum(CATEGORY_NAMES)).min(1).optional()
  })
  .strict()
  .default({});
export type Filters = z.infer<typeof FiltersArg>;
export const metricEnum = <K extends MetricKey>(keys: readonly K[]) => z.enum(keys as unknown as [K, ...K[]]);
export const DIMENSIONS = ['region', 'channel', 'segment', 'category', 'brand'] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** Who is asking. Set by the server from the session, never by the model. */
export type Scope = { regionIds?: number[]; label: string };
export const ALL_REGIONS: Scope = { label: 'All regions' };
export const scopeForRegions = (regionNames: string[]): Scope => ({ regionIds: regionNames.map(idOf.region), label: `${regionNames.join(', ')} region data` });

export type ToolContext = {
  queue: DbQueue;
  asOf: string;
  dataStart: string;
  scope: Scope;
  /** The signed-in account's grid features, applied to the grids the server streams. Unset: sorting and paging only. */
  grid?: GridFeatures;
};

export type ToolMeta = {
  range: Range;
  compare: CompareRange | null;
  scope: string;
  notes: string[];
  [k: string]: unknown;
};
export type ToolSuccess<R = Record<string, unknown>> = { ok: true; tool: string; rows: R[]; meta: ToolMeta };
export type ToolFailure = { ok: false; tool: string; error: { code: string; message: string; details?: string[] } };
export type ToolResult<R = Record<string, unknown>> = ToolSuccess<R> | ToolFailure;

export class ToolError extends Error {
  readonly code: string;
  readonly details?: string[];
  constructor(code: string, message: string, details?: string[]) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

/** Bind parameters as $1, $2, ... in the order they're added. */
export class Params {
  readonly values: unknown[] = [];
  add(v: unknown): string {
    this.values.push(v);
    return `$${this.values.length}`;
  }
  date(v: string): string {
    return `${this.add(v)}::date`;
  }
}

/** WHERE conditions for filters plus the caller's scope, over a table with region_id, channel_id, brand_id, category_id and segment. */
export function filterConditions(p: Params, f: Filters, scope: Scope, alias = 'f'): string[] {
  const c: string[] = [];
  if (f.region) c.push(`${alias}.region_id = ANY(${p.add(f.region.map(idOf.region))}::int[])`);
  if (f.channel) c.push(`${alias}.channel_id = ANY(${p.add(f.channel.map(idOf.channel))}::int[])`);
  if (f.brand) c.push(`${alias}.brand_id = ANY(${p.add(f.brand.map(idOf.brand))}::int[])`);
  if (f.category) c.push(`${alias}.category_id = ANY(${p.add(f.category.map(idOf.category))}::int[])`);
  if (f.segment) c.push(`${alias}.segment = ANY(${p.add(f.segment)}::text[])`);
  if (scope.regionIds) c.push(`${alias}.region_id = ANY(${p.add(scope.regionIds)}::int[])`);
  return c;
}

/** The SQL that names a dimension's value for each ledger row, and the join it needs. */
export function dimensionKey(d: Dimension, alias = 'f'): { key: string; join: string } {
  switch (d) {
    case 'segment': return { key: `${alias}.segment`, join: '' };
    case 'region': return { key: 'd.name', join: `JOIN sales.regions d ON d.id = ${alias}.region_id` };
    case 'channel': return { key: 'd.name', join: `JOIN sales.channels d ON d.id = ${alias}.channel_id` };
    case 'brand': return { key: 'd.name', join: `JOIN sales.brands d ON d.id = ${alias}.brand_id` };
    case 'category': return { key: 'd.name', join: `JOIN sales.categories d ON d.id = ${alias}.category_id` };
  }
}

export function periods(ctx: ToolContext, range: RangeInput, compare?: CompareMode) {
  try {
    const r = resolveRange(range, ctx.asOf, ctx.dataStart);
    const c = compareRange(r, compare ?? defaultCompare(range), ctx.dataStart);
    const notes: string[] = [];
    if (r.clipped) notes.push(`The range was shortened to the dates the data covers: ${r.label}.`);
    if ((compare ?? defaultCompare(range)) !== 'none' && !c) notes.push(`No comparison: the period before ${r.label} isn't fully in the data, which starts ${ctx.dataStart}.`);
    return { r, c, notes };
  } catch (e) {
    if (e instanceof BadRangeError) throw new ToolError('bad_range', e.message);
    throw e;
  }
}

export async function query<T = Record<string, unknown>>(ctx: ToolContext, tool: string, req: Omit<QueryRequest, 'tool' | 'scope'>): Promise<T[]> {
  const out = await ctx.queue.run<T>({ ...req, tool, scope: ctx.scope.label });
  if (!out.ok) {
    const friendly = out.code === 'timeout' ? 'This query took too long and was stopped. Try a shorter date range.'
      : out.code === 'db_unavailable' || out.code === 'closed' ? 'The sales database is unavailable right now.'
      : 'The query failed.';
    throw new ToolError(out.code, friendly, [out.message]);
  }
  return out.rows;
}

/** Change between two values: relative for money and counts, in points for ratios. */
export function change(key: MetricKey, value: number | null, previous: number | null) {
  if (value === null || previous === null) return { delta: null, change_pct: null };
  const delta = round(value - previous, METRICS[key].format === 'percent' ? 4 : 2);
  const change_pct = METRICS[key].format === 'percent' || previous === 0 ? null : round((value - previous) / Math.abs(previous), 4);
  return { delta, change_pct };
}

export const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** Who the numbers cover: the account's scope, narrowed by any region or channel filter on the query. */
function coverageLabel(scope: Scope, filters?: Filters): string {
  const parts = [filters?.region?.length ? filters.region.join(', ') : scope.label];
  if (filters?.channel?.length) parts.push(filters.channel.join(', '));
  return parts.join(' · ');
}

export function meta(r: Range, c: CompareRange | null, ctx: ToolContext, notes: string[], extra: Record<string, unknown> = {}, filters?: Filters): ToolMeta {
  return { range: r, compare: c, scope: coverageLabel(ctx.scope, filters), notes, ...extra };
}

export type ToolDef<A extends z.ZodTypeAny = z.ZodTypeAny> = {
  name: string;
  description: string;
  /** Queue priority for this tool's queries: 0 KPIs, 1 charts, 2 detail grids. */
  priority: number;
  args: A;
  run: (args: z.infer<A>, ctx: ToolContext) => Promise<ToolSuccess>;
};
export const defineTool = <A extends z.ZodTypeAny>(def: ToolDef<A>) => def;

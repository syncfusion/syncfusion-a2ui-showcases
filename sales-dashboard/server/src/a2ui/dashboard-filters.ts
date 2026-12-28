// Filters applied without the AI: the same layout, with every query's period, region or channel changed. The server
// rewrites the query arguments itself; the tools still validate them, and the account's scope still applies on top.
import { z } from 'zod';
import type { DataQuery } from '@sales/a2ui/types';
import { CHANNEL_NAMES, REGION_NAMES } from '../tools/common.ts';

const FILTER_RANGES = ['last_month', 'last_quarter', 'ytd', 'last_12_months'] as const;

export const DashboardFiltersSchema = z.object({
  range: z.enum(FILTER_RANGES).optional(),
  region: z.enum(REGION_NAMES).nullable().optional(),
  channel: z.enum(CHANNEL_NAMES).nullable().optional()
}).strict();
export type DashboardFilters = z.infer<typeof DashboardFiltersSchema>;

/**
 * A query with the filters applied. `range` replaces the period for tools that take one (lifetime value ignores it in
 * the tool itself). `region` and `channel` replace that filter, and null removes it. A query that breaks down by the
 * filtered dimension still runs; it shows the one value.
 */
export function applyFilters(q: DataQuery, f: DashboardFilters): DataQuery {
  const args: Record<string, unknown> = { ...(q.args as Record<string, unknown>) };
  if (f.range) {
    args.range = f.range;
    // A year-on-year comparison stays one; any other comparison follows the new period.
    if (args.compare && args.compare !== 'last_year' && args.compare !== 'none') delete args.compare;
  }
  if (f.region !== undefined || f.channel !== undefined) {
    const filters: Record<string, unknown> = { ...((args.filters as Record<string, unknown>) ?? {}) };
    if (f.region !== undefined) { if (f.region) filters.region = [f.region]; else delete filters.region; }
    if (f.channel !== undefined) { if (f.channel) filters.channel = [f.channel]; else delete filters.channel; }
    args.filters = filters;
  }
  return { ...q, args };
}

/** The filters a dashboard currently shows, read back from its queries (the first query that sets each one). */
export function currentFilters(queries: DataQuery[]): { range: string | null; region: string | null; channel: string | null } {
  const out = { range: null as string | null, region: null as string | null, channel: null as string | null };
  for (const q of queries) {
    const a = q.args as { range?: unknown; filters?: { region?: string[]; channel?: string[] } };
    if (out.range === null && typeof a.range === 'string') out.range = a.range;
    if (out.region === null && a.filters?.region?.length === 1) out.region = a.filters.region[0];
    if (out.channel === null && a.filters?.channel?.length === 1) out.channel = a.filters.channel[0];
  }
  return out;
}

import type { Filters } from './common.ts';
import { z } from 'zod';
import { METRICS, out } from './metrics.ts';
import { bucketLabel, buckets } from './ranges.ts';
import { CompareArg, DIMENSIONS, FiltersArg, Params, RangeArg, defineTool, dimensionKey, filterConditions, meta, periods, query, round } from './common.ts';

const rr = (c?: string) => out(METRICS.return_rate, METRICS.return_rate.sql(c));
const sumIf = (e: string, c: string) => `SUM(${e}) FILTER (WHERE ${c})`;

export const returnsAnalysis = defineTool({
  name: 'returns_analysis',
  description: 'Returns for a period: return rate, units returned and returns value, by region, channel, segment, category, brand, reason or month, with the comparison period\'s return rate.',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('last_quarter'),
      by: z.enum([...DIMENSIONS, 'reason', 'month']).default('category'),
      compare: CompareArg.optional(),
      filters: FiltersArg
    })
    .strict(),
  async run(args, ctx) {
    const { r, c, notes } = periods(ctx, args.range, args.by === 'month' ? 'none' : args.compare);
    const p = new Params();
    const cur = `f.day BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`;
    const prev = c ? `f.day BETWEEN ${p.date(c.from)} AND ${p.date(c.to)}` : null;
    const filters = filterConditions(p, args.filters, ctx.scope);
    const where = [prev ? `(${cur} OR ${prev})` : cur, ...filters].join(' AND ');

    // Totals for the whole selection: the denominator for reasons, and the headline rate.
    const [totals] = await query<Record<string, number | null>>(ctx, this.name, {
      sql: `SELECT ${sumIf('f.qty', cur)}::float8 AS sold_units, ${sumIf('f.returned_qty', cur)}::float8 AS returned_units,
       ${out(METRICS.returns_value, METRICS.returns_value.sql(cur))} AS returns_value, ${rr(cur)} AS return_rate, ${prev ? rr(prev) : 'NULL::float8'} AS previous_rate
FROM sales.fact_ledger f WHERE ${where}`,
      params: p.values,
      priority: this.priority,
      label: 'totals'
    });

    let rows: Record<string, unknown>[];
    if (args.by === 'reason') {
      const raw = await query<{ key: string; returned_units: number; returns_value: number; previous_units: number | null }>(ctx, this.name, {
        sql: `SELECT f.reason AS key, ${sumIf('f.returned_qty', cur)}::float8 AS returned_units, ${out(METRICS.returns_value, METRICS.returns_value.sql(cur))} AS returns_value,
       ${prev ? `${sumIf('f.returned_qty', prev)}::float8` : 'NULL::float8'} AS previous_units
FROM sales.fact_ledger f WHERE f.kind = 'return' AND ${where} GROUP BY 1`,
        params: p.values,
        priority: this.priority,
        label: 'by reason'
      });
      const sold = totals.sold_units ?? 0;
      const returned = totals.returned_units ?? 0;
      rows = raw
        .filter((x) => x.returned_units)
        .sort((a, b) => b.returned_units - a.returned_units)
        .map((x) => ({ key: x.key, returned_units: x.returned_units, returns_value: x.returns_value, share: returned ? round(x.returned_units / returned, 4) : null, rate_contribution: sold ? round(x.returned_units / sold, 4) : null, previous_units: x.previous_units ?? null }));
      notes.push('A reason\'s rate contribution is its returned units divided by all units sold in the period.');
    } else if (args.by === 'month') {
      const raw = await query<{ bucket: string; sold_units: number; returned_units: number; returns_value: number; return_rate: number | null }>(ctx, this.name, {
        sql: `SELECT to_char(date_trunc('month', f.day), 'YYYY-MM-DD') AS bucket, SUM(f.qty)::float8 AS sold_units, SUM(f.returned_qty)::float8 AS returned_units,
       ${out(METRICS.returns_value, METRICS.returns_value.sql())} AS returns_value, ${rr()} AS return_rate
FROM sales.fact_ledger f WHERE ${where} GROUP BY 1`,
        params: p.values,
        priority: this.priority,
        label: 'by month'
      });
      const byBucket = new Map(raw.map((x) => [x.bucket, x]));
      const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
      rows = buckets(r, 'month').map((b) => ({ period: b, label: bucketLabel(b, 'month', sameYear), sold_units: byBucket.get(b)?.sold_units ?? 0, returned_units: byBucket.get(b)?.returned_units ?? 0, returns_value: byBucket.get(b)?.returns_value ?? 0, return_rate: byBucket.get(b)?.return_rate ?? null }));
    } else {
      const dim = dimensionKey(args.by);
      const raw = await query<Record<string, number | string | null>>(ctx, this.name, {
        sql: `SELECT ${dim.key} AS key, ${sumIf('f.qty', cur)}::float8 AS sold_units, ${sumIf('f.returned_qty', cur)}::float8 AS returned_units,
       ${out(METRICS.returns_value, METRICS.returns_value.sql(cur))} AS returns_value, ${rr(cur)} AS return_rate, ${prev ? rr(prev) : 'NULL::float8'} AS previous_rate
FROM sales.fact_ledger f ${dim.join} WHERE ${where} GROUP BY 1`,
        params: p.values,
        priority: this.priority,
        label: `by ${args.by}`
      });
      rows = raw
        .filter((x) => x.sold_units !== null)
        .sort((a, b) => Number(b.return_rate ?? -1) - Number(a.return_rate ?? -1))
        .map((x) => ({ ...x, delta_pts: x.return_rate !== null && x.previous_rate !== null ? round(Number(x.return_rate) - Number(x.previous_rate), 4) : null }));
    }
    return { ok: true, tool: this.name, rows, meta: meta(r, c, ctx, notes, { by: args.by, totals }, (args as { filters?: Filters }).filters) };
  }
});

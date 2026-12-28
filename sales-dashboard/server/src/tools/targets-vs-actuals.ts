import type { Filters } from './common.ts';
import { z } from 'zod';
import { idOf } from '../db/config.ts';
import { METRICS, out } from './metrics.ts';
import { BRAND_NAMES, Params, REGION_NAMES, RangeArg, defineTool, filterConditions, meta, periods, query, round } from './common.ts';

export const targetsVsActuals = defineTool({
  name: 'targets_vs_actuals',
  description: 'Net sales against target by region, brand or month, with variance and attainment. Targets are set monthly by region and brand; part months get a share of the month\'s target by days.',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('ytd'),
      by: z.enum(['region', 'brand', 'month']).default('region'),
      filters: z
        .object({ region: z.array(z.enum(REGION_NAMES)).min(1).optional(), brand: z.array(z.enum(BRAND_NAMES)).min(1).optional() })
        .strict()
        .default({})
        .describe('Targets exist only by region and brand, so only those filters apply.')
    })
    .strict(),
  async run(args, ctx) {
    const { r, notes } = periods(ctx, args.range, 'none');
    const p = new Params();
    const from = p.date(r.from);
    const to = p.date(r.to);
    const tConds: string[] = [];
    if (args.filters.region) tConds.push(`t.region_id = ANY(${p.add(args.filters.region.map(idOf.region))}::int[])`);
    if (args.filters.brand) tConds.push(`t.brand_id = ANY(${p.add(args.filters.brand.map(idOf.brand))}::int[])`);
    if (ctx.scope.regionIds) tConds.push(`t.region_id = ANY(${p.add(ctx.scope.regionIds)}::int[])`);
    const fConds = [`f.day BETWEEN ${from} AND ${to}`, ...filterConditions(p, args.filters, ctx.scope)];
    const key = {
      region: { t: 'd.name', f: 'd.name', tJoin: 'JOIN sales.regions d ON d.id = t.region_id', fJoin: 'JOIN sales.regions d ON d.id = f.region_id' },
      brand: { t: 'd.name', f: 'd.name', tJoin: 'JOIN sales.brands d ON d.id = t.brand_id', fJoin: 'JOIN sales.brands d ON d.id = f.brand_id' },
      month: { t: `to_char(t.month, 'YYYY-MM')`, f: `to_char(date_trunc('month', f.day), 'YYYY-MM')`, tJoin: '', fJoin: '' }
    }[args.by];
    const monthEnd = `(t.month + interval '1 month' - interval '1 day')::date`;
    const sql = `WITH t AS (
  SELECT ${key.t} AS key,
         SUM(t.target_net_sales * (LEAST(${monthEnd}, ${to}) - GREATEST(t.month, ${from}) + 1)::numeric / extract(day FROM ${monthEnd})::numeric) AS target
  FROM sales.targets t ${key.tJoin}
  WHERE t.month <= ${to} AND ${monthEnd} >= ${from}${tConds.length ? ` AND ${tConds.join(' AND ')}` : ''}
  GROUP BY 1
), a AS (
  SELECT ${key.f} AS key, ${METRICS.net_sales.sql()} AS actual
  FROM sales.fact_ledger f ${key.fJoin}
  WHERE ${fConds.join(' AND ')}
  GROUP BY 1
)
SELECT COALESCE(t.key, a.key) AS key, round(t.target, 2)::float8 AS target, ${out(METRICS.net_sales, 'a.actual')} AS actual
FROM t FULL JOIN a ON a.key = t.key
ORDER BY 1`;
    const raw = await query<{ key: string; target: number | null; actual: number | null }>(ctx, this.name, { sql, params: p.values, priority: this.priority, label: `by ${args.by}` });
    const status = (att: number | null) => (att === null ? null : att >= 1 ? 'ahead' : att >= 0.97 ? 'on track' : 'behind');
    const rows = raw.map((x) => {
      const target = x.target ?? 0;
      const actual = x.actual ?? 0;
      const attainment = target ? round(actual / target, 4) : null;
      return { key: x.key, target, actual, variance: round(actual - target, 2), variance_pct: target ? round((actual - target) / target, 4) : null, attainment, status: status(attainment) };
    });
    if (args.by !== 'month') rows.sort((a, b) => b.actual - a.actual);
    const target = round(rows.reduce((s, x) => s + x.target, 0), 2);
    const actual = round(rows.reduce((s, x) => s + x.actual, 0), 2);
    if (!(r.from.endsWith('-01') && r.days >= 28)) notes.push('Targets for part months are a share of the monthly target by days.');
    return { ok: true, tool: this.name, rows, meta: meta(r, null, ctx, notes, { by: args.by, totals: { target, actual, variance: round(actual - target, 2), attainment: target ? round(actual / target, 4) : null } }, (args as { filters?: Filters }).filters) };
  }
});

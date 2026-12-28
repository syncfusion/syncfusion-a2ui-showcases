import type { Filters } from './common.ts';
import { z } from 'zod';
import { METRICS, out } from './metrics.ts';
import { DIMENSIONS, FiltersArg, Params, RangeArg, defineTool, dimensionKey, filterConditions, meta, periods, query } from './common.ts';

const MIN_UNITS_FOR_RATIOS = 20;

export const topProducts = defineTool({
  name: 'top_products',
  description: 'Products ranked by net sales, units, orders, gross margin or return rate (top or bottom), optionally the top N within each region, channel, segment, category or brand.',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('last_quarter'),
      metric: z.enum(['net_sales', 'units', 'orders', 'margin', 'return_rate']).default('net_sales'),
      order: z.enum(['top', 'bottom']).default('top'),
      limit: z.number().int().min(1).max(50).default(10),
      by: z.enum(DIMENSIONS).optional().describe('Rank within each group instead of overall. limit then applies per group, at most 10.'),
      filters: FiltersArg
    })
    .strict(),
  async run(args, ctx) {
    const { r, notes } = periods(ctx, args.range, 'none');
    const p = new Params();
    const dim = args.by ? dimensionKey(args.by) : null;
    const where = [`f.day BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`, ...filterConditions(p, args.filters, ctx.scope)];
    const ratio = args.metric === 'margin' || args.metric === 'return_rate';
    const limit = args.by ? Math.min(args.limit, 10) : args.limit;
    if (args.by && args.limit > 10) notes.push('Ranking within groups shows at most 10 per group.');
    if (ratio) notes.push(`Products with fewer than ${MIN_UNITS_FOR_RATIOS} units sold in the period are left out of a ${METRICS[args.metric].label.toLowerCase()} ranking.`);
    const sql = `WITH p AS (
  SELECT f.product_id${dim ? `, ${dim.key} AS grp` : ''},
         ${out(METRICS.net_sales, METRICS.net_sales.sql())} AS net_sales,
         SUM(f.qty)::int AS units,
         ${out(METRICS.orders, METRICS.orders.sql())}::int AS orders,
         ${out(METRICS.margin, METRICS.margin.sql())} AS margin,
         ${out(METRICS.return_rate, METRICS.return_rate.sql())} AS return_rate
  FROM sales.fact_ledger f ${dim?.join ?? ''}
  WHERE ${where.join(' AND ')}
  GROUP BY 1${dim ? ', 2' : ''}
  ${ratio ? `HAVING SUM(f.qty) >= ${MIN_UNITS_FOR_RATIOS}` : ''}
), ranked AS (
  SELECT p.*, ROW_NUMBER() OVER (${dim ? 'PARTITION BY p.grp ' : ''}ORDER BY p.${args.metric} ${args.order === 'top' ? 'DESC' : 'ASC'} NULLS LAST, p.product_id) AS rank
  FROM p
)
SELECT ranked.rank::int AS rank, ${dim ? 'ranked.grp AS "group", ' : ''}pr.name AS product, b.name AS brand, c.name AS category,
       ranked.net_sales, ranked.units, ranked.orders, ranked.margin, ranked.return_rate
FROM ranked
JOIN sales.products pr ON pr.id = ranked.product_id
JOIN sales.brands b ON b.id = pr.brand_id
JOIN sales.categories c ON c.id = pr.category_id
WHERE ranked.rank <= ${p.add(limit)}
ORDER BY ${dim ? 'ranked.grp, ' : ''}ranked.rank`;
    const rows = await query(ctx, this.name, { sql, params: p.values, priority: this.priority, label: `${args.order} by ${args.metric}` });
    return { ok: true, tool: this.name, rows, meta: meta(r, null, ctx, notes, { metric: args.metric, order: args.order, by: args.by ?? null }, (args as { filters?: Filters }).filters) };
  }
});

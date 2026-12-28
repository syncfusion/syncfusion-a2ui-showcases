import type { Filters } from './common.ts';
import { z } from 'zod';
import { METRICS, out } from './metrics.ts';
import { FiltersArg, Params, RangeArg, defineTool, filterConditions, meta, periods, query } from './common.ts';

export const topCustomers = defineTool({
  name: 'top_customers',
  description: 'Customers ranked by net sales or orders in a period, or by lifetime value. Lifetime value is always all-time net sales, whatever the range.',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('last_12_months'),
      metric: z.enum(['net_sales', 'orders', 'lifetime_value']).default('net_sales'),
      limit: z.number().int().min(1).max(50).default(10),
      filters: FiltersArg
    })
    .strict(),
  async run(args, ctx) {
    const lifetime = args.metric === 'lifetime_value';
    const { r, notes } = periods(ctx, lifetime ? 'all_time' : args.range, 'none');
    if (lifetime) notes.push('Lifetime value is net sales across all time, so the date range doesn\'t apply.');
    const p = new Params();
    const filters = filterConditions(p, args.filters, ctx.scope);
    const inRange = [`f.day BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`, ...filters];
    const sortBy = lifetime ? 'ltv.lifetime_value' : args.metric === 'orders' ? 'per.orders' : 'per.net_sales';
    const sql = `WITH per AS (
  SELECT f.customer_id, ${out(METRICS.net_sales, METRICS.net_sales.sql())} AS net_sales, ${METRICS.orders.sql()}::int AS orders
  FROM sales.fact_ledger f
  WHERE ${inRange.join(' AND ')}
  GROUP BY 1
), ltv AS (
  SELECT f.customer_id, ${out(METRICS.net_sales, METRICS.net_sales.sql())} AS lifetime_value,
         to_char(MIN(f.day) FILTER (WHERE f.kind = 'sale'), 'YYYY-MM-DD') AS first_order,
         to_char(MAX(f.day) FILTER (WHERE f.kind = 'sale'), 'YYYY-MM-DD') AS last_order
  FROM sales.fact_ledger f
  WHERE f.customer_id IN (SELECT customer_id FROM per)${filters.length ? ` AND ${filters.join(' AND ')}` : ''}
  GROUP BY 1
)
SELECT (ROW_NUMBER() OVER (ORDER BY ${sortBy} DESC NULLS LAST, c.id))::int AS rank,
       c.name AS customer, c.segment, rg.name AS region,
       per.net_sales, per.orders, ltv.lifetime_value, ltv.first_order, ltv.last_order
FROM per
JOIN ltv ON ltv.customer_id = per.customer_id
JOIN sales.customers c ON c.id = per.customer_id
JOIN sales.regions rg ON rg.id = c.region_id
ORDER BY ${sortBy} DESC NULLS LAST, c.id
LIMIT ${p.add(args.limit)}`;
    const rows = await query(ctx, this.name, { sql, params: p.values, priority: this.priority, label: `by ${args.metric}` });
    return { ok: true, tool: this.name, rows, meta: meta(r, null, ctx, notes, { metric: args.metric }, (args as { filters?: Filters }).filters) };
  }
});

import type { Filters } from './common.ts';
import { z } from 'zod';
import { idOf } from '../db/config.ts';
import { FiltersArg, Params, RangeArg, defineTool, meta, periods, query } from './common.ts';

export const MAX_DETAIL_ROWS = 2000;

export const orderDetails = defineTool({
  name: 'order_details',
  description: `Order rows for a detail grid, newest or largest first, at most ${MAX_DETAIL_ROWS}. Filters apply in the database before the limit, and the result says how many orders matched in total.`,
  priority: 2,
  args: z
    .object({
      range: RangeArg.default('last_month'),
      status: z.enum(['qualifying', 'all']).default('qualifying').describe('qualifying = delivered or shipped, the orders every metric counts.'),
      sort: z.enum(['newest', 'largest']).default('newest'),
      limit: z.number().int().min(1).max(MAX_DETAIL_ROWS).default(500),
      filters: FiltersArg
    })
    .strict(),
  async run(args, ctx) {
    const { r, notes } = periods(ctx, args.range, 'none');
    const p = new Params();
    const f = args.filters;
    const orderConds = [`o.order_date BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`];
    if (args.status === 'qualifying') orderConds.push(`o.status IN ('delivered', 'shipped')`);
    if (f.region) orderConds.push(`o.region_id = ANY(${p.add(f.region.map(idOf.region))}::int[])`);
    if (f.channel) orderConds.push(`o.channel_id = ANY(${p.add(f.channel.map(idOf.channel))}::int[])`);
    if (f.segment) orderConds.push(`c.segment = ANY(${p.add(f.segment)}::text[])`);
    if (ctx.scope.regionIds) orderConds.push(`o.region_id = ANY(${p.add(ctx.scope.regionIds)}::int[])`);
    const lineConds: string[] = [];
    if (f.brand) lineConds.push(`pr.brand_id = ANY(${p.add(f.brand.map(idOf.brand))}::int[])`);
    if (f.category) lineConds.push(`pr.category_id = ANY(${p.add(f.category.map(idOf.category))}::int[])`);
    if (lineConds.length) notes.push('With a brand or category filter, each order shows only its matching lines.');
    const sql = `WITH o AS (
  SELECT o.id, o.order_date, o.status, o.customer_id, o.region_id, o.channel_id
  FROM sales.orders o JOIN sales.customers c ON c.id = o.customer_id
  WHERE ${orderConds.join(' AND ')}
), l AS (
  SELECT l.order_id, COUNT(*)::int AS lines, SUM(l.qty)::int AS units,
         SUM(l.qty * l.unit_price) AS gross, SUM(l.qty * l.unit_price * l.discount) AS discount,
         SUM(COALESCE(rt.qty, 0) * l.unit_price * (1 - l.discount)) AS returns_value
  FROM o
  JOIN sales.order_lines l ON l.order_id = o.id
  ${lineConds.length ? `JOIN sales.products pr ON pr.id = l.product_id AND ${lineConds.join(' AND ')}` : ''}
  LEFT JOIN (SELECT order_line_id, SUM(qty) AS qty FROM sales.returns GROUP BY 1) rt ON rt.order_line_id = l.id
  GROUP BY l.order_id
)
SELECT o.id AS order_id, to_char(o.order_date, 'YYYY-MM-DD') AS order_date, c.name AS customer, c.segment, rg.name AS region, ch.name AS channel, o.status,
       l.lines, l.units, round(l.gross, 2)::float8 AS gross, round(l.discount, 2)::float8 AS discount, round(l.returns_value, 2)::float8 AS returns,
       round(l.gross - l.discount - l.returns_value, 2)::float8 AS net,
       (COUNT(*) OVER ())::int AS total_matching
FROM o
JOIN l ON l.order_id = o.id
JOIN sales.customers c ON c.id = o.customer_id
JOIN sales.regions rg ON rg.id = o.region_id
JOIN sales.channels ch ON ch.id = o.channel_id
ORDER BY ${args.sort === 'newest' ? 'o.order_date DESC, o.id DESC' : 'l.gross - l.discount - l.returns_value DESC, o.id DESC'}
LIMIT ${p.add(args.limit)}`;
    const raw = await query<Record<string, unknown> & { total_matching: number }>(ctx, this.name, { sql, params: p.values, priority: this.priority, label: `${args.sort} ${args.limit}` });
    const total = raw[0]?.total_matching ?? 0;
    const rows = raw.map(({ total_matching: _, ...rest }) => rest);
    notes.push('Each order\'s returns are all returns on it so far, whatever month they came back in.');
    const footer = total > rows.length
      ? `Showing ${rows.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} matching orders · sorting and filtering apply to the loaded rows · narrow the date range to see the rest`
      : `${total.toLocaleString('en-US')} matching orders`;
    return { ok: true, tool: this.name, rows, meta: meta(r, null, ctx, notes, { total, loaded: rows.length, footer }, (args as { filters?: Filters }).filters) };
  }
});

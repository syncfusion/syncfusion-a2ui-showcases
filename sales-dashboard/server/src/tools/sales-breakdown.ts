import type { Filters } from './common.ts';
import { z } from 'zod';
import { addsUpBy, metric, out } from './metrics.ts';
import { CompareArg, DIMENSIONS, FiltersArg, Params, RangeArg, change, defineTool, dimensionKey, filterConditions, meta, metricEnum, periods, query, round } from './common.ts';

export const salesBreakdown = defineTool({
  name: 'sales_breakdown',
  description: 'A metric split by region, channel, segment, category or brand, largest first, with each group\'s share of the total and the change from the comparison period.',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('last_quarter'),
      by: z.enum(DIMENSIONS),
      metric: metricEnum(['net_sales', 'gross_sales', 'orders', 'units', 'aov', 'margin', 'return_rate'] as const).default('net_sales'),
      top: z.number().int().min(1).max(12).optional().describe('Keep the largest N groups; the rest are combined into "Other" when the metric can be summed.'),
      compare: CompareArg.optional(),
      filters: FiltersArg
    })
    .strict(),
  async run(args, ctx) {
    const m = metric(args.metric);
    const { r, c, notes } = periods(ctx, args.range, args.compare);
    const p = new Params();
    const cur = `f.day BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`;
    const prev = c ? `f.day BETWEEN ${p.date(c.from)} AND ${p.date(c.to)}` : null;
    const dim = dimensionKey(args.by);
    const where = [prev ? `(${cur} OR ${prev})` : cur, ...filterConditions(p, args.filters, ctx.scope)];
    // The empty grouping set adds the true overall value: an order with three brands counts once there, not three times.
    const raw = await query<{ key: string | null; is_total: number; value: number | null; previous: number | null }>(ctx, this.name, {
      sql: `SELECT ${dim.key} AS key, GROUPING(${dim.key}) AS is_total, ${out(m, m.sql(cur))} AS value, ${prev ? out(m, m.sql(prev)) : 'NULL::float8'} AS previous\nFROM sales.fact_ledger f ${dim.join}\nWHERE ${where.join(' AND ')}\nGROUP BY GROUPING SETS ((${dim.key}), ())`,
      params: p.values,
      priority: this.priority,
      label: `by ${args.by}`
    });
    const overall = raw.find((x) => x.is_total === 1);
    const addsUp = addsUpBy(m, args.by);
    const sorted = raw.filter((x) => x.is_total === 0 && x.value !== null).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const total = overall?.value ?? null;
    if (!addsUp && m.key === 'orders') notes.push(`An order with several ${args.by === 'brand' ? 'brands' : 'categories'} counts once in each, so the groups add up to more than the ${total ?? 0} orders in total.`);
    let kept = sorted;
    let other: typeof sorted = [];
    if (args.top && sorted.length > args.top) {
      kept = sorted.slice(0, args.top);
      other = sorted.slice(args.top);
    }
    const rows: Record<string, unknown>[] = kept.map((x, i) => ({
      rank: i + 1,
      key: x.key,
      value: x.value,
      previous: x.previous,
      ...change(args.metric, x.value, x.previous),
      share: addsUp && total ? round((x.value ?? 0) / total, 4) : null
    }));
    if (other.length && addsUp) {
      const v = round(other.reduce((s, x) => s + (x.value ?? 0), 0), 2);
      const pv = c ? round(other.reduce((s, x) => s + (x.previous ?? 0), 0), 2) : null;
      rows.push({ rank: null, key: `Other (${other.length})`, value: v, previous: pv, ...change(args.metric, v, pv), share: total ? round(v / total, 4) : null });
    } else if (other.length) notes.push(`Showing the top ${args.top} of ${sorted.length}; ${m.label.toLowerCase()} by ${args.by} can't be added up into "Other".`);
    // total is the overall value for the whole period (for margin, the overall margin), with its comparison.
    return { ok: true, tool: this.name, rows, meta: meta(r, c, ctx, notes, { metric: args.metric, format: m.format, by: args.by, total, total_previous: overall?.previous ?? null, shares_add_up: addsUp }, (args as { filters?: Filters }).filters) };
  }
});

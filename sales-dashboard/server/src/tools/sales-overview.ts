import type { Filters } from './common.ts';
import { z } from 'zod';
import { METRICS, metric, out, type MetricKey } from './metrics.ts';
import { buckets, bucketDays, bucketLabel } from './ranges.ts';
import { CompareArg, FiltersArg, Params, RangeArg, change, defineTool, filterConditions, meta, periods, query } from './common.ts';

const KPIS: MetricKey[] = ['net_sales', 'orders', 'aov', 'units', 'margin'];

export const salesOverview = defineTool({
  name: 'sales_overview',
  description: 'Headline numbers for a period: net sales, orders, average order value, units and gross margin, each with the comparison period, the change, and a small trend for a sparkline.',
  priority: 0,
  args: z.object({ range: RangeArg.default('last_quarter'), compare: CompareArg.optional(), filters: FiltersArg }).strict(),
  async run(args, ctx) {
    const { r, c, notes } = periods(ctx, args.range, args.compare);
    const p = new Params();
    const cur = `f.day BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`;
    const prev = c ? `f.day BETWEEN ${p.date(c.from)} AND ${p.date(c.to)}` : null;
    const where = [prev ? `(${cur} OR ${prev})` : cur, ...filterConditions(p, args.filters, ctx.scope)];
    const cols = KPIS.flatMap((k) => [`${out(metric(k), metric(k).sql(cur))} AS "${k}"`, `${prev ? out(metric(k), metric(k).sql(prev)) : 'NULL::float8'} AS "${k}__prev"`]);
    const [totals] = await query<Record<string, number | null>>(ctx, this.name, {
      sql: `SELECT ${cols.join(',\n       ')}\nFROM sales.fact_ledger f\nWHERE ${where.join(' AND ')}`,
      params: p.values,
      priority: this.priority,
      label: 'kpi-row'
    });

    // Sparkline: weekly for short ranges, monthly otherwise.
    const grain = r.days <= 92 ? 'week' : 'month';
    const sp = new Params();
    const spWhere = [`f.day BETWEEN ${sp.date(r.from)} AND ${sp.date(r.to)}`, ...filterConditions(sp, args.filters, ctx.scope)];
    const spRows = await query<Record<string, number | string | null>>(ctx, this.name, {
      sql: `SELECT to_char(date_trunc('${grain}', f.day), 'YYYY-MM-DD') AS bucket, ${KPIS.map((k) => `${out(metric(k), metric(k).sql())} AS "${k}"`).join(', ')}\nFROM sales.fact_ledger f\nWHERE ${spWhere.join(' AND ')}\nGROUP BY 1`,
      params: sp.values,
      priority: this.priority,
      label: 'sparklines'
    });
    const byBucket = new Map(spRows.map((row) => [row.bucket as string, row]));
    const bs = buckets(r, grain);
    const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);

    const rows = KPIS.map((k) => {
      const value = totals[k] ?? null;
      const previous = totals[`${k}__prev`] ?? null;
      return {
        metric: k,
        label: METRICS[k].label,
        format: METRICS[k].format,
        value,
        previous,
        ...change(k, value, previous),
        spark: bs.map((b) => (byBucket.get(b)?.[k] as number | null | undefined) ?? (METRICS[k].additive ? 0 : null)),
        spark_labels: bs.map((b) => bucketLabel(b, grain, sameYear)),
        /** Whether each sparkline point covers only part of its week or month (at the edges of the range). */
        spark_partial: bs.map((b) => { const { days, full } = bucketDays(b, grain, r); return days < full; })
      };
    });
    if (grain === 'week') notes.push('Sparklines are weekly; the first and last weeks can be partial.');
    return { ok: true, tool: this.name, rows, meta: meta(r, c, ctx, notes, { sparkGrain: grain }, (args as { filters?: Filters }).filters) };
  }
});

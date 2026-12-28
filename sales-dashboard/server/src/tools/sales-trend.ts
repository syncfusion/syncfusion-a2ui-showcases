import type { Filters } from './common.ts';
import { z } from 'zod';
import { addDays, addMonths, daysBetween, monthsBetween } from '../db/dates.ts';
import { addsUpBy, metric, out } from './metrics.ts';
import { autoGrain, bucketDays, bucketLabel, buckets, type Grain } from './ranges.ts';
import { CompareArg, DIMENSIONS, FiltersArg, Params, RangeArg, defineTool, dimensionKey, filterConditions, meta, metricEnum, periods, query } from './common.ts';

const MAX_BUCKETS = 120;
const MAX_SERIES = 8;
const COARSER: Record<Grain, Grain> = { day: 'week', week: 'month', month: 'month' };

export const salesTrend = defineTool({
  name: 'sales_trend',
  description: 'A metric over time by day, week or month. Optionally split into one series per region, channel, segment, category or brand (wide rows: one column per series), or compared with an earlier period.',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('last_12_months'),
      metric: metricEnum(['net_sales', 'gross_sales', 'orders', 'units', 'aov', 'margin', 'return_rate'] as const).default('net_sales'),
      grain: z.enum(['day', 'week', 'month']).optional().describe('Default: day up to 45 days, week up to 190, otherwise month.'),
      splitBy: z.enum(DIMENSIONS).optional(),
      compare: CompareArg.optional().describe('Adds a "previous" column aligned bucket by bucket. Not available with splitBy. Default: none.'),
      filters: FiltersArg
    })
    .strict(),
  async run(args, ctx) {
    const m = metric(args.metric);
    const compareMode = args.splitBy ? 'none' : (args.compare ?? 'none');
    const { r, c, notes } = periods(ctx, args.range, compareMode);
    if (args.splitBy && args.compare && args.compare !== 'none') notes.push('A comparison isn\'t available together with a split, so it was left out.');
    let grain: Grain = args.grain ?? autoGrain(r);
    while (buckets(r, grain).length > MAX_BUCKETS && grain !== 'month') {
      notes.push(`${grain === 'day' ? 'Daily' : 'Weekly'} points would be too many for this range, so it shows ${COARSER[grain]}ly points.`);
      grain = COARSER[grain];
    }
    const dim = args.splitBy ? dimensionKey(args.splitBy) : null;

    // shift moves the comparison period's dates onto the current period, so each point compares the same stretch of time.
    const series = async (from: string, to: string, label: string, shift?: { months?: number; days?: number }) => {
      const p = new Params();
      const day = shift?.months ? `(f.day + make_interval(months => ${p.add(shift.months)}::int))::date` : shift?.days ? `(f.day + ${p.add(shift.days)}::int)` : 'f.day';
      const where = [`f.day BETWEEN ${p.date(from)} AND ${p.date(to)}`, ...filterConditions(p, args.filters, ctx.scope)];
      return query<{ bucket: string; series: string | null; value: number | null }>(ctx, this.name, {
        sql: `SELECT to_char(date_trunc('${grain}', ${day}), 'YYYY-MM-DD') AS bucket, ${dim ? dim.key : 'NULL'} AS series, ${out(m, m.sql())} AS value\nFROM sales.fact_ledger f ${dim?.join ?? ''}\nWHERE ${where.join(' AND ')}\nGROUP BY 1, 2`,
        params: p.values,
        priority: this.priority,
        label
      });
    };

    const bs = buckets(r, grain);
    // A bucket with no sales is zero for amounts and counts, but has no value for ratios.
    const empty = m.additive ? 0 : null;
    const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
    const current = await series(r.from, r.to, 'trend');
    // days: how many of the bucket's days are in the range. A part week or month at either end has fewer, so a smaller value there isn't a drop.
    const rows: Record<string, string | number | boolean | null>[] = bs.map((b) => {
      const { days, full } = bucketDays(b, grain, r);
      return { period: b, label: bucketLabel(b, grain, sameYear), days, partial: days < full };
    });
    const index = new Map(bs.map((b, i) => [b, i]));
    let seriesNames: string[] = ['value'];

    if (dim) {
      const totals = new Map<string, number>();
      for (const row of current) totals.set(row.series!, (totals.get(row.series!) ?? 0) + (row.value ?? 0));
      const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
      seriesNames = ranked.slice(0, MAX_SERIES);
      if (ranked.length > MAX_SERIES) notes.push(`Showing the top ${MAX_SERIES} of ${ranked.length} ${args.splitBy}s.`);
      for (const row of rows) for (const s of seriesNames) row[s] = empty;
      for (const row of current) {
        const i = index.get(row.bucket);
        if (i !== undefined && seriesNames.includes(row.series!)) rows[i][row.series!] = row.value;
      }
    } else {
      for (const row of rows) row.value = empty;
      for (const row of current) {
        const i = index.get(row.bucket);
        if (i !== undefined) rows[i].value = row.value;
      }
      if (c) {
        // Monthly points over whole months shift by months (Q2's May lines up with Q3's August); otherwise by days.
        const byMonths = grain === 'month' && r.from.endsWith('-01') && c.from.endsWith('-01');
        const shift = byMonths ? { months: monthsBetween(c.from, r.from) } : { days: daysBetween(c.from, r.from) };
        const moved = (d: string) => (shift.months ? addMonths(d, shift.months) : addDays(d, shift.days!));
        // Points the shifted comparison period doesn't reach (a longer current period) get no previous value.
        const from = moved(c.from) > r.from ? moved(c.from) : r.from;
        const to = moved(c.to) < r.to ? moved(c.to) : r.to;
        const covered = new Set(from <= to ? buckets({ ...r, from, to }, grain) : []);
        const prev = new Map((await series(c.from, c.to, 'trend:compare', shift)).map((row) => [row.bucket, row.value]));
        for (const row of rows) row.previous = covered.has(row.period as string) ? (prev.get(row.period as string) ?? empty) : null;
        notes.push(`Each point's previous value is the same stretch of ${c.label}, ${shift.months ? `${shift.months} month${shift.months === 1 ? '' : 's'}` : `${shift.days} days`} earlier.`);
      }
    }
    if (grain === 'week') notes.push('Weeks start on Monday; the first and last weeks can be partial.');
    if (args.splitBy && !addsUpBy(m, args.splitBy)) notes.push(`An order with several ${args.splitBy === 'brand' ? 'brands' : 'categories'} counts in each one's series, so the series add up to more than the total orders.`);
    return { ok: true, tool: this.name, rows, meta: meta(r, c, ctx, notes, { metric: args.metric, format: m.format, grain, x: 'label', series: seriesNames }, (args as { filters?: Filters }).filters) };
  }
});

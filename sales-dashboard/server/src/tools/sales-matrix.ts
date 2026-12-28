// sales_matrix: additive measures for every combination of two or three dimensions, one row per cell
// (for example region × channel, or region × month). It feeds the pivot table and the heatmap, which add cells up
// themselves, so only measures that add up across cells are offered.
import { z } from 'zod';
import { metric, out } from './metrics.ts';
import {
  BRAND_NAMES, CATEGORY_NAMES, CHANNEL_NAMES, DIMENSIONS, FiltersArg, Params, RangeArg, REGION_NAMES, SEGMENT_NAMES,
  ToolError, defineTool, filterConditions, meta, periods, query, type Dimension, type Filters
} from './common.ts';
import { buckets } from './ranges.ts';
import { MAX_DETAIL_ROWS } from './order-details.ts';

const MATRIX_DIMENSIONS = [...DIMENSIONS, 'month'] as const;
export type MatrixDimension = (typeof MATRIX_DIMENSIONS)[number];
/** Measures that add up across cells, so a pivot's totals and a heatmap's cells are always right. */
const MATRIX_METRICS = ['net_sales', 'gross_sales', 'discounts', 'returns_value', 'units', 'orders'] as const;
export type MatrixMetric = (typeof MATRIX_METRICS)[number];
/** An order with lines in two brands or categories falls in both, so order counts there don't add up. */
const LINE_LEVEL: ReadonlySet<string> = new Set(['brand', 'category']);

const DIMENSION_SIZE: Record<Dimension, number> = {
  region: REGION_NAMES.length,
  channel: CHANNEL_NAMES.length,
  segment: SEGMENT_NAMES.length,
  category: CATEGORY_NAMES.length,
  brand: BRAND_NAMES.length
};

/** The SQL for one dimension column, with its own join alias so two or three dimensions can be joined at once. */
function dimensionSql(d: MatrixDimension, i: number): { key: string; join: string } {
  const a = `d${i}`;
  switch (d) {
    case 'month': return { key: "to_char(date_trunc('month', f.day), 'YYYY-MM')", join: '' };
    case 'segment': return { key: 'f.segment', join: '' };
    case 'region': return { key: `${a}.name`, join: `JOIN sales.regions ${a} ON ${a}.id = f.region_id` };
    case 'channel': return { key: `${a}.name`, join: `JOIN sales.channels ${a} ON ${a}.id = f.channel_id` };
    case 'brand': return { key: `${a}.name`, join: `JOIN sales.brands ${a} ON ${a}.id = f.brand_id` };
    case 'category': return { key: `${a}.name`, join: `JOIN sales.categories ${a} ON ${a}.id = f.category_id` };
  }
}

export const salesMatrix = defineTool({
  name: 'sales_matrix',
  description: 'Additive measures for every combination of two or three dimensions, one row per cell (for example region × channel, or region × month). For a pivot table or a heatmap, which add the cells up themselves. Month values are "YYYY-MM".',
  priority: 1,
  args: z
    .object({
      range: RangeArg.default('last_quarter'),
      dimensions: z.array(z.enum(MATRIX_DIMENSIONS)).min(2).max(3).describe('Two or three different dimensions; each becomes a column named after it.'),
      metrics: z.array(z.enum(MATRIX_METRICS)).min(1).max(3).default(['net_sales']).describe('One to three measures; each becomes a column named after it.'),
      filters: FiltersArg
    })
    .strict()
    .superRefine((a, ctx) => {
      if (new Set(a.dimensions).size !== a.dimensions.length) ctx.addIssue({ code: 'custom', path: ['dimensions'], message: 'Each dimension can appear only once.' });
      if (a.metrics && new Set(a.metrics).size !== a.metrics.length) ctx.addIssue({ code: 'custom', path: ['metrics'], message: 'Each measure can appear only once.' });
      if (a.metrics?.includes('orders') && a.dimensions.some((d) => LINE_LEVEL.has(d))) {
        ctx.addIssue({ code: 'custom', path: ['metrics'], message: 'Orders can\'t be split by brand or category: an order with several brands counts in each, so the cells would add up to more than the real total. Use net_sales or units.' });
      }
    }),
  async run(args, ctx) {
    const { r, notes } = periods(ctx, args.range, 'none');
    const metrics = args.metrics.map(metric);
    // Every cell is a row: refuse a breakdown that would be too big to show rather than cutting it short.
    const months = buckets(r, 'month').length;
    const regions = ctx.scope.regionIds?.length ?? REGION_NAMES.length;
    const cells = args.dimensions.reduce((n, d) => n * (d === 'month' ? months : d === 'region' ? regions : DIMENSION_SIZE[d]), 1);
    if (cells > MAX_DETAIL_ROWS) {
      throw new ToolError('too_many_cells', `That breakdown has up to ${cells.toLocaleString('en-US')} cells, more than the ${MAX_DETAIL_ROWS.toLocaleString('en-US')} a pivot or heatmap can show. Use a shorter range or fewer dimensions.`, [`dimensions: ${args.dimensions.join(' × ')}`]);
    }
    const p = new Params();
    const dims = args.dimensions.map((d, i) => ({ name: d, ...dimensionSql(d, i) }));
    const where = [`f.day BETWEEN ${p.date(r.from)} AND ${p.date(r.to)}`, ...filterConditions(p, args.filters, ctx.scope)];
    const select = [...dims.map((d) => `${d.key} AS ${d.name}`), ...metrics.map((m) => `${out(m, m.sql())} AS ${m.key}`)];
    const rows = await query<Record<string, string | number | null>>(ctx, this.name, {
      sql: `SELECT ${select.join(', ')}\nFROM sales.fact_ledger f ${dims.map((d) => d.join).filter(Boolean).join(' ')}\nWHERE ${where.join(' AND ')}\nGROUP BY ${dims.map((_, i) => i + 1).join(', ')}\nORDER BY ${dims.map((_, i) => i + 1).join(', ')}`,
      params: p.values,
      priority: this.priority,
      label: args.dimensions.join(' × ')
    });
    if (args.dimensions.includes('month') && (r.from.slice(8) !== '01' || !isMonthEnd(r.to))) {
      notes.push('The first or last month is only part of a month, so its cells are smaller.');
    }
    return {
      ok: true,
      tool: this.name,
      rows,
      meta: meta(r, null, ctx, notes, { dimensions: args.dimensions, metrics: args.metrics, cells: rows.length }, (args as { filters?: Filters }).filters)
    };
  }
});

/** Whether a YYYY-MM-DD date is the last day of its month. */
function isMonthEnd(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.getUTCDate() === 1;
}

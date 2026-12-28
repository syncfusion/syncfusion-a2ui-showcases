// The shape of each query's result as the data model holds it: a KPI set, or rows with known columns.
// The component guard uses it to check chart bindings before anything is streamed, so a chart can't be bound
// to a column that doesn't exist.
import type { QueryShape } from '@sales/a2ui/component-guard';
import type { DataQuery } from '@sales/a2ui/types';
import { BRAND_NAMES, CATEGORY_NAMES, CHANNEL_NAMES, REGION_NAMES, SEGMENT_NAMES, type Dimension } from '../tools/common.ts';

const DIMENSION_VALUES: Record<Dimension, readonly string[]> = {
  region: REGION_NAMES,
  channel: CHANNEL_NAMES,
  segment: SEGMENT_NAMES,
  category: CATEGORY_NAMES,
  brand: BRAND_NAMES
};

const TREND_BASE = ['period', 'label', 'days', 'partial'];
const COMPARISON = ['value', 'previous', 'delta', 'change_pct'];

/** Columns of one row of the tool's result for these arguments, or null when they can't be known in advance. */
export function resultColumns(tool: string, args: Record<string, unknown>): string[] | null {
  switch (tool) {
    case 'sales_trend': {
      const split = args.splitBy as Dimension | undefined;
      if (split && DIMENSION_VALUES[split]) return [...TREND_BASE, ...DIMENSION_VALUES[split]];
      return args.compare && args.compare !== 'none' ? [...TREND_BASE, 'value', 'previous'] : [...TREND_BASE, 'value'];
    }
    case 'sales_breakdown':
      return ['rank', 'key', ...COMPARISON, 'share'];
    case 'top_products':
      return ['rank', 'product', 'brand', 'category', 'net_sales', 'units', 'orders', 'margin', 'return_rate'];
    case 'top_customers':
      return ['rank', 'customer', 'segment', 'region', 'net_sales', 'orders', 'lifetime_value', 'first_order', 'last_order'];
    case 'returns_analysis': {
      const by = (args.by as string | undefined) ?? 'category';
      if (by === 'month') return ['period', 'label', 'sold_units', 'returned_units', 'returns_value', 'return_rate'];
      if (by === 'reason') return ['key', 'returned_units', 'returns_value', 'share', 'rate_contribution', 'previous_units'];
      return ['key', 'sold_units', 'returned_units', 'returns_value', 'return_rate', 'previous_rate', 'delta_pts'];
    }
    case 'targets_vs_actuals':
      return ['key', 'target', 'actual', 'variance', 'variance_pct', 'attainment', 'status'];
    case 'sales_matrix':
      return [...matrixKeys(args), ...((args.metrics as string[] | undefined) ?? ['net_sales'])];
    case 'order_details':
      return ['order_id', 'order_date', 'customer', 'segment', 'region', 'channel', 'status', 'lines', 'units', 'gross', 'discount', 'returns', 'net'];
    default:
      return null;
  }
}

/** The columns that name a cell of a sales_matrix result (its dimensions); the other columns are its measures. */
function matrixKeys(args: Record<string, unknown>): string[] {
  return Array.isArray(args.dimensions) ? (args.dimensions as unknown[]).filter((d): d is string => typeof d === 'string') : [];
}

/** The guard's view of a query plan. Query names become the data path: /data/<name>. */
export function queryShapes(queries: DataQuery[]): Record<string, QueryShape> {
  return Object.fromEntries(
    queries.map((q) => {
      const name = q.path.replace(/^\/data\//, '');
      const kind = q.tool === 'sales_overview' ? 'kpis' : 'rows';
      const keys = q.tool === 'sales_matrix' ? matrixKeys(q.args) : undefined;
      return [name, { tool: q.tool, kind, columns: kind === 'kpis' ? null : resultColumns(q.tool, q.args), ...(keys ? { keys } : {}) }];
    })
  );
}

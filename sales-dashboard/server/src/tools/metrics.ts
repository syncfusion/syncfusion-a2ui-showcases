// The one place metric formulas are written. Every tool builds its SQL from these, over sales.fact_ledger (alias f).
// Finance still has to confirm the definitions; the glossary for the model's prompt comes from this table too.

export type MetricFormat = 'currency' | 'count' | 'percent';
const METRIC_KEYS = ['net_sales', 'gross_sales', 'discounts', 'returns_value', 'orders', 'units', 'aov', 'cogs', 'margin', 'return_rate'] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export type MetricDef = {
  key: MetricKey;
  label: string;
  format: MetricFormat;
  /** Additive metrics can be summed across groups and shown as a share of the total. */
  additive: boolean;
  definition: string;
  /** SQL over sales.fact_ledger f. `cond` limits the aggregate to some rows (used to get two periods in one pass). */
  sql: (cond?: string) => string;
};

const sum = (expr: string, cond?: string) => (cond ? `SUM(${expr}) FILTER (WHERE ${cond})` : `SUM(${expr})`);
const net = (c?: string) => `(${sum('f.gross', c)} - ${sum('f.discount', c)} - ${sum('f.returns_value', c)})`;
const orders = (c?: string) => `COUNT(DISTINCT f.order_id) FILTER (WHERE f.kind = 'sale'${c ? ` AND (${c})` : ''})`;

export const METRICS: Record<MetricKey, MetricDef> = {
  net_sales: { key: 'net_sales', label: 'Net sales', format: 'currency', additive: true, definition: 'Gross sales minus discounts minus returns. Returns count in the month they come back.', sql: net },
  gross_sales: { key: 'gross_sales', label: 'Gross sales', format: 'currency', additive: true, definition: 'Quantity times unit price, before discounts and returns.', sql: (c) => sum('f.gross', c) },
  discounts: { key: 'discounts', label: 'Discounts', format: 'currency', additive: true, definition: 'Quantity times unit price times the line discount.', sql: (c) => sum('f.discount', c) },
  returns_value: { key: 'returns_value', label: 'Returns', format: 'currency', additive: true, definition: 'Returned quantity times the line\'s net unit price, in the month of the return.', sql: (c) => sum('f.returns_value', c) },
  orders: { key: 'orders', label: 'Orders', format: 'count', additive: true, definition: 'Count of qualifying orders (delivered or shipped) placed in the period.', sql: orders },
  units: { key: 'units', label: 'Units sold', format: 'count', additive: true, definition: 'Units on qualifying order lines placed in the period.', sql: (c) => sum('f.qty', c) },
  aov: { key: 'aov', label: 'Average order value', format: 'currency', additive: false, definition: 'Net sales divided by orders.', sql: (c) => `${net(c)} / NULLIF(${orders(c)}, 0)` },
  cogs: { key: 'cogs', label: 'Cost of goods', format: 'currency', additive: true, definition: 'Units sold times unit cost, less the cost of units returned in the period.', sql: (c) => sum('f.cost', c) },
  margin: { key: 'margin', label: 'Gross margin', format: 'percent', additive: false, definition: '(Net sales minus cost of goods) divided by net sales.', sql: (c) => `(${net(c)} - ${sum('f.cost', c)}) / NULLIF(${net(c)}, 0)` },
  return_rate: { key: 'return_rate', label: 'Return rate', format: 'percent', additive: false, definition: 'Units returned in the period divided by units sold in the period.', sql: (c) => `${sum('f.returned_qty', c)}::numeric / NULLIF(${sum('f.qty', c)}, 0)` }
};

export const metric = (k: MetricKey) => METRICS[k];

/** Metrics where a fall is good news. Everything else is better when it goes up. KPI tiles colour their change from this. */
const LOWER_IS_BETTER: ReadonlySet<MetricKey> = new Set(['discounts', 'returns_value', 'cogs', 'return_rate']);
export const betterDirection = (k: MetricKey): 'up' | 'down' => (LOWER_IS_BETTER.has(k) ? 'down' : 'up');

/** Brand and category are per order line, so one order can fall in several groups. */
const LINE_LEVEL_DIMENSIONS: ReadonlySet<string> = new Set(['brand', 'category', 'product']);
/** Whether a metric's values for each group add up to the overall total. Orders don't, across line-level groups. */
export const addsUpBy = (m: MetricDef, dimension: string) => m.additive && !(m.key === 'orders' && LINE_LEVEL_DIMENSIONS.has(dimension));

/** Wraps a metric expression for output: money to cents, ratios to 4 places, all as JS numbers. */
export function out(m: MetricDef, expr: string): string {
  if (m.format === 'currency') return `round((${expr})::numeric, 2)::float8`;
  if (m.format === 'percent') return `round((${expr})::numeric, 4)::float8`;
  return `(${expr})::float8`;
}

const ORDERS_ONLY_DEFINITION = 'Qualifying orders are delivered or shipped. Processing, on-hold and cancelled orders are left out of every metric.';

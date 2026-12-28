// The connected sales data described for the Connected data screen: each business table with its row count, columns
// and a plain description, the typed query tools the AI may name, and the limits the database runs under. Sample rows
// for one table come from fixed SQL, in the account's scope. None of this is sent to the AI.
import type { ToolContext } from './common.ts';
import { query } from './common.ts';
import { TOOLS } from './registry.ts';
import { MAX_DETAIL_ROWS } from './order-details.ts';

const SAMPLE_ROWS = 8;
const QUERY_TIMEOUT_MS = 8000;

type TableInfo = { about: string; columns: Record<string, string>; scoped: 'region' | 'order' | null; orderBy: string };

/** The business tables, in the order the screen lists them. Internal tables (meta, fact_ledger) are not listed. */
export const TABLES: Record<string, TableInfo> = {
  orders: {
    about: 'One row per order: when, who, where and through which channel.', scoped: 'region', orderBy: 'order_date DESC, id DESC',
    columns: { id: 'Order number', order_date: 'Day the order was placed', customer_id: 'Links to customers', region_id: 'Links to regions; the account scope filters on it', channel_id: 'Links to channels', status: 'delivered, shipped, processing, on_hold or cancelled; cancelled orders never count' }
  },
  order_lines: {
    about: 'Each product on an order, with quantity, price and discount.', scoped: 'order', orderBy: 'id DESC',
    columns: { id: 'Line number', order_id: 'Links to orders', product_id: 'Links to products', qty: 'Units ordered', unit_price: 'Price per unit at the time of the order', discount: 'Share taken off, 0 to under 1' }
  },
  returns: {
    about: 'Units sent back, with the reason and the day they came back.', scoped: 'order', orderBy: 'return_date DESC, id DESC',
    columns: { id: 'Return number', order_line_id: 'Links to order_lines', return_date: 'Day the units came back; returns count in this month', qty: 'Units returned', reason: 'Why they came back' }
  },
  customers: {
    about: 'Customer accounts and their segment.', scoped: 'region', orderBy: 'created_at DESC, id DESC',
    columns: { id: 'Customer number', name: 'Customer name (generated sample data)', segment: 'Consumer, Small Business or Enterprise', region_id: 'Links to regions', created_at: 'Day the account was opened' }
  },
  products: {
    about: 'The product list, with price and cost.', scoped: null, orderBy: 'id',
    columns: { id: 'Product number', name: 'Product name', brand_id: 'Links to brands', category_id: 'Links to categories', unit_price: 'List price', unit_cost: 'Cost per unit, used for gross margin' }
  },
  targets: {
    about: 'Monthly net sales target per region and brand.', scoped: 'region', orderBy: 'month DESC, region_id, brand_id',
    columns: { month: 'First day of the month', region_id: 'Links to regions', brand_id: 'Links to brands', target_net_sales: 'Target for net sales that month' }
  },
  regions: { about: 'Sales regions.', scoped: null, orderBy: 'id', columns: { id: 'Region number', name: 'Region name' } },
  channels: { about: 'Sales channels.', scoped: null, orderBy: 'id', columns: { id: 'Channel number', name: 'Channel name' } },
  brands: { about: 'Product brands.', scoped: null, orderBy: 'id', columns: { id: 'Brand number', name: 'Brand name' } },
  categories: { about: 'Product categories.', scoped: null, orderBy: 'id', columns: { id: 'Category number', name: 'Category name' } }
};

export const TABLE_NAMES = Object.keys(TABLES);

export type CatalogTable = { name: string; about: string; rows: number; scoped: boolean; columns: { name: string; type: string; about: string }[] };
export type DataCatalog = {
  tables: CatalogTable[];
  tools: { name: string; description: string }[];
  limits: { access: 'read_only'; timeoutMs: number; maxRows: number; concurrent: 1 };
  orderLines: number;
  from: string;
  to: string;
};

let cached: Omit<DataCatalog, 'from' | 'to'> | null = null;

export async function dataCatalog(ctx: ToolContext): Promise<DataCatalog> {
  if (!cached) {
    const counts = await query<{ t: string; n: number }>(ctx, 'data_catalog', {
      sql: TABLE_NAMES.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM sales.${t}`).join(' UNION ALL '),
      priority: 2
    });
    const cols = await query<{ t: string; c: string; ty: string }>(ctx, 'data_catalog', {
      sql: "SELECT table_name AS t, column_name AS c, data_type AS ty FROM information_schema.columns WHERE table_schema = 'sales' AND table_name = ANY($1::text[]) ORDER BY table_name, ordinal_position",
      params: [TABLE_NAMES],
      priority: 2
    });
    const count = new Map(counts.map((r) => [r.t, r.n]));
    const tables = TABLE_NAMES.map((name) => ({
      name, about: TABLES[name].about, rows: count.get(name) ?? 0, scoped: TABLES[name].scoped !== null,
      columns: cols.filter((c) => c.t === name).map((c) => ({ name: c.c, type: c.ty, about: TABLES[name].columns[c.c] ?? '' }))
    }));
    cached = {
      tables,
      tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
      limits: { access: 'read_only', timeoutMs: QUERY_TIMEOUT_MS, maxRows: MAX_DETAIL_ROWS, concurrent: 1 },
      orderLines: count.get('order_lines') ?? 0
    };
  }
  return { ...cached, from: ctx.dataStart, to: ctx.asOf };
}

/**
 * The newest few rows of one business table. Tables that belong to a region are filtered by the account's scope, so
 * the Regional manager sees Europe's rows only. The table name is checked against the list above, never put in SQL
 * from the request.
 */
export async function sampleRows(ctx: ToolContext, table: string): Promise<{ columns: string[]; rows: Record<string, unknown>[] } | null> {
  const info = TABLES[table];
  if (!info) return null;
  const ids = ctx.scope.regionIds;
  const where = !ids || !info.scoped ? ''
    : info.scoped === 'region' ? 'WHERE t.region_id = ANY($1::int[])'
    : table === 'order_lines' ? 'WHERE t.order_id IN (SELECT id FROM sales.orders WHERE region_id = ANY($1::int[]))'
    : 'WHERE t.order_line_id IN (SELECT l.id FROM sales.order_lines l JOIN sales.orders o ON o.id = l.order_id WHERE o.region_id = ANY($1::int[]))';
  const order = info.orderBy.split(', ').map((p) => `t.${p}`).join(', ');
  const rows = await query<Record<string, unknown>>(ctx, 'data_sample', {
    sql: `SELECT t.* FROM sales.${table} t ${where} ORDER BY ${order} LIMIT ${SAMPLE_ROWS}`,
    params: where ? [ids] : [],
    priority: 2
  });
  return { columns: Object.keys(info.columns), rows };
}

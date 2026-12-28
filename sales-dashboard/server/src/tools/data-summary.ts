// A short description of the connected sales data for the Home screen: order count, business tables and the dates
// the data covers. Fixed SQL, read only, cached after the first call (the data never changes while the server runs).
import type { ToolContext } from './common.ts';
import { query } from './common.ts';
import { addDays } from '../db/dates.ts';

export type DataSummary = { orders: number; tables: number; from: string; to: string; access: 'read_only' };

// sales.meta holds the as-of date and fact_ledger is derived from the other tables; neither is business data.
const INTERNAL_TABLES = ['meta', 'fact_ledger'];

let cached: DataSummary | null = null;

export async function dataSummary(ctx: ToolContext): Promise<DataSummary> {
  if (cached) return cached;
  const [orders] = await query<{ n: number }>(ctx, 'data_summary', { sql: 'SELECT count(*)::int AS n FROM sales.orders', priority: 2 });
  const [tables] = await query<{ n: number }>(ctx, 'data_summary', {
    sql: "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'sales' AND table_type = 'BASE TABLE' AND NOT (table_name = ANY($1::text[]))",
    params: [INTERNAL_TABLES],
    priority: 2
  });
  cached = { orders: orders.n, tables: tables.n, from: ctx.dataStart, to: addDays(ctx.asOf, -1), access: 'read_only' };
  return cached;
}

// Writes a dataset into a PGlite data directory: schema, bulk COPY of every table, then the derived ledger.
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { QUALIFYING_STATUSES } from './config.ts';
import type { Dataset } from './generate.ts';

const sqlFile = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

function csv(rows: readonly object[], columns: string[]): Blob {
  const cell = (v: unknown) => (typeof v === 'string' ? `"${v.replaceAll('"', '""')}"` : v === null || v === undefined ? '' : String(v));
  const parts: string[] = [];
  for (const row of rows) parts.push(columns.map((c) => cell((row as Record<string, unknown>)[c])).join(',') + '\n');
  return new Blob(parts);
}

const TABLES: [keyof Dataset, string, string[]][] = [
  ['regions', 'sales.regions', ['id', 'name']],
  ['channels', 'sales.channels', ['id', 'name']],
  ['brands', 'sales.brands', ['id', 'name']],
  ['categories', 'sales.categories', ['id', 'name']],
  ['products', 'sales.products', ['id', 'name', 'brand_id', 'category_id', 'unit_price', 'unit_cost']],
  ['customers', 'sales.customers', ['id', 'name', 'segment', 'region_id', 'created_at']],
  ['orders', 'sales.orders', ['id', 'order_date', 'customer_id', 'region_id', 'channel_id', 'status']],
  ['lines', 'sales.order_lines', ['id', 'order_id', 'product_id', 'qty', 'unit_price', 'discount']],
  ['returns', 'sales.returns', ['id', 'order_line_id', 'return_date', 'qty', 'reason']],
  ['targets', 'sales.targets', ['month', 'region_id', 'brand_id', 'target_net_sales']]
];

export type Fingerprint = Record<string, number | string>;

/** The same numbers computed from the dataset in memory, to compare with what the database holds. */
export function datasetFingerprint(ds: Dataset): Fingerprint {
  const qualifying = new Set<string>(QUALIFYING_STATUSES);
  const qualifyingLines = ds.lines.filter((l) => qualifying.has(ds.orders[l.order_id - 1].status)).length;
  const qualifyingReturns = ds.returns.filter((r) => qualifying.has(ds.orders[ds.lines[r.order_line_id - 1].order_id - 1].status)).length;
  return {
    orders: ds.orders.length,
    lines: ds.lines.length,
    returns: ds.returns.length,
    customers: ds.customers.length,
    products: ds.products.length,
    targets: ds.targets.length,
    units: ds.lines.reduce((s, l) => s + l.qty, 0),
    returned_units: ds.returns.reduce((s, r) => s + r.qty, 0),
    gross_cents: String(ds.lines.reduce((s, l) => s + Math.round(l.qty * l.unit_price * 100), 0)),
    targets_total: String(Math.round(ds.targets.reduce((s, t) => s + t.target_net_sales, 0))),
    ledger_rows: qualifyingLines + qualifyingReturns,
    seed_version: ds.meta.seed_version
  };
}

export const FINGERPRINT_SQL = `
SELECT (SELECT count(*)::int FROM sales.orders) AS orders,
       (SELECT count(*)::int FROM sales.order_lines) AS lines,
       (SELECT count(*)::int FROM sales.returns) AS returns,
       (SELECT count(*)::int FROM sales.customers) AS customers,
       (SELECT count(*)::int FROM sales.products) AS products,
       (SELECT count(*)::int FROM sales.targets) AS targets,
       (SELECT sum(qty)::int FROM sales.order_lines) AS units,
       (SELECT sum(qty)::int FROM sales.returns) AS returned_units,
       (SELECT round(sum(qty * unit_price) * 100)::bigint::text FROM sales.order_lines) AS gross_cents,
       (SELECT round(sum(target_net_sales))::bigint::text FROM sales.targets) AS targets_total,
       (SELECT count(*)::int FROM sales.fact_ledger) AS ledger_rows,
       (SELECT value::int FROM sales.meta WHERE key = 'seed_version') AS seed_version`;

/** Replaces whatever is in `dataDir` with the dataset. Returns step timings in milliseconds and the stored fingerprint. */
export async function writeDatabase(dataDir: string, ds: Dataset) {
  rmSync(dataDir, { recursive: true, force: true });
  // On a fresh checkout the data folder doesn't exist yet, and PGlite creates only the last folder of the path.
  mkdirSync(dirname(dataDir), { recursive: true });
  const timings: Record<string, number> = {};
  let t = performance.now();
  const step = (name: string) => {
    const now = performance.now();
    timings[name] = Math.round(now - t);
    t = now;
  };
  const db = new PGlite(dataDir);
  await db.waitReady;
  step('open');
  await db.exec(sqlFile('schema.sql'));
  step('schema');
  for (const [key, table, columns] of TABLES) {
    const rows = ds[key] as readonly object[];
    await db.query(`COPY ${table} (${columns.join(', ')}) FROM '/dev/blob' WITH (FORMAT csv)`, [], { blob: csv(rows, columns) });
  }
  const meta = Object.entries(ds.meta).map(([key, value]) => ({ key, value: String(value) }));
  await db.query(`COPY sales.meta (key, value) FROM '/dev/blob' WITH (FORMAT csv)`, [], { blob: csv(meta, ['key', 'value']) });
  step('copy');
  await db.exec(sqlFile('derive.sql'));
  step('derive');
  const fingerprint = (await db.query<Fingerprint>(FINGERPRINT_SQL)).rows[0];
  await db.close();
  step('close');
  return { timings, fingerprint };
}

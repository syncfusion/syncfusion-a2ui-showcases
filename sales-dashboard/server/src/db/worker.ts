// Runs PGlite on its own thread. PGlite blocks the thread it runs on and ignores statement_timeout,
// so the queue enforces timeouts by stopping this worker and starting a new one.
import { parentPort, workerData } from 'node:worker_threads';
import { PGlite } from '@electric-sql/pglite';

export type WorkerRequest = { type: 'query'; id: number; sql: string; params: unknown[] } | { type: 'close' };
export type WorkerMessage =
  | { type: 'ready'; openMs: number; meta: Record<string, string> }
  | { type: 'fatal'; message: string }
  | { type: 'result'; id: number; rows: Record<string, unknown>[]; fields: string[]; dbMs: number }
  | { type: 'error'; id: number; message: string; code?: string; dbMs: number }
  | { type: 'closed' };

const port = parentPort!;
const t0 = performance.now();
let db!: PGlite;

try {
  db = new PGlite(workerData.dataDir as string);
  await db.waitReady;
  const meta = (await db.query<{ key: string; value: string }>('SELECT key, value FROM sales.meta')).rows;
  port.postMessage({ type: 'ready', openMs: Math.round(performance.now() - t0), meta: Object.fromEntries(meta.map((m) => [m.key, m.value])) } satisfies WorkerMessage);
} catch (e) {
  port.postMessage({ type: 'fatal', message: (e as Error).message } satisfies WorkerMessage);
}

port.on('message', async (m: WorkerRequest) => {
  if (m.type === 'close') {
    await db.close();
    port.postMessage({ type: 'closed' } satisfies WorkerMessage);
    return;
  }
  const start = performance.now();
  try {
    // A read-only transaction and a role that can only SELECT from the sales schema catch programming errors.
    // They are not a security boundary: PGlite's session user is a superuser, which could switch the role back.
    // The boundary is that only the tools' fixed SQL reaches this worker (see checkSql in queue.ts). query() also
    // accepts exactly one statement.
    const r = await db.transaction(async (tx) => {
      await tx.exec('SET TRANSACTION READ ONLY; SET LOCAL ROLE app_reader;');
      return tx.query<Record<string, unknown>>(m.sql, m.params);
    });
    port.postMessage({ type: 'result', id: m.id, rows: r.rows, fields: r.fields.map((f) => f.name), dbMs: Math.round(performance.now() - start) } satisfies WorkerMessage);
  } catch (e) {
    const err = e as Error & { code?: string };
    port.postMessage({ type: 'error', id: m.id, message: err.message, code: err.code, dbMs: Math.round(performance.now() - start) } satisfies WorkerMessage);
  }
});

// Opens the seeded database for the tools. The as-of date and data start come from the database itself.
import { DEFAULT_DATA_DIR } from './config.ts';
import { DbQueue } from './queue.ts';
import type { QueryLog } from '../log/query-log.ts';
import { ALL_REGIONS, type Scope, type ToolContext } from '../tools/common.ts';

export async function openSalesData(opts: { dataDir?: string; timeoutMs?: number; log?: QueryLog } = {}) {
  const queue = new DbQueue({ dataDir: opts.dataDir ?? DEFAULT_DATA_DIR, timeoutMs: opts.timeoutMs ?? 8000, log: opts.log });
  await queue.start();
  const asOf = queue.meta.as_of;
  const dataStart = queue.meta.data_start;
  if (!asOf || !dataStart) throw new Error(`The database at ${queue.opts.dataDir} has no as-of date. Run npm run seed.`);
  return {
    queue,
    asOf,
    dataStart,
    context: (scope: Scope = ALL_REGIONS): ToolContext => ({ queue, asOf, dataStart, scope }),
    close: () => queue.close()
  };
}

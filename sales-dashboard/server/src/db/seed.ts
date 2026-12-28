// npm run seed            Seeds data/pgdata if it's missing or from an older seed version.
// npm run seed -- --force Rebuilds it regardless.
// npm run seed -- --dir <path>
import { existsSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { DEFAULT_DATA_DIR, SEED_VERSION } from './config.ts';
import { generateDataset } from './generate.ts';
import { datasetFingerprint, writeDatabase } from './write.ts';

const args = process.argv.slice(2);
const dirArg = args.indexOf('--dir');
const dataDir = dirArg >= 0 ? resolve(args[dirArg + 1]) : DEFAULT_DATA_DIR;
const force = args.includes('--force');

async function seededVersion(dir: string): Promise<number | null> {
  if (!existsSync(join(dir, 'PG_VERSION'))) return null;
  const db = new PGlite(dir);
  try {
    const r = await db.query<{ v: string }>(`SELECT value AS v FROM sales.meta WHERE key = 'seed_version'`);
    return r.rows[0] ? Number(r.rows[0].v) : null;
  } catch {
    return null;
  } finally {
    await db.close();
  }
}

export async function seed(dir: string, opts: { force?: boolean; quiet?: boolean } = {}) {
  const log = opts.quiet ? () => {} : console.log;
  const current = await seededVersion(dir);
  if (!opts.force && current === SEED_VERSION) {
    log(`Already seeded (version ${SEED_VERSION}) at ${dir}. Use --force to rebuild.`);
    return { skipped: true as const };
  }
  const t0 = performance.now();
  const ds = generateDataset();
  const generateMs = Math.round(performance.now() - t0);
  log(`Generated ${ds.orders.length.toLocaleString()} orders, ${ds.lines.length.toLocaleString()} lines, ${ds.returns.length.toLocaleString()} returns in ${generateMs} ms`);
  // Build next to the real directory and swap it in only once it's complete and checked, so a failed or
  // interrupted seed never leaves a directory that looks seeded.
  const building = `${dir}.building`;
  const { timings, fingerprint } = await writeDatabase(building, ds);
  const expected = datasetFingerprint(ds);
  const mismatched = Object.keys(expected).filter((k) => String(expected[k]) !== String(fingerprint[k]));
  if (mismatched.length) {
    rmSync(building, { recursive: true, force: true });
    throw new Error(`Stored data doesn't match the generated data: ${mismatched.join(', ')}`);
  }
  rmSync(dir, { recursive: true, force: true });
  renameSync(building, dir);
  log(`Wrote ${dir} · ${Object.entries(timings).map(([k, v]) => `${k} ${v} ms`).join(' · ')} · total ${Math.round(performance.now() - t0)} ms`);
  log(`Fingerprint matches the generated data: ${JSON.stringify(fingerprint)}`);
  return { skipped: false as const, timings: { generate: generateMs, ...timings }, fingerprint };
}

if (import.meta.main) {
  seed(dataDir, { force }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

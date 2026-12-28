// Application data: accounts, sessions and saved dashboards. It lives in its own database folder, apart
// from the sales data, because the sales data is opened read-only and this data is written to. The database is small
// and its queries take microseconds, so it runs on the main thread.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

export const DEFAULT_APP_DATA_DIR = fileURLToPath(new URL('../../../data/app', import.meta.url));

const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS app;
CREATE TABLE IF NOT EXISTS app.users (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  role          text NOT NULL CHECK (role IN ('sales_leader', 'regional_manager', 'developer')),
  regions       text[],
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Only a SHA-256 of each session token is stored, so a copy of the database can't be used to sign in.
CREATE TABLE IF NOT EXISTS app.sessions (
  token_hash  text PRIMARY KEY,
  user_id     int NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON app.sessions (user_id);
-- A saved dashboard keeps its layout and queries, never its numbers: opening it runs the queries again, in the
-- account's own scope.
CREATE TABLE IF NOT EXISTS app.saved_dashboards (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     int NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  question    text NOT NULL DEFAULT '',
  versions    int NOT NULL DEFAULT 1,
  document    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_dashboards_user_idx ON app.saved_dashboards (user_id, updated_at DESC);
-- Shared dashboards are listed for every other account; each viewer's own scope still applies to the data.
ALTER TABLE app.saved_dashboards ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false;
-- Or shared with chosen accounts only, by role.
ALTER TABLE app.saved_dashboards ADD COLUMN IF NOT EXISTS shared_roles text[] NOT NULL DEFAULT '{}';
`;

export type AppDatabase = {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
};

export async function openAppDatabase(dataDir: string = DEFAULT_APP_DATA_DIR): Promise<AppDatabase> {
  // Created on first start, along with the data folder on a fresh checkout. An in-memory database (memory://) has
  // no folder.
  if (!dataDir.includes('://')) mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(dataDir);
  await db.waitReady;
  await db.exec(SCHEMA);
  return {
    query: async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows,
    close: () => db.close()
  };
}

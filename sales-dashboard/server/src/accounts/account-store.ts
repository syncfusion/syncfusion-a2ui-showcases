// Accounts and sessions. A session token is 32 random bytes, sent to the browser once in an httpOnly cookie; the
// database keeps only its SHA-256. Sessions last 8 hours from sign-in and end at sign-out.
import type { GridFeatures } from '@sales/a2ui/types';
import { createHash, randomBytes } from 'node:crypto';
import type { Scope } from '../tools/common.ts';
import type { AppDatabase } from './app-database.ts';
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from './passwords.ts';
import { ROLES, isRoleId, scopeFor, type RoleId } from './roles.ts';

export const SESSION_HOURS = 8;

/** What the server knows about a signed-in account. Sent to the browser without the scope's region ids. */
export type Account = {
  id: number;
  email: string;
  role: RoleId;
  label: string;
  initials: string;
  scope: Scope;
  grid: GridFeatures;
};

type UserRow = { id: number; email: string; role: string; regions: string[] | null; password_hash: string };

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

function toAccount(row: UserRow): Account {
  if (!isRoleId(row.role)) throw new Error(`Unknown role "${row.role}" for account ${row.id}`);
  const role = ROLES[row.role];
  return { id: row.id, email: row.email, role: row.role, label: role.label, initials: role.initials, scope: scopeFor(row.regions), grid: role.grid };
}

export class AccountStore {
  /** Verifying an unknown email against this hash takes as long as a real check, so timing doesn't reveal which emails exist. */
  private decoy: Promise<string> = hashPassword(randomBytes(18).toString('base64url'));

  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  /** Creates the account, or replaces its role, regions and password. */
  async upsert(input: { email: string; role: RoleId; regions: string[] | null; password: string }): Promise<'created' | 'updated'> {
    if (input.password.length < MIN_PASSWORD_LENGTH) throw new Error(`Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`);
    const hash = await hashPassword(input.password);
    const [row] = await this.db.query<{ created: boolean }>(
      `INSERT INTO app.users (email, role, regions, password_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, regions = EXCLUDED.regions, password_hash = EXCLUDED.password_hash, updated_at = now()
       RETURNING (xmax = 0) AS created`,
      [input.email.toLowerCase(), input.role, input.regions, hash]
    );
    // A changed password signs the account out everywhere.
    if (!row.created) await this.db.query(`DELETE FROM app.sessions WHERE user_id = (SELECT id FROM app.users WHERE email = $1)`, [input.email.toLowerCase()]);
    return row.created ? 'created' : 'updated';
  }

  async count(): Promise<number> {
    const [row] = await this.db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM app.users');
    return row.n;
  }

  /** The account for these credentials, or null. Takes the same time whether or not the email exists. */
  async verify(email: string, password: string): Promise<Account | null> {
    const [row] = await this.db.query<UserRow>('SELECT id, email, role, regions, password_hash FROM app.users WHERE email = $1', [email.trim().toLowerCase()]);
    const ok = await verifyPassword(password, row?.password_hash ?? (await this.decoy));
    return row && ok ? toAccount(row) : null;
  }

  /**
   * The demo account for a role, for one-click sign-in. The account is created on first use with a random password
   * nobody knows, so it can only be reached this way (or after `npm run accounts` sets a real password).
   */
  async accountForRole(role: RoleId): Promise<Account> {
    const def = ROLES[role];
    const email = def.email.toLowerCase();
    let [row] = await this.db.query<UserRow>('SELECT id, email, role, regions, password_hash FROM app.users WHERE email = $1', [email]);
    if (!row) {
      const hash = await hashPassword(randomBytes(32).toString('hex'));
      await this.db.query(`INSERT INTO app.users (email, role, regions, password_hash) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING`, [email, role, def.regions, hash]);
      [row] = await this.db.query<UserRow>('SELECT id, email, role, regions, password_hash FROM app.users WHERE email = $1', [email]);
    }
    return toAccount(row);
  }

  async createSession(accountId: number, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
    await this.db.query('INSERT INTO app.sessions (token_hash, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)', [tokenHash(token), accountId, now, expiresAt]);
    return { token, expiresAt };
  }

  /** The signed-in account for a session token, or null when the token is unknown or expired. */
  async accountForSession(token: string | undefined, now = new Date()): Promise<Account | null> {
    if (!token || token.length > 100) return null;
    const [row] = await this.db.query<UserRow & { expires_at: Date }>(
      `SELECT u.id, u.email, u.role, u.regions, u.password_hash, s.expires_at
       FROM app.sessions s JOIN app.users u ON u.id = s.user_id WHERE s.token_hash = $1`,
      [tokenHash(token)]
    );
    if (!row) return null;
    if (new Date(row.expires_at) <= now) {
      await this.endSession(token);
      return null;
    }
    return toAccount(row);
  }

  async endSession(token: string | undefined): Promise<void> {
    if (token) await this.db.query('DELETE FROM app.sessions WHERE token_hash = $1', [tokenHash(token)]);
  }

  /** Removes expired sessions. */
  async purgeExpired(now = new Date()): Promise<number> {
    const rows = await this.db.query<{ token_hash: string }>('DELETE FROM app.sessions WHERE expires_at <= $1 RETURNING token_hash', [now]);
    return rows.length;
  }
}

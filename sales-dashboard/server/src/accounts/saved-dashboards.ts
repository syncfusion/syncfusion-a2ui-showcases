// Saved dashboards: an account's own dashboards, kept between sessions, and the ones other accounts share. Only the
// layout and the queries are stored; the numbers are fetched again each time one is opened, in the scope of the
// account opening it, so a shared dashboard never shows a viewer data outside their own scope.
import type { DashboardDocument } from '@sales/a2ui/types';
import type { AppDatabase } from './app-database.ts';
import { isRoleId, ROLES, type RoleId } from './roles.ts';

/** Who a dashboard is shared with: every other account, chosen accounts, or nobody. */
export type ShareTarget = { everyone: boolean; roles: RoleId[] };

const MAX_SAVED_PER_ACCOUNT = 50;

export type SavedDashboard = {
  id: string;
  title: string;
  question: string;
  versions: number;
  document: DashboardDocument;
  /** Shared with every other account. */
  shared: boolean;
  /** Shared with these accounts only, by role (empty when shared with everyone or not at all). */
  sharedRoles: RoleId[];
  createdAt: string;
  updatedAt: string;
  /** Set on dashboards another account shared: who shared it, by role. */
  owner?: string;
};

type Row = { id: string; title: string; question: string; versions: number; document: DashboardDocument; shared: boolean; shared_roles: string[] | null; created_at: Date; updated_at: Date; owner_role?: RoleId };

const toSaved = (r: Row): SavedDashboard => ({
  id: r.id, title: r.title, question: r.question, versions: r.versions, document: r.document, shared: r.shared,
  sharedRoles: r.shared ? [] : (r.shared_roles ?? []).filter(isRoleId),
  createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(),
  ...(r.owner_role ? { owner: ROLES[r.owner_role].label } : {})
});

export class SavedDashboardStore {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  async list(userId: number): Promise<SavedDashboard[]> {
    const rows = await this.db.query<Row>('SELECT * FROM app.saved_dashboards WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2', [userId, MAX_SAVED_PER_ACCOUNT]);
    return rows.map(toSaved);
  }

  /**
   * Saves a dashboard. A saved copy named by `id`, or the same dashboard (same surface) saved again, is replaced, so
   * saving after a follow-up, or after opening a saved dashboard again, updates it instead of adding a second one.
   * Returns null when the account already has the most it may keep.
   */
  async save(userId: number, input: { id?: string; question: string; versions: number; document: DashboardDocument }): Promise<SavedDashboard | null> {
    const byId = input.id
      ? await this.db.query<{ id: string }>('SELECT id FROM app.saved_dashboards WHERE id = $1 AND user_id = $2', [input.id, userId])
      : [];
    const existing = byId.length ? byId : await this.db.query<{ id: string }>(
      "SELECT id FROM app.saved_dashboards WHERE user_id = $1 AND document->>'surfaceId' = $2", [userId, input.document.surfaceId]);
    if (existing.length) {
      const rows = await this.db.query<Row>(
        'UPDATE app.saved_dashboards SET title = $3, question = $4, versions = $5, document = $6, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING *',
        [existing[0].id, userId, input.document.title, input.question, input.versions, JSON.stringify(input.document)]);
      return toSaved(rows[0]);
    }
    const [{ n }] = await this.db.query<{ n: number }>('SELECT count(*)::int AS n FROM app.saved_dashboards WHERE user_id = $1', [userId]);
    if (n >= MAX_SAVED_PER_ACCOUNT) return null;
    const rows = await this.db.query<Row>(
      'INSERT INTO app.saved_dashboards (user_id, title, question, versions, document) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [userId, input.document.title, input.question, input.versions, JSON.stringify(input.document)]);
    return toSaved(rows[0]);
  }

  /** Dashboards other accounts shared with everyone or with this account's role, newest first, with the sharer's role. */
  async listShared(userId: number, role: RoleId): Promise<SavedDashboard[]> {
    const rows = await this.db.query<Row>(
      'SELECT d.*, u.role AS owner_role FROM app.saved_dashboards d JOIN app.users u ON u.id = d.user_id WHERE (d.shared OR $2 = ANY(d.shared_roles)) AND d.user_id <> $1 ORDER BY d.updated_at DESC LIMIT $3',
      [userId, role, MAX_SAVED_PER_ACCOUNT]);
    return rows.map(toSaved);
  }

  /**
   * Sets who one of the account's own dashboards is shared with. Sharing with everyone clears the chosen accounts;
   * the owner's own role is never kept in the list.
   */
  async setShared(userId: number, ownerRole: RoleId, id: string, target: ShareTarget): Promise<SavedDashboard | null> {
    const roles = target.everyone ? [] : [...new Set(target.roles)].filter((r) => r !== ownerRole);
    const rows = await this.db.query<Row>('UPDATE app.saved_dashboards SET shared = $3, shared_roles = $4 WHERE id = $1 AND user_id = $2 RETURNING *',
      [id, userId, target.everyone, roles]);
    return rows.length ? toSaved(rows[0]) : null;
  }

  /** Deletes one of the account's own dashboards. Returns whether there was one. */
  async remove(userId: number, id: string): Promise<boolean> {
    const rows = await this.db.query<{ id: string }>('DELETE FROM app.saved_dashboards WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
    return rows.length > 0;
  }
}

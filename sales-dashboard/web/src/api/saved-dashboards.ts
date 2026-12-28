// The signed-in account's saved dashboards. The server keeps the layout and queries only; opening one fetches fresh data.
import type { DashboardDocument } from '@sales/a2ui/types';

export type SavedDashboard = {
  id: string;
  title: string;
  question: string;
  versions: number;
  document: DashboardDocument;
  /** Shared with every other account. */
  shared: boolean;
  /** Shared with these accounts only, by role id. */
  sharedRoles: string[];
  createdAt: string;
  updatedAt: string;
  /** On a dashboard another account shared: who shared it, by role. */
  owner?: string;
};

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Another account a dashboard can be shared with. */
export type ShareAccount = { id: string; label: string; initials: string; scope: string };

/** Who a dashboard is shared with: every other account, or the chosen ones (none means not shared). */
export type ShareTarget = { everyone: boolean; roles: string[] };

export async function listSavedDashboards(): Promise<{ mine: SavedDashboard[]; shared: SavedDashboard[]; accounts: ShareAccount[] } | null> {
  try {
    const res = await fetch('/api/saved', { cache: 'no-store' });
    if (!res.ok) return null;
    const body = (await res.json()) as { dashboards: SavedDashboard[]; shared?: SavedDashboard[]; accounts?: ShareAccount[] };
    const withRoles = (d: SavedDashboard) => ({ ...d, sharedRoles: d.sharedRoles ?? [] });
    return { mine: body.dashboards.map(withRoles), shared: (body.shared ?? []).map(withRoles), accounts: body.accounts ?? [] };
  } catch {
    return null;
  }
}

/** Sets who one of your dashboards is shared with. */
export async function shareSavedDashboard(id: string, target: ShareTarget): Promise<SavedDashboard | null> {
  try {
    const res = await post('/api/saved/share', { id, everyone: target.everyone, roles: target.roles });
    return res.ok ? ((await res.json()) as { dashboard: SavedDashboard }).dashboard : null;
  } catch {
    return null;
  }
}

/**
 * Saves the dashboard, or updates its earlier saved copy (`id`, when the dashboard came from one). Returns the saved
 * entry, or an error message.
 */
export async function saveDashboard(document: DashboardDocument, question: string, versions: number, id?: string): Promise<SavedDashboard | string> {
  try {
    const res = await post('/api/saved', id ? { id, document, question, versions } : { document, question, versions });
    const body = (await res.json()) as { dashboard?: SavedDashboard; error?: string };
    return res.ok && body.dashboard ? body.dashboard : body.error ?? 'The dashboard could not be saved.';
  } catch {
    return 'The server could not be reached.';
  }
}

export async function deleteSavedDashboard(id: string): Promise<boolean> {
  try {
    return (await post('/api/saved/delete', { id })).ok;
  } catch {
    return false;
  }
}

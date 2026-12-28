// The workspace's session kept in the browser, per account: the versions of the current dashboard, their notes, the
// Recent list and the question that started it. Only layouts and queries are kept, never numbers; a dashboard
// resumed after a reload runs its queries again in the signed-in account's scope.
import type { DashboardDocument } from '../api/dashboard-stream';
import type { RecentDashboard } from '../shell/AppSidebar';
import type { VersionNote } from './HistoryView';

export type StoredSession = {
  versions: { list: DashboardDocument[]; index: number };
  notes: VersionNote[];
  recent: RecentDashboard[];
  asked: string | null;
};

const VERSION = 1;
const keyFor = (email: string) => `sales-a2ui.workspace.v${VERSION}.${email}`;

export function loadSession(email: string): StoredSession | null {
  try {
    const raw = localStorage.getItem(keyFor(email));
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredSession;
    if (!Array.isArray(s.versions?.list) || !Array.isArray(s.notes) || !Array.isArray(s.recent)) return null;
    if (s.versions.index < 0 || s.versions.index >= s.versions.list.length) s.versions.index = s.versions.list.length - 1;
    return s;
  } catch {
    return null;
  }
}

export function saveSession(email: string, session: StoredSession): void {
  try {
    localStorage.setItem(keyFor(email), JSON.stringify(session));
  } catch {
    // Storage full or unavailable (private browsing): the session simply isn't kept.
  }
}

/** The same versions moved onto the surface a resumed dashboard opened on, so undo and restore keep working. */
export function onSurface(list: DashboardDocument[], surfaceId: string): DashboardDocument[] {
  return list.map((d) => ({ ...d, surfaceId }));
}

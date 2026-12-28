// Navy sidebar from the design: the sections, the dashboards built in this session, and the adoption card. The
// Syncfusion header above it carries the logo and the app's name.
import { Icon } from './Icon';
import type { DashboardDocument } from '@sales/a2ui/types';

export type View = 'home' | 'dashboard' | 'build' | 'saved' | 'history' | 'adopt' | 'data' | 'classic';
export type RecentDashboard = { surfaceId: string; title: string; question: string; parts: number; at: number; document: DashboardDocument };

const NAV: { view: View; label: string; icon: 'home' | 'bookmark' | 'history' | 'shield' | 'grid' }[] = [
  { view: 'home', label: 'Home', icon: 'home' },
  { view: 'saved', label: 'Saved dashboards', icon: 'bookmark' },
  { view: 'history', label: 'Dashboard history', icon: 'history' },
  { view: 'build', label: 'Build log', icon: 'shield' },
  { view: 'classic', label: 'Classic page', icon: 'grid' }
];

const DOT_COLOURS = ['#5b8cff', '#34d3b4', '#fbbf24', '#a78bfa', '#f472b6', '#38bdf8'];

const age = (at: number, now: number) => {
  const m = Math.floor((now - at) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`;
};

type Props = {
  view: View;
  onView: (v: View) => void;
  recent: RecentDashboard[];
  currentSurfaceId: string | null;
  busy: boolean;
  savedCount: number | null;
  onOpenRecent: (r: RecentDashboard) => void;
};

/** The sidebar lists the latest few; the rest stay in Saved dashboards and Dashboard history. */
const RECENT_LIMIT = 3;

export function AppSidebar({ view, onView, recent, currentSurfaceId, busy, savedCount, onOpenRecent }: Props) {
  const now = Date.now();
  return (
    <aside className="side" aria-label="Main navigation">
      <nav className="snav" aria-label="Sections">
        {NAV.map((n) => (
          <button key={n.view} type="button" className={view === n.view ? 'on' : undefined} aria-current={view === n.view ? 'page' : undefined} onClick={() => onView(n.view)}>
            <Icon name={n.icon} />{n.label}
            {n.view === 'saved' && savedCount ? <span className="cnt">{savedCount}</span> : null}
          </button>
        ))}
      </nav>
      {recent.length ? (
        <>
          <p className="sh">Recent</p>
          <ul className="recent">
            {recent.slice(0, RECENT_LIMIT).map((r, i) => (
              <li key={r.surfaceId}>
                <button type="button" className={r.surfaceId === currentSurfaceId && view === 'dashboard' ? 'on' : undefined} onClick={() => onOpenRecent(r)} disabled={busy && r.surfaceId !== currentSurfaceId} title={r.question}>
                  <i style={{ background: DOT_COLOURS[i % DOT_COLOURS.length] }} aria-hidden="true" />
                  <span>{r.title}</span>
                  <small>{age(r.at, now)}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="promo">
        <Icon name="sparkle" className="promo-icon" />
        <b>Add A2UI to your app</b>
        <span>Let the Syncfusion app you already ship build screens on request: the AI picks components and layout, your server checks them and fills in the data.</span>
        <button type="button" className="promo-link" onClick={() => onView('adopt')}>Learn more →</button>
      </div>
    </aside>
  );
}

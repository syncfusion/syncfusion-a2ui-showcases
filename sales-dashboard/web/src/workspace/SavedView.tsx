// Saved dashboards: the signed-in account's own dashboards, kept between sessions. Opening one runs its queries again
// for fresh numbers; the AI is not called.
import { useEffect, useMemo, useState } from 'react';
import { deleteSavedDashboard, listSavedDashboards, shareSavedDashboard, type SavedDashboard, type ShareAccount, type ShareTarget } from '../api/saved-dashboards';
import { ShareDialog, sharedWithLabel } from './ShareDialog';
import { Icon } from '../shell/Icon';
import { partCount } from './dashboard-outline';
import { DashboardThumbnail } from './DashboardThumbnail';

const when = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d < 7 ? `${d} d ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

type Sort = 'updated' | 'name';

type Props = {
  /** Bumped when a dashboard is saved elsewhere, so the list reloads. */
  revision: number;
  busy: boolean;
  onOpen: (saved: SavedDashboard) => void;
  onNew: () => void;
  onCount: (n: number) => void;
};

export function SavedView({ revision, busy, onOpen, onNew, onCount }: Props) {
  const [items, setItems] = useState<SavedDashboard[] | null>(null);
  const [sharedWithMe, setSharedWithMe] = useState<SavedDashboard[]>([]);
  const [tab, setTab] = useState<'mine' | 'shared'>('mine');
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('updated');
  const [attempt, setAttempt] = useState(0);
  const [accounts, setAccounts] = useState<ShareAccount[]>([]);
  const [sharing, setSharing] = useState<SavedDashboard | null>(null);

  useEffect(() => {
    let live = true;
    void listSavedDashboards().then((list) => {
      if (!live) return;
      setFailed(list === null);
      setItems(list?.mine ?? []);
      setSharedWithMe(list?.shared ?? []);
      setAccounts(list?.accounts ?? []);
      if (list) onCount(list.mine.length);
    });
    return () => { live = false; };
  }, [revision, attempt, onCount]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (tab === 'mine' ? items ?? [] : sharedWithMe).filter((d) => !q || d.title.toLowerCase().includes(q) || d.question.toLowerCase().includes(q));
    return sort === 'name' ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list;
  }, [items, sharedWithMe, tab, search, sort]);

  const saveShare = async (d: SavedDashboard, target: ShareTarget) => {
    const updated = await shareSavedDashboard(d.id, target);
    if (!updated) return false;
    setItems((list) => (list ?? []).map((x) => (x.id === d.id ? { ...x, shared: updated.shared, sharedRoles: updated.sharedRoles ?? [] } : x)));
    return true;
  };

  const remove = async (d: SavedDashboard) => {
    if (!(await deleteSavedDashboard(d.id))) return;
    setItems((list) => {
      const next = (list ?? []).filter((x) => x.id !== d.id);
      onCount(next.length);
      return next;
    });
  };

  return (
    <div className="saved">
      <div className="saved-bar">
        <div className="st" role="group" aria-label="Whose dashboards">
          <button type="button" className={tab === 'mine' ? 'on' : undefined} aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>My dashboards<span className="n">{items?.length ?? 0}</span></button>
          <button type="button" className={tab === 'shared' ? 'on' : undefined} aria-pressed={tab === 'shared'} onClick={() => setTab('shared')}>Shared with me<span className="n">{sharedWithMe.length}</span></button>
        </div>
        <span className="grow" />
        <label className="sel search">
          <Icon name="search" />
          <span className="vh">Search dashboards</span>
          <input placeholder="Search by name or question" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setSearch(''); }} />
          {search ? <button type="button" className="sv-clear" onClick={() => setSearch('')} aria-label="Clear search"><Icon name="close" /></button> : null}
        </label>
        <label className="sel">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort dashboards">
            <option value="updated">Recently updated</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      {items === null && !failed ? (
        <div className="g4 sv-grid" aria-busy="true" aria-label="Loading your dashboards">
          {[0, 1, 2, 3].map((i) => <div key={i} className="sv-skel"><span className="sv-skel-th" /><span className="sv-skel-line" /><span className="sv-skel-line short" /></div>)}
        </div>
      ) : null}

      {failed ? (
        <div className="card sv-empty sv-failed" role="alert">
          <span className="sv-empty-icon bad"><Icon name="alert" /></span>
          <b>Saved dashboards could not be loaded</b>
          <span className="cs">Check that the server is running, then try again.</span>
          <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" />Try again</button>
        </div>
      ) : null}

      {tab === 'shared' && items && !sharedWithMe.length && !failed ? (
        <div className="card sv-empty">
          <span className="sv-empty-icon"><Icon name="share" /></span>
          <b>Nothing shared with you yet</b>
          <span className="cs">When another account shares a dashboard it appears here. It opens with data in your own scope, never theirs.</span>
          <button type="button" className="btn" onClick={() => setTab('mine')}>Go to my dashboards</button>
        </div>
      ) : null}

      {tab === 'mine' && items && !items.length && !failed ? (
        <div className="card sv-empty">
          <span className="sv-empty-icon"><Icon name="bookmark" /></span>
          <b>No saved dashboards yet</b>
          <span className="cs">Build a dashboard, then choose <b>Save</b> in its header. Saved dashboards keep their layout and queries, never their numbers, so they always open with fresh data.</span>
          <button type="button" className="btn pri" onClick={onNew}><Icon name="plus" />New dashboard</button>
        </div>
      ) : null}

      {shown.length ? (
        <div className="g4 sv-grid">
          {shown.map((d) => (
            <article key={d.id} className="dc sv-card">
              <button type="button" className="dc-open" onClick={() => onOpen(d)} disabled={busy} aria-label={`Open ${d.title}`}>
                <div className="sv-thumb">
                  <DashboardThumbnail document={d.document} variant="card" />
                  <span className="sv-open-hint" aria-hidden="true">Open with fresh data<Icon name="arrow" /></span>
                </div>
                <div className="dc-body sv-body">
                  <b className="sv-title" title={d.title}>{d.title}</b>
                  <span className="cs sv-question">{d.question ? `“${d.question}”` : d.document.summary}</span>
                  <div className="sv-meta">
                    <span className="sv-fact" title="Charts, grids and tiles"><Icon name="grid" />{partCount(d.document)}</span>
                    <span className="sv-fact" title="Read-only queries"><Icon name="database" />{d.document.queries.length}</span>
                    <span className="sv-fact" title="Versions"><Icon name="layers" />v{d.versions}</span>
                    <span className="grow" />
                    <span className="sv-fact" title={new Date(d.updatedAt).toLocaleString()}><Icon name="clock" />{when(d.updatedAt)}</span>
                  </div>
                  {d.owner ? (
                    <div className="sv-tags"><span className="pill n"><Icon name="user" />From {d.owner}</span></div>
                  ) : sharedWithLabel(d, accounts) ? (
                    <div className="sv-tags">
                      <span className="pill ok"><Icon name={d.shared ? 'share' : 'user'} />{sharedWithLabel(d, accounts)}</span>
                      {!d.shared ? (
                        <span className="sv-avs" aria-hidden="true">
                          {d.sharedRoles.map((r) => <span key={r} className={`av sv-av avatar-${r}`}>{accounts.find((a) => a.id === r)?.initials ?? '?'}</span>)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </button>
              {tab === 'mine' ? (
                <div className="dc-actions sv-actions">
                  <button type="button" className="dc-share" onClick={() => setSharing(d)} aria-pressed={d.shared || d.sharedRoles.length > 0} aria-haspopup="dialog" title="Choose who can open this dashboard"><Icon name="share" />{d.shared || d.sharedRoles.length ? 'Shared' : 'Share'}</button>
                  <button type="button" className="dc-del" onClick={() => void remove(d)} aria-label={`Delete ${d.title}`} title="Delete"><Icon name="trash" /></button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : search && !failed && (tab === 'mine' ? items?.length : sharedWithMe.length) ? (
        <div className="card sv-empty compact">
          <span className="sv-empty-icon"><Icon name="search" /></span>
          <b>No dashboard matches “{search}”</b>
          <span className="cs">Try another word from its name or the question it answers.</span>
          <button type="button" className="btn" onClick={() => setSearch('')}>Clear search</button>
        </div>
      ) : null}

      {sharing ? <ShareDialog dashboard={sharing} accounts={accounts} onClose={() => setSharing(null)} onSave={(t) => saveShare(sharing, t)} /> : null}

      <div className="card saved-note sv-note">
        <Icon name="shield" className="sv-note-icon" />
        <span className="sv-note-text">
          <b>What a saved dashboard keeps</b>
          <span className="cs">Its layout, its queries and how many versions it went through. Numbers are fetched again each time it opens, in the scope of the account opening it, so a saved dashboard never shows stale or out-of-scope data. Thumbnails are drawn from the layout alone.</span>
        </span>
      </div>
    </div>
  );
}

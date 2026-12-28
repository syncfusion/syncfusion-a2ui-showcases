// Share dialog: choose who else can open a saved dashboard. Only the layout and queries are shared; each account that
// opens it gets its own data scope, so sharing never shows anyone data outside what their role may see.
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { SavedDashboard, ShareAccount, ShareTarget } from '../api/saved-dashboards';
import { Icon, type IconName } from '../shell/Icon';

type Mode = 'private' | 'chosen' | 'everyone';

type Props = {
  dashboard: SavedDashboard;
  accounts: ShareAccount[];
  onClose: () => void;
  /** Saves the choice; resolves false when the server refused it. */
  onSave: (target: ShareTarget) => Promise<boolean>;
};

/** A short phrase for who a dashboard is shared with, or null when it isn't. */
export function sharedWithLabel(d: Pick<SavedDashboard, 'shared' | 'sharedRoles'>, accounts: ShareAccount[]): string | null {
  if (d.shared) return 'Shared with every account';
  if (!d.sharedRoles.length) return null;
  if (d.sharedRoles.length === 1) return `Shared with ${accounts.find((a) => a.id === d.sharedRoles[0])?.label ?? '1 account'}`;
  return `Shared with ${d.sharedRoles.length} accounts`;
}

const MODES: { id: Mode; icon: IconName; title: string; hint: string }[] = [
  { id: 'private', icon: 'lock', title: 'Only me', hint: 'Kept in your Saved dashboards only.' },
  { id: 'chosen', icon: 'user', title: 'Chosen accounts', hint: 'Pick who can open it.' },
  { id: 'everyone', icon: 'share', title: 'Every account', hint: 'Anyone who signs in can open it.' }
];

export function ShareDialog({ dashboard, accounts, onClose, onSave }: Props) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>(dashboard.shared ? 'everyone' : dashboard.sharedRoles.length ? 'chosen' : 'private');
  const [roles, setRoles] = useState<string[]>(dashboard.sharedRoles.length ? dashboard.sharedRoles : accounts.slice(0, 1).map((a) => a.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => { if (previous && document.contains(previous)) previous.focus(); };
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !ref.current) return;
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const toggleRole = (id: string) => setRoles((list) => (list.includes(id) ? list.filter((r) => r !== id) : [...list, id]));
  const chosenEmpty = mode === 'chosen' && !roles.length;

  const save = async () => {
    setSaving(true);
    setError(null);
    const target: ShareTarget = mode === 'everyone' ? { everyone: true, roles: [] } : { everyone: false, roles: mode === 'chosen' ? roles : [] };
    const ok = await onSave(target);
    setSaving(false);
    if (ok) onClose(); else setError('Sharing could not be changed. Try again.');
  };

  const summary = mode === 'everyone' ? `Every account (${accounts.length}) can open it`
    : mode === 'chosen' ? (roles.length ? `${roles.length} of ${accounts.length} accounts can open it` : 'Choose at least one account')
    : 'Only you can open it';

  return (
    <div className="bdd-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="shd" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <header className="shd-head">
          <span className="shd-icon"><Icon name="share" /></span>
          <div className="shd-titles">
            <h2 id={titleId}>Share dashboard</h2>
            <span className="cs" title={dashboard.title}>{dashboard.title}</span>
          </div>
          <button type="button" className="shd-x" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>

        <div className="shd-body">
          <div className="shd-modes" role="radiogroup" aria-label="Who can open this dashboard">
            {MODES.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={`shd-mode${mode === m.id ? ' on' : ''}`} onClick={() => setMode(m.id)}>
                <span className="shd-mode-icon"><Icon name={m.icon} /></span>
                <b>{m.title}</b>
                <span className="cs">{m.hint}</span>
                <span className="shd-dot" aria-hidden="true" />
              </button>
            ))}
          </div>

          <div className={`shd-people${mode === 'private' ? ' is-off' : ''}`} aria-disabled={mode === 'private'}>
            <div className="shd-people-head">
              <b>{mode === 'everyone' ? 'Everyone who can open it' : 'Accounts'}</b>
              {mode === 'chosen' && accounts.length > 1 ? (
                <button type="button" className="shd-link" onClick={() => setRoles(roles.length === accounts.length ? [] : accounts.map((a) => a.id))}>
                  {roles.length === accounts.length ? 'Clear all' : 'Select all'}
                </button>
              ) : null}
            </div>
            <ul>
              {accounts.map((a) => {
                const on = mode === 'everyone' || (mode === 'chosen' && roles.includes(a.id));
                return (
                  <li key={a.id}>
                    <label className={`shd-person${on ? ' on' : ''}`}>
                      <span className={`av shd-av avatar-${a.id}`} aria-hidden="true">{a.initials}</span>
                      <span className="shd-person-text"><b>{a.label}</b><span className="cs">Sees {a.scope === 'All regions' ? 'all regions' : a.scope}</span></span>
                      <input type="checkbox" checked={on} disabled={mode !== 'chosen'} onChange={() => toggleRole(a.id)} aria-label={`Share with ${a.label}`} />
                      <span className="shd-check" aria-hidden="true"><Icon name="check" /></span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="shd-note"><Icon name="shield" />Only the layout and queries are shared. Each account opens it with its own data scope, and only you can change or delete it.</p>
          {error ? <p className="shd-error" role="alert"><Icon name="alert" />{error}</p> : null}
        </div>

        <footer className="shd-foot">
          <span className={`shd-sum${chosenEmpty ? ' warn' : ''}`}>{summary}</span>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn pri" onClick={() => void save()} disabled={saving || chosenEmpty}>{saving ? 'Saving…' : 'Save'}</button>
        </footer>
      </div>
    </div>
  );
}

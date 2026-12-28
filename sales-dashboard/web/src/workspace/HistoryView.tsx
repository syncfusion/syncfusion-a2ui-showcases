// Dashboard history: every version of the dashboard on screen, newest first. Each follow-up makes a new version and
// changes only the parts it touched; going back is itself a change, so nothing is lost.
import { useState } from 'react';
import type { DashboardDocument } from '@sales/a2ui/types';
import { Icon } from '../shell/Icon';
import { changedNames, partCount } from './dashboard-outline';
import { DashboardThumbnail } from './DashboardThumbnail';

export type VersionNote = { ask: string; at: number; changed: string[]; mode: 'create' | 'edit' };

type Props = {
  title: string;
  versions: DashboardDocument[];
  notes: VersionNote[];
  current: number;
  busy: boolean;
  onRestore: (index: number) => void;
  onBack: () => void;
  onMessages: () => void;
};

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function HistoryView({ title, versions, notes, current, busy, onRestore, onBack, onMessages }: Props) {
  const [picked, setPicked] = useState<number | null>(null);
  if (!versions.length) {
    return (
      <div className="card sv-empty">
        <span className="sv-empty-icon"><Icon name="history" /></span>
        <b>No dashboard yet</b>
        <span className="cs">Build a dashboard from Home. Each follow-up you ask makes a new version here, and you can go back to any of them.</span>
        <button type="button" className="btn pri" onClick={onBack}><Icon name="arrow" />Back</button>
      </div>
    );
  }
  const sel = picked !== null && picked < versions.length ? picked : current;
  const doc = versions[sel];
  const note = notes[sel];
  const order = versions.map((_, i) => i).reverse();
  const changedIds = note?.mode === 'edit' ? note.changed : [];
  const names = note?.mode === 'edit' ? changedNames(doc, note.changed) : [];
  return (
    <div className="history hv">
      <div className="history-list hv-list">
        <span className="lbl">{versions.length} version{versions.length === 1 ? '' : 's'} of “{title}” · newest first</span>
        {order.map((i) => {
          const n = notes[i];
          const count = n?.mode === 'edit' ? changedNames(versions[i], n.changed).length : 0;
          return (
            <button key={i} type="button" className={`ver-card hv-ver${i === sel ? ' on' : ''}${i === current ? ' current' : ''}`} aria-pressed={i === sel} onClick={() => setPicked(i)}>
              <span className="vn">v{i + 1}</span>
              <span className="ver-text">
                <b>“{n?.ask || versions[i].title}”</b>
                <span className="cs">{n ? time(n.at) : ''}{n ? ' · ' : ''}{n?.mode === 'edit' ? `${count} part${count === 1 ? '' : 's'} changed` : `${partCount(versions[i])} components`}</span>
                <span className="ver-pills">
                  <span className={`pill ${n?.mode === 'edit' ? 'info' : 'n'}`}>{n?.mode === 'edit' ? 'Follow-up' : 'New dashboard'}</span>
                  {i === current ? <span className="pill ok">Current</span> : null}
                </span>
              </span>
            </button>
          );
        })}
        <div className="card soft hv-tip">
          <b><Icon name="undo" />Going back is one step</b>
          <span className="cs">Restoring sends only the parts that differ, and the version you leave stays in the list. Numbers are always fetched fresh.</span>
        </div>
      </div>
      <section className="card history-preview hv-preview">
        <div className="ch">
          <div>
            <h2 className="ct">Version {sel + 1} {sel === current ? <span className="pill ok">Current</span> : null}</h2>
            <div className="cs">“{note?.ask || doc.title}”</div>
          </div>
          <span className="history-actions">
            <button type="button" className="btn" onClick={onMessages}><Icon name="chat" />View messages</button>
            <button type="button" className="btn pri" disabled={busy || sel === current} onClick={() => onRestore(sel)}>
              {sel === current ? <><Icon name="check" />Showing this version</> : <><Icon name="undo" />Restore version {sel + 1}</>}
            </button>
          </span>
        </div>
        <div className="hv-frame">
          <DashboardThumbnail document={doc} variant="preview" changed={changedIds} />
        </div>
        <div className="history-changes hv-changes">
          <div className="hv-changes-head">
            <b>{note?.mode === 'edit' ? 'What this follow-up changed' : 'What this version contains'}</b>
            {names.length ? <span className="hv-legend"><i aria-hidden="true" />Outlined in the preview</span> : null}
          </div>
          {note?.mode === 'edit' ? (
            names.length
              ? <ul className="hv-chips">{names.map((name) => <li key={name}>{name}</li>)}</ul>
              : <span className="cs">Nothing needed to change.</span>
          ) : (
            <ul className="hv-chips neutral">
              <li><Icon name="grid" />{partCount(doc)} components</li>
              <li><Icon name="database" />{doc.queries.length} read-only queries</li>
            </ul>
          )}
          <span className="cs">{doc.summary}</span>
        </div>
      </section>
    </div>
  );
}

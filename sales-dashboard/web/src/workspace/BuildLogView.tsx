// Build log: how the dashboard on screen was built, step by step, from the records of that run. Times, tokens, rows and
// messages are measured, not estimated. The Developer account also sees render diagnostics and the unsupported-part check.
import type { ReactNode } from 'react';
import type { DashboardDocument } from '@sales/a2ui/types';
import type { GuardEntry } from '@sales/a2ui/component-guard';
import type { LogEntry, Summary } from '../api/dashboard-stream';
import { Icon } from '../shell/Icon';
import { A2uiMessageViewer } from './A2uiMessageViewer';
import { buildFacts, componentRows, queryRows } from './build-log';
import { kb, secs, type StreamRecord } from './stream-records';

type ModelCall = Extract<LogEntry, { kind: 'model' }>;
type QueryEntry = Extract<LogEntry, { kind: 'query' | 'query_failed' }>;

type Props = {
  doc: DashboardDocument | null;
  calls: ModelCall[];
  records: StreamRecord[];
  queries: QueryEntry[];
  guard: GuardEntry[];
  planIssues: string[];
  summary: Summary | null;
  busy: boolean;
  /** Plays the build's messages onto the dashboard again, at a pace that can be followed. */
  onReplay?: () => void;
  /** Extra content for the Developer account: render diagnostics. */
  diagnostics?: ReactNode;
  /** Developer only: reopen this dashboard with one part the catalog doesn't allow. */
  onUnsupportedPart?: () => void;
};

const n = (v: number) => v.toLocaleString('en-US');

export function BuildLogView({ doc, calls, records, queries, guard, planIssues, summary, busy, diagnostics, onUnsupportedPart, onReplay }: Props) {
  const f = buildFacts({ calls, records, queries, guard, summary });
  const comps = componentRows(doc, guard);
  const rows = queryRows(doc, queries);
  const passed = comps.filter((c) => c.status !== 'dropped').length;
  if (!records.length && !busy) {
    return (
      <div className="card empty-saved">
        <Icon name="shield" className="empty-icon" />
        <b>Nothing built yet</b>
        <span className="cs">Build or open a dashboard, and this page shows every step from the question to the screen, measured on that run.</span>
      </div>
    );
  }
  return (
    <div className="buildlog">
      <div className="bl-stats">
        <div className="card stat"><span className="lbl">Total time</span><span className="kv">{f.totalMs === null ? '—' : secs(f.totalMs)}</span><span className="cs">{f.firstPartMs === null ? 'Waiting for the first part' : `First part on screen at ${secs(f.firstPartMs)}`}</span></div>
        <div className="card stat"><span className="lbl">AI tokens</span><span className="kv">{n(f.tokens.input + f.tokens.output)}</span><span className="cs">{calls.length ? `${n(f.tokens.input)} in · ${n(f.tokens.output)} out` : 'No AI call for this build'}</span></div>
        <div className="card stat"><span className="lbl">Components</span><span className="kv">{passed}</span><span className={`cs${f.dropped ? ' bad' : ''}`}>{f.dropped ? `${f.dropped} dropped by the checks` : f.changed ? `${f.changed} adjusted, none dropped` : 'All passed the checks'}</span></div>
        <div className="card stat"><span className="lbl">Queries</span><span className="kv">{rows.length}</span><span className="cs">{!rows.length ? 'None ran' : f.queryMs === null ? 'Running…' : `Queue done in ${f.queryMs} ms, one at a time`}</span></div>
        <div className="card stat safe"><span className="lbl">Rows sent to the AI</span><span className="kv">0</span><span className="cs">Only table and column names reach the AI</span></div>
      </div>

      {diagnostics}

      <div className="bl-two">
        <section className="card bl-steps">
          <h2 className="ct">The steps</h2>
          <ol className="tl">
            {f.steps.map((s, i) => (
              <li key={s.name} className={s.state}>
                <span className="rail" aria-hidden="true"><span className="dot">{s.state === 'done' ? <Icon name="check" /> : s.state === 'failed' ? '!' : i + 1}</span><i /></span>
                <span className="tl-body">
                  <span className="tl-head"><b>{s.name}</b><span className="mono">{s.ms === null ? (s.state === 'skipped' ? 'not run' : '') : secs(s.ms)}</span></span>
                  <span className="cs">{s.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          {planIssues.length ? <p className="cs bad">Plan repaired: {planIssues.join('; ')}</p> : null}
        </section>

        <section className="card flush">
          <div className="ch pad"><h2 className="ct">Components the AI chose</h2><span className="cs">Checked against the Syncfusion catalog schemas</span></div>
          <div className="tw">
            <table className="table">
              <thead><tr><th scope="col">Id</th><th scope="col">Component</th><th scope="col">Data</th><th scope="col">Check</th></tr></thead>
              <tbody>
                {comps.map((c) => (
                  <tr key={c.id} className={c.status === 'dropped' ? 'dropped' : undefined}>
                    <td className="mono strong">{c.id}</td>
                    <td className="mono muted">{c.component}</td>
                    <td className="mono">{c.data || '—'}</td>
                    <td><span className={`pill ${c.status === 'passed' ? 'ok' : c.status === 'changed' ? 'info' : 'bad'}`}>{c.status === 'passed' ? 'Passed' : c.status === 'changed' ? 'Adjusted' : 'Dropped'}</span>{c.note ? <span className="cs"> {c.note}</span> : null}</td>
                  </tr>
                ))}
                {!comps.length ? <tr><td colSpan={4} className="cs">No components yet.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="bl-one">
        <section className="card flush">
          <div className="ch pad"><h2 className="ct">Queries that ran</h2>{rows.length ? <span className="pill ok">All read only</span> : null}</div>
          <div className="tw">
            <table className="table">
              <thead><tr><th scope="col">Tool</th><th scope="col">Inputs</th><th scope="col" className="num">Rows</th><th scope="col" className="num" title="From the moment the query joined the queue">Time</th><th scope="col">Fills</th></tr></thead>
              <tbody>
                {rows.map((q) => (
                  <tr key={q.path}>
                    <td className="mono strong">{q.tool}</td>
                    <td className="muted">{q.failed ? <span className="bad">Failed: {q.failed}</span> : q.inputs}</td>
                    <td className="mono num">{q.rows === null ? '—' : n(q.rows)}</td>
                    <td className="mono num">{q.ms} ms</td>
                    <td className="mono">{q.path.replace('/data', '')}</td>
                  </tr>
                ))}
                {!rows.length ? <tr><td colSpan={5} className="cs">{busy ? 'Running…' : 'No queries ran.'}</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>

      </div>

      <section className="card amv-card">
        <div className="ch"><h2 className="ct">A2UI messages, as sent</h2><span className="cs">{records.length ? `${records.length} messages · ${kb(records.reduce((t, r) => t + r.bytes, 0))} · in full` : 'None yet'}</span>
          {onReplay && records.length ? <button type="button" className="btn sm" onClick={onReplay} disabled={busy}><Icon name="refresh" />Replay on the dashboard</button> : null}</div>
        <A2uiMessageViewer records={records} initial={f.sample?.n} />
      </section>

      <div className="bl-two wide">
        <section className="card">
          <h2 className="ct">Models</h2>
          {calls.length ? (
            <div className="g2">
              {calls.map((c, i) => (
                <div key={i} className="model-box">
                  <span className="lbl">{c.agent === 'intent' ? 'Router' : 'Dashboard model'}{c.attempt > 1 ? ' · repair' : ''}</span>
                  <b>Azure OpenAI · {c.model}</b>
                  <span className="cs">{n(c.usage.prompt)} in{c.usage.cached ? ` (${n(c.usage.cached)} cached)` : ''} · {n(c.usage.completion)} out · {secs(c.ms)}</span>
                </div>
              ))}
            </div>
          ) : <p className="cs">No AI call: this dashboard was opened from a saved or earlier version, or is the reference dashboard.</p>}
        </section>

        {onUnsupportedPart ? (
          <section className="card guard-check">
            <div className="ch"><h2 className="ct">Guard check</h2><span className="pill warn">Developer only</span></div>
            <button type="button" className="btn" onClick={onUnsupportedPart} disabled={busy || !doc}>
              <Icon name="sparkle" />Break one part on purpose
            </button>
            <span className="cs">Reopens this dashboard with one component the catalog doesn't allow (a code editor). The server drops it and logs why; everything else draws as normal.</span>
          </section>
        ) : null}
      </div>
    </div>
  );
}

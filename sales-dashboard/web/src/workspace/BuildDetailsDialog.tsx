// Build details dialog: opened from the AI Builder's "See how this dashboard was built" card. A modal summary of the same
// records the Build log screen reads (model calls, guard log, query log, A2UI messages), as five numbered steps that
// expand one at a time or all together. Nothing is estimated; a step with no record shows as not run.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DashboardDocument } from '@sales/a2ui/types';
import type { GuardEntry } from '@sales/a2ui/component-guard';
import type { LogEntry, Summary } from '../api/dashboard-stream';
import { Icon, type IconName } from '../shell/Icon';
import { A2uiMessageViewer } from './A2uiMessageViewer';
import { buildFacts, componentRows, queryRows, type ComponentRow, type QueryRow } from './build-log';
import { kb, secs, type StreamRecord } from './stream-records';

export type ModelCall = Extract<LogEntry, { kind: 'model' }>;
export type QueryEntry = Extract<LogEntry, { kind: 'query' | 'query_failed' }>;

export type BuildDetailsDialogProps = {
  /** Whether the dialog is shown. When false nothing is rendered. */
  open: boolean;
  /** Called on Close, Escape or a click on the backdrop. */
  onClose: () => void;
  /** The question the user asked; null for a dashboard that was reopened rather than asked for. */
  question: string | null;
  /** The dashboard plan as streamed (components and named queries). */
  doc: DashboardDocument | null;
  /** Model calls of the build, in order (router first, then the dashboard model and any repair). */
  calls: ModelCall[];
  /** Component guard log: what the server checked, adjusted or dropped. */
  guard: GuardEntry[];
  /** Query log of the build: completed and failed read-only queries. */
  queries: QueryEntry[];
  /** Every A2UI message sent to the page for this build. */
  records: StreamRecord[];
  /** Server summary of the build, sent when the stream ends. */
  summary: Summary | null;
  /** Issues the server repaired in the dashboard model's plan. */
  planIssues: string[];
  /** Opens the full Build log screen (the dialog is expected to close). */
  onOpenBuildLog: () => void;
};

export type StepKey = 'router' | 'layout' | 'checks' | 'queries' | 'stream';
export type StepStatus = 'done' | 'warning' | 'failed' | 'skipped';
export type DetailStep = { key: StepKey; title: string; summary: string; status: StepStatus; ms: number | null };

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const n = (v: number) => v.toLocaleString('en-US');
const SHOWS_DATA = (c: string) => c.startsWith('Syncfusion') || c === 'KpiTile';

/** The five steps of a build, with a one-line summary, status and measured time for each. */
export function buildDetailSteps(input: {
  doc: DashboardDocument | null; calls: ModelCall[]; guard: GuardEntry[]; queries: QueryEntry[]; records: StreamRecord[]; summary: Summary | null; planIssues: string[];
}): DetailStep[] {
  const { doc, calls, guard, queries, records, summary, planIssues } = input;
  const facts = buildFacts({ calls, records, queries, guard, summary });
  const [router, layout, , queue, stream] = facts.steps;
  const intent = calls.filter((c) => c.agent === 'intent');
  const dashboard = calls.filter((c) => c.agent === 'dashboard');
  const picked = ((doc?.components ?? []) as { component: string }[]).filter((c) => SHOWS_DATA(c.component)).length;
  const checked = componentRows(doc, guard);
  const passed = checked.filter((c) => c.status === 'passed').length;
  const issues = facts.dropped + facts.changed + planIssues.length;
  return [
    {
      key: 'router', title: 'Understood the question', ms: router.ms, status: intent.length ? 'done' : 'skipped',
      summary: intent.length ? `The AI read your question and decided what kind of answer to give. It saw only your words, never sales data.` : 'Not called: this dashboard was opened again, not asked for.'
    },
    {
      key: 'layout', title: 'Designed the layout', ms: layout.ms, status: dashboard.length ? 'done' : 'skipped',
      summary: dashboard.length
        ? `The AI chose ${plural(picked, 'chart or tile', 'charts and tiles')}, how to arrange them, and ${plural(doc?.queries.length ?? 0, 'named query', 'named queries')} to fill them${dashboard.length > 1 ? `, after ${plural(dashboard.length - 1, 'repair')}` : ''}.`
        : 'Not called: the layout came from a saved or earlier version.'
    },
    {
      key: 'checks', title: 'Checked every part', ms: null, status: facts.dropped ? 'failed' : issues ? 'warning' : checked.length ? 'done' : 'skipped',
      summary: !checked.length && !planIssues.length ? 'No components to check yet.'
        : `The server checked each part against the Syncfusion catalog: ${passed} passed, ${facts.changed} adjusted, ${facts.dropped} dropped${planIssues.length ? `; ${plural(planIssues.length, 'plan issue')} repaired` : ''}.`
    },
    {
      key: 'queries', title: 'Ran read-only queries', ms: queue.ms, status: facts.failed ? 'failed' : queries.length ? 'done' : 'skipped',
      summary: queries.length ? `The server ran ${plural(queries.length, 'read-only query', 'read-only queries')} in your account's scope: ${queries.length - facts.failed} returned data${facts.failed ? `, ${facts.failed} failed` : ''}.` : 'No queries ran.'
    },
    {
      key: 'stream', title: 'Streamed A2UI messages', ms: stream.ms, status: records.length ? 'done' : 'skipped',
      summary: records.length ? `${plural(records.length, 'A2UI message')} (${kb(records.reduce((t, r) => t + r.bytes, 0))}) carried the layout and the data to the page.` : 'Nothing sent yet.'
    }
  ];
}

/** Elements inside the dialog that Tab can reach, in document order. */
function focusable(root: HTMLElement): HTMLElement[] {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

const STEP_ICON: Record<StepKey, IconName> = { router: 'sparkle', layout: 'layers', checks: 'shield', queries: 'database', stream: 'send' };
const STATUS_LABEL: Record<StepStatus, string> = { done: 'Done', warning: 'Adjusted', failed: 'Issues', skipped: 'Not run' };

function StatusMark({ status }: { status: StepStatus }) {
  return (
    <span className={`bdd-status ${status}`} title={STATUS_LABEL[status]}>
      {status === 'done' ? <Icon name="check" /> : status === 'skipped' ? <Icon name="minus" /> : <Icon name="alert" />}
      <span className="bdd-sr">{STATUS_LABEL[status]}</span>
    </span>
  );
}

/** What each model call is for, in a sentence. */
const CALL_PURPOSE: Record<ModelCall['agent'], string> = {
  intent: 'Reads the question and picks the kind of answer: a new dashboard, a change, a reply in words or a polite no.',
  dashboard: 'Designs the dashboard: which Syncfusion components, how they are arranged, and which named queries fill them.'
};

function ModelCalls({ calls, empty }: { calls: ModelCall[]; empty: string }) {
  if (!calls.length) return <p className="bdd-muted">{empty}</p>;
  return (
    <div className="bdd-calls">
      {calls.map((c, i) => {
        const cachedPct = c.usage.prompt ? Math.round(((c.usage.cached ?? 0) / c.usage.prompt) * 100) : 0;
        return (
          <section key={i} className="bdd-call" aria-label={`Model call ${i + 1}`}>
            <header className="bdd-call-head">
              <span className="bdd-call-ico" aria-hidden="true"><Icon name="sparkle" /></span>
              <div className="bdd-call-titles">
                <b>{c.attempt > 1 ? `Repair, attempt ${c.attempt}` : 'Azure OpenAI'}</b>
                <span>{CALL_PURPOSE[c.agent]}</span>
              </div>
              {c.model ? <span className="bdd-call-model">{c.model}</span> : null}
            </header>
            <div className="bdd-call-stats">
              <div className="bdd-stat"><span>Prompt sent</span><b>{n(c.usage.prompt)}</b><small>tokens, with the instructions</small></div>
              <div className="bdd-stat"><span>Reused from cache</span><b>{cachedPct}%</b><small>{n(c.usage.cached ?? 0)} tokens</small><i className="bdd-meter" aria-hidden="true"><i className={`bdd-meter-fill w-${Math.round(cachedPct / 10) * 10}`} /></i></div>
              <div className="bdd-stat"><span>Answer written</span><b>{n(c.usage.completion)}</b><small>tokens</small></div>
              <div className="bdd-stat"><span>Time</span><b>{secs(c.ms)}</b><small>round trip</small></div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Friendly names for the component types a dashboard can hold. */
const GROUPS: { component: string; label: string; icon: IconName }[] = [
  { component: 'KpiTile', label: 'KPI tiles', icon: 'target' },
  { component: 'SyncfusionChart', label: 'Charts', icon: 'bars' },
  { component: 'SyncfusionAccumulationChart', label: 'Doughnut charts', icon: 'trend' },
  { component: 'SyncfusionHeatMap', label: 'Heat maps', icon: 'grid' },
  { component: 'SyncfusionPivotView', label: 'Pivot tables', icon: 'database' },
  { component: 'SyncfusionDataGrid', label: 'Tables', icon: 'receipt' }
];

/** "chart-monthly-return-rate--r3" → "Monthly return rate". */
const friendly = (id: string) => {
  const words = id.replace(/--r\d+$/, '').replace(/^(kpi|chart|grid|pivot|heatmap|doughnut|panel)-/, '').split('-').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function PickedComponents({ rows }: { rows: ComponentRow[] }) {
  const kept = rows.filter((c) => c.status !== 'dropped');
  const groups = GROUPS.map((g) => ({ ...g, items: kept.filter((c) => c.component === g.component) })).filter((g) => g.items.length);
  const other = kept.filter((c) => !GROUPS.some((g) => g.component === c.component));
  if (other.length) groups.push({ component: 'other', label: 'Other parts', icon: 'layers', items: other });
  if (!groups.length) return null;
  return (
    <div className="bdd-groups" aria-label="Components the AI picked">
      {groups.map((g) => (
        <section key={g.component} className="bdd-group">
          <header><span className="bdd-group-ico" aria-hidden="true"><Icon name={g.icon} /></span><b>{g.label}</b><span className="bdd-count">{g.items.length}</span></header>
          <ul>
            {g.items.map((c) => (
              <li key={c.id} title={`${c.id} · ${c.component}`}><span>{friendly(c.id)}</span>{c.data ? <code>{c.data}</code> : null}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ComponentTable({ rows }: { rows: ComponentRow[] }) {
  if (!rows.length) return <p className="bdd-muted">No components yet.</p>;
  return (
    <div className="bdd-table-wrap">
      <table className="bdd-table">
        <thead><tr><th scope="col">Id</th><th scope="col">Component</th><th scope="col">Data</th><th scope="col">Check</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={`${c.status}-${c.id}`} className={c.status === 'dropped' ? 'bdd-dropped' : undefined}>
              <td className="bdd-mono bdd-strong">{c.id}</td>
              <td className="bdd-mono bdd-muted">{c.component}</td>
              <td className="bdd-mono">{c.data || '—'}</td>
              <td>
                <span className={`pill ${c.status === 'passed' ? 'ok' : c.status === 'changed' ? 'info' : 'bad'}`}>{c.status === 'passed' ? 'Passed' : c.status === 'changed' ? 'Adjusted' : 'Dropped'}</span>
                {c.note ? <span className="bdd-note">{c.note}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QueryTable({ rows }: { rows: QueryRow[] }) {
  if (!rows.length) return <p className="bdd-muted">No queries ran.</p>;
  return (
    <div className="bdd-table-wrap">
      <table className="bdd-table">
        <thead><tr><th scope="col">Tool</th><th scope="col">Inputs</th><th scope="col" className="bdd-num">Rows</th><th scope="col" className="bdd-num">Time</th><th scope="col">Fills</th></tr></thead>
        <tbody>
          {rows.map((q) => (
            <tr key={q.path} className={q.failed ? 'bdd-failed' : undefined}>
              <td className="bdd-mono bdd-strong">{q.tool}</td>
              <td>{q.failed ? <span className="bdd-bad">Failed: {q.failed}</span> : q.inputs || '—'}</td>
              <td className="bdd-mono bdd-num">{q.rows === null ? '—' : n(q.rows)}</td>
              <td className="bdd-mono bdd-num">{q.ms} ms</td>
              <td className="bdd-mono">{q.path.replace('/data', '')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BuildDetailsDialog(props: BuildDetailsDialogProps) {
  const { open, onClose, question, doc, calls, guard, queries, records, summary, planIssues, onOpenBuildLog } = props;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<StepKey>>(new Set());

  // Each opening starts with every step collapsed.
  useEffect(() => { if (open) setExpanded(new Set()); }, [open]);

  // While open: focus moves into the dialog, the page behind stops scrolling, and focus returns to where it was on close.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const root = dialogRef.current;
    if (root) (root.querySelector<HTMLElement>('[data-autofocus]') ?? root).focus();
    return () => {
      document.body.style.overflow = overflow;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [open]);

  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = focusable(dialogRef.current);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialogRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }, [onClose]);

  if (!open) return null;

  const facts = buildFacts({ calls, records, queries, guard, summary });
  const steps = buildDetailSteps({ doc, calls, guard, queries, records, summary, planIssues });
  const comps = componentRows(doc, guard);
  const qrows = queryRows(doc, queries);
  const passed = comps.filter((c) => c.status !== 'dropped').length;
  const allKeys = steps.map((s) => s.key);

  const toggle = (key: StepKey, isOpen: boolean) => setExpanded((prev) => {
    if (prev.has(key) === isOpen) return prev;
    const next = new Set(prev);
    if (isOpen) next.add(key); else next.delete(key);
    return next;
  });

  const body: Record<StepKey, ReactNode> = {
    router: <ModelCalls calls={calls.filter((c) => c.agent === 'intent')} empty="Not called: this dashboard was opened again, so no question needed reading." />,
    layout: (
      <>
        <ModelCalls calls={calls.filter((c) => c.agent === 'dashboard')} empty="Not called: the layout came from a saved or earlier version." />
        <PickedComponents rows={comps} />
        <p className="bdd-safe"><Icon name="lock" />The AI saw table and column names only. It never saw a row of sales data: the numbers on screen came from the queries below.</p>
      </>
    ),
    checks: (
      <>
        <ComponentTable rows={comps} />
        {planIssues.length ? (
          <div className="bdd-issues">
            <b>Plan repaired by the server</b>
            <ul>{planIssues.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
        ) : null}
      </>
    ),
    queries: (
      <>
        <QueryTable rows={qrows} />
        {qrows.length ? <p className="bdd-muted">All read only, one at a time{facts.queryMs === null ? '' : `; queue done in ${facts.queryMs} ms`}. Rows went to the page, not to the AI.</p> : null}
      </>
    ),
    stream: records.length ? <A2uiMessageViewer records={records} initial={facts.sample?.n} compact /> : <p className="bdd-muted">No messages yet.</p>
  };

  return createPortal(
    <div className="bdd-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="bdd-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
        <header className="bdd-header">
          <div className="bdd-heading">
            <span className="bdd-eyebrow"><Icon name="shield" />Behind this dashboard</span>
            <h2 id={titleId} className="bdd-title">How this dashboard was built</h2>
            {question ? <p className="bdd-question">“{question}”</p> : <p className="bdd-question bdd-muted">Reopened dashboard: no question was asked for this build.</p>}
          </div>
          <button type="button" className="bdd-icon-btn" onClick={onClose} aria-label="Close build details"><Icon name="close" /></button>
        </header>

        <div className="bdd-scroll">
          <ul className="bdd-stats" aria-label="Build totals">
            <li><span className="bdd-lbl">Total time</span><span className="bdd-kv">{facts.totalMs === null ? '—' : secs(facts.totalMs)}</span></li>
            <li><span className="bdd-lbl">AI tokens</span><span className="bdd-kv">{calls.length ? `${n(facts.tokens.input)} in · ${n(facts.tokens.output)} out` : 'None'}</span></li>
            <li><span className="bdd-lbl">Components</span><span className="bdd-kv">{passed} passed{facts.dropped ? <span className="bdd-bad"> · {facts.dropped} dropped</span> : null}</span></li>
            <li><span className="bdd-lbl">Queries</span><span className="bdd-kv">{qrows.length}{facts.failed ? <span className="bdd-bad"> · {facts.failed} failed</span> : null}</span></li>
            <li className="bdd-safe"><span className="bdd-lbl">Data privacy</span><span className="bdd-kv"><Icon name="lock" />0 rows sent to the AI</span></li>
          </ul>

          <div className="bdd-toolbar">
            <span className="bdd-muted">From your question to the screen: {plural(steps.length, 'step')}, timed on this run</span>
            <span className="bdd-toolbar-actions">
              <button type="button" className="btn ghost sm" onClick={() => setExpanded(new Set(allKeys))} disabled={expanded.size === allKeys.length}>Expand all</button>
              <button type="button" className="btn ghost sm" onClick={() => setExpanded(new Set())} disabled={!expanded.size}>Collapse all</button>
            </span>
          </div>

          <ol className="bdd-steps">
            {steps.map((s, i) => (
              <li key={s.key} className={`bdd-step ${s.status}`}>
                <details open={expanded.has(s.key)} onToggle={(e) => toggle(s.key, e.currentTarget.open)}>
                  <summary className="bdd-summary">
                    <span className="bdd-num-badge" aria-hidden="true">{i + 1}</span>
                    <Icon name={STEP_ICON[s.key]} className="bdd-step-icon" />
                    <span className="bdd-step-text">
                      <b>{s.title}</b>
                      <span className="bdd-muted">{s.summary}</span>
                    </span>
                    <span className="bdd-step-meta">
                      <span className="bdd-mono bdd-time">{s.ms === null ? (s.status === 'skipped' ? 'not run' : '') : secs(s.ms)}</span>
                      <StatusMark status={s.status} />
                      <Icon name="chevronRight" className="bdd-chevron" />
                    </span>
                  </summary>
                  <div className="bdd-step-body">{body[s.key]}</div>
                </details>
              </li>
            ))}
          </ol>
        </div>

        <footer className="bdd-footer">
          <button type="button" className="btn" onClick={onOpenBuildLog}><Icon name="history" />Open full build log</button>
          <button type="button" className="btn pri" onClick={onClose} data-autofocus>Close</button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

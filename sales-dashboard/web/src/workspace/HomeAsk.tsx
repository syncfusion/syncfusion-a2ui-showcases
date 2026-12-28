// Home's question card: a sentence whose words are pickers, a free-text question, a sketch of the layout the
// sentence asks for, and the four steps a question goes through. The sketch shows shapes only, never numbers: the
// numbers come from the server's queries once the dashboard is built.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon, type IconName } from '../shell/Icon';

const METRICS = ['net sales', 'units sold', 'orders', 'gross margin', 'return rate'];
const SPLITS = ['region', 'channel', 'brand', 'category', 'customer segment'];
const RANGES = ['last quarter', 'last month', 'year to date', 'last year', 'the last 12 months'];

/** What happens after Build dashboard, step by step, as the AI Builder shows it while the dashboard streams in. */
const FLOW: { label: string; detail: string; icon: IconName }[] = [
  { label: 'Understand', detail: 'Reads your question', icon: 'sparkle' },
  { label: 'Design', detail: 'Streams the layout', icon: 'layers' },
  { label: 'Check', detail: 'Validates each part', icon: 'shield' },
  { label: 'Fill', detail: 'Live, read-only data', icon: 'database' }
];

/** The longest question the server accepts. */
const MAX_QUESTION = 500;
/** The box grows with the text up to this height (about five lines), then scrolls. */
const MAX_BOX_HEIGHT = 128;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One word of the sentence: a button that opens a short list of alternatives. */
function WordPicker({ id, label, options, value, onChange }: { id: string; label: string; options: string[]; value: number; onChange: (i: number) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <span className="ask-word" ref={ref}>
      <button type="button" className={`ask-pick${open ? ' is-open' : ''}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-label={`${label}: ${options[value]}. Change.`} onClick={() => setOpen((o) => !o)}>
        {options[value]}<svg className="ask-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" /></svg>
      </button>
      {open ? (
        <ul className="ask-menu" role="listbox" id={`${id}-list`} aria-label={label}>
          <li className="ask-menu-head" role="presentation">{label}</li>
          {options.map((o, i) => (
            <li key={o} role="option" aria-selected={i === value}>
              <button type="button" onClick={() => { onChange(i); setOpen(false); }}>{cap(o)}{i === value ? <Icon name="check" /> : null}</button>
            </li>
          ))}
        </ul>
      ) : null}
    </span>
  );
}

/** A sketch of the dashboard the sentence asks for: KPI tiles, a chart split the chosen way, and a table. */
function LayoutSketch({ metric, split, range }: { metric: string; split: string; range: string }) {
  const doughnut = split === 'channel' || split === 'customer segment';
  return (
    <div className="ask-sketch" aria-hidden="true">
      <div className="ask-sketch-head">
        <span className="ask-sketch-dot" /><span className="ask-sketch-dot" /><span className="ask-sketch-dot" />
        <span className="ask-sketch-title">{cap(metric)} by {split}</span>
        <span className="ask-sketch-range">{range}</span>
      </div>
      <div className="ask-sketch-kpis">
        {[cap(metric), 'vs previous', 'Share'].map((k, i) => (
          <div key={k} className="ask-sketch-kpi"><small>{k}</small><i className={`w-${[70, 50, 60][i]}`} /><span className={`ask-trend t${i}`} /></div>
        ))}
      </div>
      <div className="ask-sketch-row">
        <div className="ask-sketch-chart">
          <small>{cap(metric)} by {split}</small>
          {doughnut ? <span className="ask-sketch-ring" /> : (
            <div className="ask-sketch-bars">{[78, 56, 92, 40, 66].map((h, i) => <span key={i} className={`h-${Math.round(h / 10) * 10}`} />)}</div>
          )}
        </div>
        <div className="ask-sketch-grid">
          <small>Details</small>
          {[0, 1, 2, 3].map((r) => <span key={r}><i /><i /><i /></span>)}
        </div>
      </div>
      <div className="ask-sketch-foot"><Icon name="layers" />KPI tiles · {doughnut ? 'Doughnut' : 'Column chart'} · Data grid</div>
    </div>
  );
}

export function HomeAsk({ busy, scope, onAsk }: { busy: boolean; scope: string; onAsk: (question: string) => void }) {
  const [pick, setPick] = useState({ m: 0, s: 0, r: 0 });
  const [free, setFree] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // The box is one line until the question needs more, up to about five lines.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_BOX_HEIGHT)}px`;
  }, [free]);
  const sentence = `Show me ${METRICS[pick.m]} by ${SPLITS[pick.s]} for ${RANGES[pick.r]}`;
  /** Sends the typed question, or the sentence when nothing is typed, and clears the box for the next one. */
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const question = free.trim().length >= 2 ? free.trim() : sentence;
    setFree('');
    onAsk(question);
  };
  /** Enter builds; Shift+Enter starts a new line. */
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(e); }
  };
  const typed = free.trim().length >= 2;
  const left = MAX_QUESTION - free.length;

  return (
    <form className="card ask" onSubmit={submit} aria-label="Build a dashboard">
      <div className="ask-main">
        <span className="ask-eyebrow"><Icon name="sparkle" />A2UI dashboard builder<span className="ask-eyebrow-sep" />{scope}</span>
        <h2 className="ask-title">What do you want to see?</h2>
        <p className="ask-sentence">
          Show me <WordPicker id="ask-metric" label="Metric" options={METRICS} value={pick.m} onChange={(m) => setPick((p) => ({ ...p, m }))} />{' '}
          by <WordPicker id="ask-split" label="Split by" options={SPLITS} value={pick.s} onChange={(s) => setPick((p) => ({ ...p, s }))} />{' '}
          for <WordPicker id="ask-range" label="Period" options={RANGES} value={pick.r} onChange={(r) => setPick((p) => ({ ...p, r }))} />
        </p>
        <div className="ask-compose">
          <div className="ask-compose-top">
            <span className="ask-compose-ico" aria-hidden="true"><Icon name="chat" /></span>
            <label className="vh" htmlFor="home-question">Or type your own question</label>
            <textarea
              id="home-question" ref={box} rows={1} value={free} maxLength={MAX_QUESTION}
              onChange={(e) => setFree(e.target.value)} onKeyDown={onKey}
              placeholder="Or ask in your own words: “Which brands missed target in Q3, and by how much?”"
              disabled={busy} autoComplete="off" aria-describedby="home-question-hint home-question-count"
            />
          </div>
          <div className="ask-compose-bar">
            <span className="ask-hint" id="home-question-hint">{typed ? <>Builds from <b>your question</b></> : <>Builds: <b>“{sentence}”</b></>}</span>
            <span className={`ask-count${left <= 50 ? ' is-near' : ''}${left === 0 ? ' is-full' : ''}`} id="home-question-count" aria-live="polite">{free.length} / {MAX_QUESTION}</span>
            <span className="ask-keys" title="Enter builds · Shift+Enter adds a new line" aria-hidden="true"><kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line</span>
            <button type="submit" className="btn pri ask-send" disabled={busy}>
              {busy ? <span className="btn-spin" aria-hidden="true" /> : <Icon name="sparkle" />}Build dashboard
            </button>
          </div>
        </div>
      </div>
      <div className="ask-side">
        <span className="ask-side-label">Layout preview</span>
        <LayoutSketch metric={METRICS[pick.m]} split={SPLITS[pick.s]} range={RANGES[pick.r]} />
      </div>
      <div className="ask-flow">
        <ol aria-label="How your dashboard is built">
          {FLOW.map((f, i) => (
            <li key={f.label}>
              <span className="ask-flow-ico" aria-hidden="true"><Icon name={f.icon} /></span>
              <span><b>{i + 1}. {f.label}</b><small>{f.detail}</small></span>
            </li>
          ))}
        </ol>
        <p className="ask-note"><Icon name="lock" />The AI designs the layout. The server checks every part and fills in the numbers for your account.</p>
      </div>
    </form>
  );
}

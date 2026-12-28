// Every A2UI message of a build, in full: a list to pick one, and the message as sent, highlighted, with a copy button.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../shell/Icon';
import { kb, secs, type StreamRecord } from './stream-records';

/** Where each kind of message comes from, in a line. */
const ORIGIN: Record<StreamRecord['kind'], string> = {
  createSurface: 'Opens the surface the dashboard is drawn on, with the catalog it may use.',
  updateComponents: 'Written by the AI and checked by the server: components and data paths, never numbers.',
  updateDataModel: 'Rows from the read-only query queue, never from the AI. Each chart reads its path.',
  deleteSurface: 'Removes a surface that is no longer shown.',
  other: 'A protocol message.'
};

const TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

/** The message as indented JSON, with keys, strings, numbers and literals told apart. */
function highlightJson(json: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of json.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) out.push(json.slice(last, at));
    if (m[1] !== undefined) {
      out.push(<span key={at} className={m[2] ? 'jk' : 'js-str'}>{m[1]}</span>);
      if (m[2]) out.push(m[2]);
    } else if (m[3] !== undefined) out.push(<span key={at} className="jl">{m[3]}</span>);
    else out.push(<span key={at} className="jn">{m[4]}</span>);
    last = at + m[0].length;
  }
  if (last < json.length) out.push(json.slice(last));
  return out;
}

type Props = {
  records: StreamRecord[];
  /** The message to show first, by its position (1-based). */
  initial?: number;
  /** A shorter list and code area, for the build details dialog. */
  compact?: boolean;
};

export function A2uiMessageViewer({ records, initial, compact }: Props) {
  const [n, setN] = useState<number | null>(initial ?? records[0]?.n ?? null);
  const [copied, setCopied] = useState(false);
  // A new build brings new messages: show its first message, or the one asked for.
  useEffect(() => { setN(initial ?? records[0]?.n ?? null); }, [records, initial]);
  const current = records.find((r) => r.n === n) ?? records[0];
  const json = useMemo(() => (current ? JSON.stringify(current.message, null, 2) : ''), [current]);
  const total = records.reduce((t, r) => t + r.bytes, 0);

  if (!current) return <p className="cs">No messages yet. Build or open a dashboard to see them here.</p>;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { /* The clipboard can be refused; the message is still on screen to select. */ }
  };

  return (
    <div className={`amv${compact ? ' compact' : ''}`}>
      <ol className="amv-list" aria-label={`${records.length} A2UI messages, ${kb(total)} in all`}>
        {records.map((r) => (
          <li key={r.n}>
            <button type="button" aria-current={r.n === current.n ? 'true' : undefined} onClick={() => setN(r.n)}>
              <span className="amv-n">{r.n}</span>
              <span className="amv-what"><b className={`amv-kind k-${r.kind}`}>{r.kind}</b><small>{r.label}</small></span>
              <span className="amv-meta">{kb(r.bytes)}<small>{secs(r.at)}</small></span>
            </button>
          </li>
        ))}
      </ol>
      <div className="amv-view">
        <div className="amv-bar">
          <span><b>#{current.n} {current.kind}</b> · {kb(current.bytes)} · at {secs(current.at)}</span>
          <button type="button" className="amv-copy" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Copied' : 'Copy JSON'}</button>
        </div>
        <pre className="amv-code" tabIndex={0} aria-label={`Message ${current.n} as sent`}><code>{highlightJson(json).map((x, i) => <Fragment key={i}>{x}</Fragment>)}</code></pre>
        <p className="amv-origin"><Icon name="shield" />{ORIGIN[current.kind]}</p>
      </div>
    </div>
  );
}

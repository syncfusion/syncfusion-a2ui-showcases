// The AI Builder panel. Syncfusion's AI AssistView shows the conversation; around it sit the account's role card, a
// welcome before the first question, the live steps while an answer is built, the suggested questions and the Ask box.
// The workspace owns the conversation state: this panel shows it as AssistView prompts, each answer drawn with its
// build steps, components, version and a link to how it was built.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AIAssistViewComponent, type PromptModel } from '@syncfusion/ej2-react-interactive-chat';
import { Icon } from '../shell/Icon';
import type { Suggestion, SuggestionGuide } from './builder-suggestions';
import { builderWelcome, scopeName } from './role-copy';
import type { RoleId } from '../api/session';

export type BuildStep = { label: string; detail?: string; ms?: number; state: 'done' | 'now' | 'waiting' | 'failed' };
/** One A2UI message as the live card lists it. */
export type FeedItem = { n: number; kind: string; label: string };
export type ChatMessage =
  | { role: 'user'; text: string }
  | {
      role: 'assistant'; text: string; steps?: BuildStep[]; components?: string[]; version?: number; failed?: boolean;
      /** A download made in the browser: it changes no dashboard, so the answer has no "how it was built" card. */
      download?: boolean;
      /** While the answer is being built: the dashboard's title once the AI has written it, and the newest messages. */
      title?: string;
      feed?: FeedItem[];
    };

type Props = {
  initials: string;
  label: string;
  /** The account's role id, for its avatar colour and welcome. */
  role: RoleId;
  /** The data the account may see, such as "All regions" or "Europe". */
  scope: string;
  messages: ChatMessage[];
  /** The answer being built right now, shown as live steps. */
  pending: ChatMessage | null;
  /** Next questions for this account and this dashboard, with a heading that fits what just happened. */
  guide: SuggestionGuide;
  onSuggestion: (s: Suggestion) => void;
  onAsk: (q: string) => void;
  onUndo?: () => void;
  canUndo: boolean;
  onBuildDetails: () => void;
  busy: boolean;
  collapsed: boolean;
  onToggle: () => void;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const seconds = (ms?: number) => (ms === undefined ? '' : `${(ms / 1000).toFixed(1)} s`);

/**
 * One answer as AssistView response markup. The AssistView sanitizes response HTML (it drops data-* and disabled), so
 * buttons are told apart by class and the panel handles their clicks.
 */
function responseHtml(m: Extract<ChatMessage, { role: 'assistant' }>, last: boolean, canUndo: boolean): string {
  const chips = (m.steps ?? []).map((s) =>
    `<span class="aib-chip ${s.state}">${s.state === 'done' ? '✓' : s.state === 'failed' ? '✕' : '…'} ${esc(s.label)}${s.ms !== undefined ? ` <em>${seconds(s.ms)}</em>` : ''}</span>`).join('');
  const tags = m.components?.length ? `<div class="aib-tags">${m.components.map((c) => `<span class="aib-tag">${esc(c)}</span>`).join('')}</div>` : '';
  const version = m.version
    ? `<div class="aib-row"><span class="aib-version">Version ${m.version}</span>${last ? `<button type="button" class="aib-undo${canUndo ? '' : ' is-disabled'}">↶ Undo</button>` : ''}</div>`
    : '';
  const finished = !!m.steps?.length && m.steps.every((x) => x.state === 'done' || x.state === 'failed');
  const built = (m.steps ?? []).filter((s) => s.state === 'done').length;
  const trace = finished && !m.failed && !m.download
    ? `<button type="button" class="aib-trace aib-details"><span class="aib-trace-what"><span class="aib-trace-title">See how this dashboard was built</span><span class="aib-trace-sub">${built} ${built === 1 ? 'step' : 'steps'}${m.components?.length ? ` · ${m.components.length} component types` : ''} · model calls, checks and queries</span></span><span class="aib-trace-cta">View details</span></button>`
    : '';
  return `<div class="aib-answer${m.failed ? ' failed' : ''}">${esc(m.text)}</div>${chips ? `<div class="aib-chips">${chips}</div>` : ''}${tags}${version}${trace}`;
}

/**
 * The answer being built, as a live card inside the conversation: what the AI said so far, each build step with its
 * state and time, and the newest A2UI messages arriving. The AssistView drops empty elements, so every element
 * carries text.
 */
function liveHtml(m: Extract<ChatMessage, { role: 'assistant' }>): string {
  const steps = m.steps ?? [];
  const done = steps.filter((s) => s.state === 'done').length;
  const nowIndex = steps.findIndex((s) => s.state === 'now');
  const now = nowIndex >= 0 ? steps[nowIndex] : undefined;
  const failed = steps.some((s) => s.state === 'failed');
  // Progress in tenths, so the bar width can be a class (the AssistView drops inline styles from responses).
  const pct = steps.length ? Math.min(100, Math.round(((done + (now ? 0.5 : 0)) / steps.length) * 10) * 10) : 0;
  const status = failed ? 'Something went wrong' : now ? `Step ${nowIndex + 1} of ${steps.length} · ${now.detail || now.label}` : 'Starting…';
  const segments = steps.map((s) => `<div class="aib-seg ${s.state}"></div>`).join('');
  const track = steps.map((s, i) =>
    `<li class="aib-tk ${s.state}"><div class="aib-tk-dot">${s.state === 'done' ? '✓' : s.state === 'failed' ? '!' : i + 1}</div><div class="aib-tk-label">${esc(s.label)}</div><div class="aib-tk-detail">${esc(s.state === 'waiting' ? 'Waiting' : s.detail ?? '')}</div></li>`).join('');
  const feed = (m.feed ?? []).slice(-3).map((f) =>
    `<li><span class="aib-feed-n">#${f.n}</span><span class="aib-feed-kind k-${esc(f.kind)}">${esc(f.kind)}</span><span class="aib-feed-label">${esc(f.label)}</span></li>`).join('');
  return `<div class="aib-live-card${failed ? ' is-failed' : ''}">`
    + `<div class="aib-live-head"><div class="aib-live-spin"></div><div class="aib-live-titles"><div class="aib-live-title">${esc(m.title ? m.title : 'Working on your answer')}</div><div class="aib-live-status">${esc(status)}</div></div><div class="aib-live-pct">${pct}%</div></div>`
    + (segments ? `<div class="aib-segs">${segments}</div>` : `<div class="aib-live-bar"><div class="aib-live-fill w-${pct}"></div></div>`)
    + (track ? `<ol class="aib-track">${track}</ol>` : '')
    + (m.text ? `<div class="aib-live-note">${esc(m.text)}</div>` : '')
    + (feed ? `<div class="aib-feed"><div class="aib-feed-head"><span class="aib-feed-dot"></span>Streaming A2UI messages</div><ul>${feed}</ul></div>` : '')
    + `</div>`;
}

/** The conversation as AssistView prompts: each question with the answer that followed it. */
function toPrompts(messages: ChatMessage[], pending: ChatMessage | null, canUndo: boolean): PromptModel[] {
  const lastAssistant = messages.map((m) => m.role).lastIndexOf('assistant');
  const prompts: PromptModel[] = [];
  messages.forEach((m, i) => {
    if (m.role === 'user') prompts.push({ prompt: m.text, response: '' });
    else {
      const html = responseHtml(m, i === lastAssistant, canUndo);
      const open = prompts[prompts.length - 1];
      if (open && !open.response) open.response = html;
      else prompts.push({ prompt: '', response: html });
    }
  });
  const open = prompts[prompts.length - 1];
  if (pending?.role === 'assistant' && open && !open.response) open.response = liveHtml(pending);
  return prompts;
}

function Welcome({ role, scope }: { role: RoleId; scope: string }) {
  const scoped = scope !== 'All regions';
  const w = builderWelcome(role, scope);
  return (
    <div className="aib-welcome">
      <span className="aib-orb" aria-hidden="true"><Icon name="sparkle" /></span>
      <h3>{w.title}</h3>
      <p>{w.body}</p>
      <ul>
        <li><span aria-hidden="true"><Icon name="layers" /></span><div><b>Builds from real components</b><small>Charts, grids and KPI tiles, checked before they reach the page</small></div></li>
        <li><span aria-hidden="true"><Icon name="lock" /></span><div><b>Your numbers never go to the AI</b><small>It writes the layout; read-only queries supply the data</small></div></li>
        <li><span aria-hidden="true"><Icon name="shield" /></span><div><b>{scoped ? `${scopeName(scope)} sales only` : 'All regions, read only'}</b><small>{scoped ? `Every query is limited to ${scope}, whatever you ask` : 'Every answer uses the same data you see'}</small></div></li>
      </ul>
    </div>
  );
}

function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    const wait = Math.max(0, last.current + ms - performance.now());
    // A cleared value (the answer arrived) shows at once; updates while building are spaced out.
    const t = setTimeout(() => { last.current = performance.now(); setShown(value); }, value === null ? 0 : wait);
    return () => clearTimeout(t);
  }, [value, ms]);
  return shown;
}

export function AiBuilderPanel(p: Props) {
  const assist = useRef<AIAssistViewComponent>(null);
  const [text, setText] = useState('');
  // While an answer streams in, the live card changes many times a second; rebinding the AssistView that often would
  // flicker, so the pending card is refreshed at most every 250 ms.
  const pendingShown = useThrottled(p.pending, 250);
  const prompts = useMemo(() => toPrompts(p.messages, pendingShown, p.canUndo), [p.messages, pendingShown, p.canUndo]);
  const started = p.messages.length > 0 || !!p.pending;

  // The workspace's conversation is the source of truth: show it whenever it changes, newest at the bottom.
  useEffect(() => {
    const a = assist.current;
    if (!a) return;
    a.prompts = prompts;
    a.dataBind();
    const t = setTimeout(() => a.scrollToBottom(), 60);
    return () => clearTimeout(t);
  }, [prompts]);

  const send = (q: string) => {
    const t = q.trim();
    if (t.length < 2 || p.busy) return;
    p.onAsk(t);
    setText('');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(text);
  };

  const onThreadClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('.aib-undo') && p.canUndo) p.onUndo?.();
    if (target.closest('.aib-details')) p.onBuildDetails();
  };

  if (p.collapsed) {
    return (
      <button type="button" className="aib-open" onClick={p.onToggle} aria-label="Open the AI Builder">
        <Icon name="sparkle" />AI Builder
      </button>
    );
  }

  const live = p.pending?.role === 'assistant' ? p.pending.steps ?? [] : [];
  const now = live.find((s) => s.state === 'now');
  // The data scope, in words, for the header's tooltip.
  const scopeNote = p.scope === 'All regions' ? 'Sees every region. Numbers come from read-only queries.' : `Limited to ${p.scope.replace(/ only$/i, '')}: the server adds the limit to every query.`;

  return (
    <aside className="aib" aria-label="AI Builder">
      <div className="aibh">
        <span className="aibh-orb" aria-hidden="true"><Icon name="sparkle" /></span>
        <span className="aibh-title">AI Builder
          <small title={scopeNote}><span className={`aibh-av avatar-${p.role}`} aria-hidden="true">{p.initials}</span>{p.label}<span className="aibh-scope">{p.scope}</span></small>
        </span>
        <span className="x">
          <button type="button" aria-label="Minimise the AI Builder" title="Minimise" onClick={p.onToggle}><Icon name="minus" /></button>
        </span>
      </div>


      <div className="aib-thread" onClick={onThreadClick} aria-busy={p.busy}>
        <AIAssistViewComponent
          ref={assist}
          id="sales-ai-builder"
          cssClass="aib-assist"
          layout="Embedded"
          // The workspace keeps the conversation; the AssistView must not keep its own copy in browser storage.
          conversationStorage="Memory"
          showHeader={false}
          height="100%"
          prompts={prompts}
          enableStreaming={false}
        />
        {!started ? <Welcome role={p.role} scope={p.scope} /> : null}
      </div>

      <div className="aib-composer">
        {p.busy ? (
          <div className="aib-working" aria-live="polite">
            <div className="aib-label"><span className="aib-spin" aria-hidden="true" />AI Builder is working · {now ? now.label.toLowerCase() : 'reading your question'}</div>
          </div>
        ) : p.guide.items.length ? (
          <div className="aib-next">
            <div className="sg-head">{p.guide.label}</div>
            <div className="sg-list">
              {p.guide.items.slice(0, 3).map((x) => (
                <button key={x.id} type="button" className={`sg-item k-${x.kind}`} onClick={() => p.onSuggestion(x)} title={x.hint} aria-label={`${x.text} (${x.hint})`}>
                  <span className="sg-ico" aria-hidden="true"><Icon name={x.icon} /></span>
                  <span className="sg-text">{x.text}</span>
                  <span className="sg-go" aria-hidden="true"><Icon name="chevronRight" /></span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <form className="aib-input" onSubmit={submit}>
          <label className="vh" htmlFor="aib-question">Ask the AI Builder</label>
          <input
            id="aib-question"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={p.busy ? 'Working on your last question…' : 'Ask about your sales data…'}
            maxLength={500}
            disabled={p.busy}
            autoComplete="off"
          />
          <button type="submit" disabled={p.busy || text.trim().length < 2}>Ask</button>
        </form>
      </div>
    </aside>
  );
}

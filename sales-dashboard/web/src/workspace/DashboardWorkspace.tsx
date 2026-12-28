// The dashboard workspace for a signed-in account, laid out as the design canvas draws it: the navy sidebar, a header
// with the dashboard's title, version and actions, the streamed A2UI dashboard, and the AI Builder conversation.
// The "How it was built" view shows the model calls, queries, guard log and A2UI messages of the last build.
// The account's data scope is applied by the server.
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazyPart } from '../a2ui/components/lazy-part';
import { MessageProcessor } from '@a2ui/web_core/v0_9';
import type { SurfaceModel } from '@a2ui/web_core/v0_9';
import type { ReactComponentImplementation } from '@a2ui/react/v0_9';
import { SyncfusionA2UIProvider } from '@syncfusion/ej2-react-a2ui/src/SyncfusionA2UIProvider.js';
import { A2UI_VERSION } from '@sales/a2ui/constants';
import type { GuardEntry } from '@sales/a2ui/component-guard';
import '../a2ui/syncfusion-setup';
import { salesCatalog } from '../a2ui/catalog';
import {
  filterDashboard, generateDashboard, openDashboard, openReferenceDashboard, refreshDashboard, restoreDashboard,
  type ConversationTurn, type DashboardFilters, type DashboardDocument, type IntentResult, type LogEntry, type PlanEvent, type StreamHandlers, type Summary
} from '../api/dashboard-stream';
import type { SignedInAccount } from '../api/session';
import { runChecks, snapshot, type Check, type KpiSet, type Snapshot } from '../diagnostics/render-checks';
import { SiteFooter } from '../shell/SiteFooter';
import { SiteHeader } from '../shell/SiteHeader';
import { AppSidebar, type RecentDashboard, type View } from '../shell/AppSidebar';
import { Icon } from '../shell/Icon';
import { AiBuilderPanel, type BuildStep, type ChatMessage } from './AiBuilderPanel';
import { exportFormatIn, exportMessage, parseExportRequest, planExport } from './export-request';
import { exportGrid, tablePanels, type GridTool } from '../a2ui/grid-export';
import { HomeView } from './HomeView';
import { steps as progressSteps, type BuildProgress } from './build-progress';
import { BuildPlaceholder } from './BuildPlaceholder';
import { BuildDetailsDialog } from './BuildDetailsDialog';
import { builderSuggestions, type LastAction, type Suggestion } from './builder-suggestions';
import { kb, secs, toRecord, type StreamRecord } from './stream-records';
import { SavedView } from './SavedView';
import { BuildLogView } from './BuildLogView';
import { AdoptView } from './AdoptView';
import { DataView } from './DataView';
// The Classic page loads on first visit: it brings the grid code with it.
const ClassicView = lazyPart(() => import('./ClassicView').then((m) => ({ default: m.ClassicView })));
import { loadSession, onSurface, saveSession, type StoredSession } from './session-store';
import { FilterBar, RANGES } from './FilterBar';
import { HistoryView, type VersionNote } from './HistoryView';
import { deleteSavedDashboard, listSavedDashboards, saveDashboard, type SavedDashboard } from '../api/saved-dashboards';
import { layoutSignature, saveStateOf } from './saved-state';
import { homeGreeting } from './role-copy';

type Vp = 'desktop' | 'tablet' | 'phone';
type ModelCall = Extract<LogEntry, { kind: 'model' }>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));


/** Short component names for the AI Builder's "components used" tags, counted. */
const componentTags = (doc: DashboardDocument | null): string[] => {
  if (!doc) return [];
  const counts = new Map<string, number>();
  for (const c of doc.components) {
    if (!c.component.startsWith('Syncfusion') && !['KpiTile'].includes(c.component)) continue;
    const name = c.component.replace(/^Syncfusion/, '').replace('KpiTile', 'KPI tile');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n));
};

const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The panels and tiles on screen for these component ids: a chart's id also finds the panel that holds it. */
function targetsFor(root: HTMLElement | null, ids: string[], doc: DashboardDocument | null): HTMLElement[] {
  if (!root) return [];
  const all = new Set(ids);
  for (const c of (doc?.components ?? []) as { id: string; component: string; child?: string }[]) {
    if (c.component === 'Panel' && c.child && all.has(c.child)) all.add(c.id);
  }
  const found: HTMLElement[] = [];
  for (const id of all) {
    for (const el of root.querySelectorAll<HTMLElement>(`[data-panel-id="${CSS.escape(id)}"], [data-kpi-id="${CSS.escape(id)}"]`)) {
      if (!found.includes(el)) found.push(el);
    }
  }
  return found;
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Brings the first of these elements into view, so the user sees what a change is about to touch. */
function bringIntoView(els: HTMLElement[]) {
  const first = els[0];
  if (!first) return;
  const r = first.getBoundingClientRect();
  if (r.top >= 80 && r.bottom <= window.innerHeight - 40) return;
  first.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
}

/** Removes every "Updating" mark. The marks are a data attribute, not a class: React owns the panels' className. */
function clearMarks(root: HTMLElement | null) {
  for (const el of root?.querySelectorAll<HTMLElement>('[data-mark="updating"]') ?? []) delete el.dataset.mark;
}

/** While a follow-up streams in: marks the panels it is rewriting and scrolls to them. */
function markUpdating(root: HTMLElement | null, ids: string[], doc: DashboardDocument | null, scroll: boolean) {
  const els = targetsFor(root, ids, doc);
  for (const el of els) el.dataset.mark = 'updating';
  if (scroll) bringIntoView(els);
}

/** Once a change lands: spotlights the panels and tiles it touched (scrolled into view), so the eye finds what moved. */
function markChanged(root: HTMLElement | null, ids: string[], doc: DashboardDocument | null = null) {
  if (!root) return;
  clearMarks(root);
  const els = targetsFor(root, ids, doc);
  bringIntoView(els);
  for (const el of els) {
    delete el.dataset.mark;
    void el.offsetWidth;
    el.dataset.mark = 'changed';
    setTimeout(() => { if (el.dataset.mark === 'changed') delete el.dataset.mark; }, 4200);
  }
}

/** While a new dashboard streams in: follows the newest panel or tile down the page and gives it a short arrival glow. */
function followArrival(root: HTMLElement | null, ids: string[], doc: DashboardDocument | null) {
  const els = targetsFor(root, ids, doc);
  const last = els[els.length - 1];
  if (!last) return;
  const r = last.getBoundingClientRect();
  if (r.top < 80 || r.bottom > window.innerHeight - 40) last.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  for (const el of els) {
    if (el.dataset.mark) continue;
    el.dataset.mark = 'arrived';
    setTimeout(() => { if (el.dataset.mark === 'arrived') delete el.dataset.mark; }, 1400);
  }
}

/** How long a streamed message waits after the previous one while a new dashboard is drawn: parts and their data slow
 *  enough to watch, everything else at once. */
function paceFor(m: Record<string, unknown>): number {
  if (m.updateComponents) return 320;
  const path = (m.updateDataModel as { path?: string } | undefined)?.path ?? '';
  return path.startsWith('/data/') ? 380 : 0;
}

/** A queue that runs tasks in order with a gap before each one, and says when it has emptied. */
function pacer() {
  let chain = Promise.resolve();
  return {
    push(task: () => void, gap: number) {
      chain = chain.then(() => (gap ? new Promise<void>((r) => setTimeout(r, gap)) : undefined)).then(task);
    },
    drained: () => chain
  };
}

type Props = {
  account: SignedInAccount;
  onSignOut: () => void;
  /** The server no longer accepts the session (it expired, or the account signed out elsewhere). */
  onSessionEnded: () => void;
};

/** Below this width the AI Builder is a drawer over the dashboard rather than a column beside it (see app.css). */
const BUILDER_DRAWER_QUERY = '(max-width: 1180px)';

export function DashboardWorkspace({ account, onSignOut, onSessionEnded }: Props) {
  /** Render diagnostics are a developer tool: only the Developer account sees them. */
  const showDiagnostics = account.role === 'developer';
  const processor = useMemo(() => new MessageProcessor([salesCatalog], (a) => console.info('action', a)), []);
  const [surface, setSurface] = useState<SurfaceModel<ReactComponentImplementation> | null>(null);
  const [guardLog, setGuardLog] = useState<GuardEntry[]>([]);
  const [queryLog, setQueryLog] = useState<LogEntry[]>([]);
  const [modelCalls, setModelCalls] = useState<ModelCall[]>([]);
  const [planIssues, setPlanIssues] = useState<string[]>([]);
  /** Every A2UI message of the current build, as received. */
  const [records, setRecords] = useState<StreamRecord[]>([]);
  /** True while a follow-up edit streams in: its updates spotlight the panels they rewrite. */
  const editingRef = useRef(false);
  const editScrolledRef = useRef(false);
  /** A new dashboard is streaming in and the page follows each part as it lands, until the user scrolls themself. */
  const followRef = useRef(false);
  const stopFollowRef = useRef<(() => void) | null>(null);
  /** The components streamed in this build, as JSON, to find which ones a data update fills. */
  const streamedRef = useRef(new Map<string, string>());
  /** The streamed components as a document, so a chart's id finds the panel that holds it before the build ends. */
  const streamedDoc = () => ({ components: [...streamedRef.current.values()].map((j) => JSON.parse(j)) }) as unknown as DashboardDocument;
  /** Stops following and removes the listeners that watch for the user's own scrolling. */
  const endFollow = () => {
    followRef.current = false;
    const stop = stopFollowRef.current;
    if (stop) for (const t of ['wheel', 'touchmove', 'keydown']) window.removeEventListener(t, stop);
    stopFollowRef.current = null;
  };
  /** When the current build started (performance.now()), for message and step times. */
  const startRef = useRef(performance.now());
  /** Progress of the current build, shown as steps in the AI Builder chat; cleared a few seconds after it finishes. */
  const [progress, setProgress] = useState<BuildProgress | null>(null);
  const buildIdRef = useRef(0);
  /** A new dashboard is being designed: the placeholder layout shows instead of the old dashboard. */
  const [assembling, setAssembling] = useState(false);
  /** The "How this dashboard was built" dialog is open. */
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [lastAction, setLastAction] = useState<LastAction>('none');
  const [lastChanged, setLastChanged] = useState<string[]>([]);
  const [filterLabel, setFilterLabel] = useState<string | undefined>(undefined);
  /** A build has started and no message of it has arrived yet: the chat shows no messages for it rather than the previous build's. */
  const [freshBuild, setFreshBuild] = useState(false);
  const freshRef = useRef(false);
  /** The title the AI gave the dashboard it is writing. */
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  /** Every surface the page holds, by id; the previous dashboard stays until a new one has been built. */
  const surfacesRef = useRef(new Map<string, SurfaceModel<ReactComponentImplementation>>());
  /** During a build, a new surface does not replace the old one until the build succeeds. */
  const keepPrevious = useRef(false);
  const previousSurface = useRef<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [vp, setVp] = useState<Vp>('desktop');
  const [busy, setBusy] = useState(true);
  const [stage, setStage] = useState<string | null>(null);
  const [intent, setIntent] = useState<IntentResult | null>(null);
  /** The dashboard on screen, as the server last streamed it. Follow-ups, refreshes and undo all start from it. */
  const [doc, setDoc] = useState<DashboardDocument | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  /** Every version of the dashboard on screen, and which one is showing. A new dashboard starts a new list. */
  const [versions, setVersions] = useState<{ list: DashboardDocument[]; index: number }>({ list: [], index: 0 });
  const versionsRef = useRef(versions);
  versionsRef.current = versions;
  /** What the last follow-up or undo changed. */
  const [change, setChange] = useState<PlanEvent | null>(null);
  /** The unmodified reference dashboard is on screen: the render checks are written against it. */
  const [reference, setReference] = useState(true);
  const [history, setHistory] = useState<ConversationTurn[]>([]);
  // The Developer starts on the reference dashboard, where the render checks run; the other accounts start on Home.
  const [view, setView] = useState<View>(account.role === 'developer' ? 'dashboard' : 'home');
  const [chat, setChat] = useState<ChatMessage[]>([]);
  // Narrow screens open the AI Builder as a drawer over the dashboard, so it starts closed there.
  const [builderCollapsed, setBuilderCollapsed] = useState(() => typeof window !== 'undefined' && window.matchMedia(BUILDER_DRAWER_QUERY).matches);
  // Crossing the breakpoint resets it: open beside the dashboard on wide screens, a closed drawer on narrow ones.
  useEffect(() => {
    const query = window.matchMedia(BUILDER_DRAWER_QUERY);
    const follow = (e: MediaQueryListEvent) => setBuilderCollapsed(e.matches);
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, []);
  /** Dashboards built in this session, newest first, for the sidebar. */
  // What this account had open before a reload: its Recent list now, its dashboard and versions when resumed.
  const [stored, setStored] = useState<StoredSession | null>(() => loadSession(account.email));
  const [recent, setRecent] = useState<RecentDashboard[]>(() => stored?.recent ?? []);
  /** Who asked for each version of the dashboard, when, and what it changed; parallel to `versions.list`. */
  const [notes, setNotes] = useState<VersionNote[]>([]);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  /** The account's saved dashboards, to tell whether the one on screen is saved. */
  const [savedList, setSavedList] = useState<SavedDashboard[]>([]);
  /** The saved copy the dashboard on screen came from, or was last saved as. */
  const [savedId, setSavedId] = useState<string | null>(null);
  /** What this page last saved, by saved id: the server's stored copy can differ slightly after its checks. */
  const [savedAs, setSavedAs] = useState<Record<string, string>>({});
  const [savedRevision, setSavedRevision] = useState(0);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  // The saved dashboards (for the sidebar count and the Save button), loaded once, after each save, and on coming back
  // to the dashboard, since one may have been deleted on the Saved page.
  useEffect(() => {
    let live = true;
    void listSavedDashboards().then((list) => { if (live && list) { setSavedCount(list.mine.length); setSavedList(list.mine); } });
    return () => { live = false; };
  }, [savedRevision, view === 'dashboard']);
  const askedRef = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const surfaceIdRef = useRef<string | null>(null);
  /** Data updates processed for the weekly chart's rows; the render checks use it to see that a refresh arrived. */
  const trendUpdates = useRef(0);
  const snap = (root: HTMLElement) => snapshot(root, trendUpdates.current);
  const abortRef = useRef<AbortController | null>(null);
  const firstSnap = useRef<Snapshot | undefined>(undefined);
  const lastSnap = useRef<Snapshot | undefined>(undefined);
  const guardRef = useRef<GuardEntry[]>([]);
  const kpisRef = useRef<KpiSet | undefined>(undefined);

  const recheck = () => {
    if (rootRef.current && surfaceIdRef.current && reference) {
      setChecks(runChecks(rootRef.current, guardRef.current, kpisRef.current, firstSnap.current, lastSnap.current));
    }
  };

  // The layout checks measure the panels, so run them again whenever the dashboard comes back on screen.
  useEffect(() => {
    if (view !== 'dashboard' || !reference || busy) return;
    const t = window.setTimeout(recheck, 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, reference, busy]);

  /** Every A2UI message goes straight to the renderer; a new surface replaces the previous one. Logs go to the side panel. */
  const handlers = (): StreamHandlers => ({
    onA2ui: (m) => {
      const created = m.createSurface as { surfaceId: string } | undefined;
      if (created && surfaceIdRef.current && surfaceIdRef.current !== created.surfaceId) {
        if (keepPrevious.current) previousSurface.current = surfaceIdRef.current;
        else processor.processMessages([{ version: A2UI_VERSION, deleteSurface: { surfaceId: surfaceIdRef.current } } as never]);
      }
      if (created) { surfaceIdRef.current = created.surfaceId; setAssembling(false); }
      processor.processMessages([m as never]);
      const updated = m.updateComponents as { components?: { id: string }[] } | undefined;
      if (editingRef.current && updated?.components?.length) {
        const ids = updated.components.map((c) => c.id);
        const scroll = !editScrolledRef.current;
        editScrolledRef.current = true;
        requestAnimationFrame(() => markUpdating(rootRef.current, ids, docRef.current, scroll));
      } else if (followRef.current && updated?.components?.length) {
        const ids = updated.components.map((c) => c.id);
        for (const c of updated.components) streamedRef.current.set(c.id, JSON.stringify(c));
        // Two frames: the renderer mounts the new panels on the next frame, then they can be measured.
        requestAnimationFrame(() => requestAnimationFrame(() => { if (followRef.current) followArrival(rootRef.current, ids, streamedDoc()); }));
      }
      const at = Math.round(performance.now() - startRef.current);
      if (freshRef.current) {
        freshRef.current = false;
        setFreshBuild(false);
        setRecords([toRecord(m, 1, at)]);
        setQueryLog([]);
      } else setRecords((x) => [...x, toRecord(m, x.length + 1, at)]);
      const u = m.updateDataModel as { path: string; value: unknown } | undefined;
      // Data lands panel by panel after the layout: follow each panel as its numbers arrive.
      if (followRef.current && u?.path?.startsWith('/data/')) {
        const filled = [...streamedRef.current].filter(([, json]) => json.includes(`"${u.path}`)).map(([id]) => id);
        if (filled.length) requestAnimationFrame(() => requestAnimationFrame(() => { if (followRef.current) followArrival(rootRef.current, filled, streamedDoc()); }));
      }
      if (u?.path === '/data/kpis') kpisRef.current = u.value as KpiSet;
      if (u?.path === '/data/trend') trendUpdates.current += 1;
    },
    onLog: (e) => {
      if (e.kind === 'guard') { guardRef.current = [...guardRef.current, e.entry]; setGuardLog(guardRef.current); }
      else if (e.kind === 'model') setModelCalls((x) => [...x, e]);
      else if (e.kind === 'plan_issue') setPlanIssues((x) => [...x, e.message]);
      else setQueryLog((x) => [...x, e]);
    },
    onStatus: (s) => setStage(s.stage),
    onIntent: setIntent,
    onPlan: (p) => {
      setDoc(p.document);
      setChange(null);
      setVersions({ list: [p.document], index: 0 });
      setNotes([{ ask: p.document.title, at: Date.now(), changed: [], mode: 'create' }]);
    },
    onDone: setSummary,
    onError: setError,
    onSignedOut: onSessionEnded
  });

  /** Clears the side panel for a new build. `keepBuild` keeps the model calls and guard log (data-only refresh). */
  const reset = (keepBuild: boolean) => {
    setError(null);
    setSummary(null);
    setQueryLog([]);
    setRecords([]);
    startRef.current = performance.now();
    if (!keepBuild) {
      setModelCalls([]);
      setPlanIssues([]);
      guardRef.current = [];
      setGuardLog([]);
      setChecks([]);
    }
  };

  useEffect(() => {
    const created = processor.onSurfaceCreated((s) => {
      surfacesRef.current.set(s.id, s as SurfaceModel<ReactComponentImplementation>);
      setSurface(s as SurfaceModel<ReactComponentImplementation>);
    });
    const deleted = processor.onSurfaceDeleted((id) => {
      surfacesRef.current.delete(id);
      setSurface((cur) => (cur?.id === id ? null : cur));
    });
    let live = true;
    // Home needs no dashboard: the reference one loads when the Dashboard view first opens (charts measure their box,
    // so they're drawn while visible).
    if (view !== 'dashboard') setBusy(false);
    else (async () => {
      await openReferenceDashboard('all', handlers());
      await wait(1400);
      if (!live || !rootRef.current) return;
      firstSnap.current = snap(rootRef.current);
      recheck();
      setBusy(false);
    })();
    return () => { live = false; created.unsubscribe(); deleted.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processor]);

  // Re-run the checks after the surface changes width, so the layout check covers tablet and phone too.
  useEffect(() => {
    if (busy) return;
    const t = setTimeout(recheck, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vp]);

  /**
   * Downloads the dashboard's table for a request typed into the AI Builder, through the same Excel or CSV export as the
   * panel's buttons, and only where the panel offers that button. Waits briefly for a table whose code is still loading.
   */
  const downloadFromBuilder = async (q: string, format: GridTool, routerMs?: number) => {
    const settled = () => rootRef.current && !rootRef.current.querySelector('.a2-loading');
    for (let waited = 0; surfaceIdRef.current && !settled() && waited < 2000; waited += 150) {
      await new Promise((r) => setTimeout(r, 150));
    }
    const panels = tablePanels(rootRef.current);
    const plan = planExport(panels, format, q, Boolean(surfaceIdRef.current));
    let message = exportMessage(plan, account.label);
    let downloaded = false;
    if (plan.kind === 'download') {
      downloaded = exportGrid(panels[plan.index].body, format, plan.table.title);
      if (!downloaded) message = { text: 'The table is still loading. Ask again in a moment.', suggestions: [] };
    }
    const steps: BuildStep[] = [
      ...(routerMs !== undefined ? [{ label: 'Understood your question', ms: routerMs, state: 'done' as const }] : []),
      ...(downloaded ? [{ label: routerMs !== undefined ? 'Downloaded in the browser' : 'Downloaded in the browser · no AI call', state: 'done' as const }] : [])
    ];
    setChat((c) => [...c, { role: 'assistant', text: message.text, steps: steps.length ? steps : undefined, download: true }]);
    setLastAction('export');
    if (message.suggestions.length) setIntent({ type: 'export', action: 'new', intent: '', reply: message.text, suggestions: message.suggestions });
  };

  /** Sends the question to the server, which asks the model for a layout, checks it, runs the queries and streams the result. */
  const ask = async (text: string) => {
    const q = text.trim();
    if (q.length < 2 || busy) return;
    // A download acts on the table on screen: no AI call, and the dashboard stays as it is.
    const download = parseExportRequest(q);
    if (download) {
      setChat((c) => [...c, { role: 'user', text: q }]);
      await downloadFromBuilder(q, download.format);
      return;
    }
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setBusy(true);
    setChat((c) => [...c, { role: 'user', text: q }]);
    startRef.current = performance.now();
    const buildId = ++buildIdRef.current;
    const now = () => Math.round(performance.now() - startRef.current);
    const track = (f: (b: BuildProgress) => BuildProgress) => setProgress((b) => (b && buildIdRef.current === buildId ? f(b) : b));
    setProgress({ action: 'new', queries: { done: 0, total: 0, failed: 0 } });
    editingRef.current = false;
    freshRef.current = true;
    setFreshBuild(true);
    setDraftTitle(null);
    keepPrevious.current = true;
    previousSurface.current = null;
    if (!surface) setAssembling(true);
    // The AI Builder stays in view while a dashboard builds; the message stream opens only when asked for.
    setIntent(null);
    setStage('intent');
    setError(null);
    setModelCalls([]);
    setPlanIssues([]);
    let result: IntentResult | null = null;
    let applied: PlanEvent | null = null;
    let done: Summary | null = null;
    let failure: string | null = null;
    const calls: ModelCall[] = [];
    let removed = 0;
    // The current dashboard and its logs stay until a new dashboard or a change arrives: an answer in words replaces nothing.
    // A new dashboard is drawn at a pace the eye can follow: each part waits a moment after the one before it.
    const paced = pacer();
    const base = handlers();
    const show = (m: Parameters<NonNullable<StreamHandlers['onA2ui']>>[0]) => base.onA2ui?.(m);
    let pace = false;
    await generateDashboard(q, history, doc, {
      ...base,
      // Once pacing starts every later message joins the queue too, so nothing overtakes a part still waiting.
      onA2ui: (m) => (pace ? paced.push(() => show(m), paceFor(m as Record<string, unknown>)) : show(m)),
      onIntent: (i) => {
        result = i;
        setIntent(i);
        if (i.type !== 'dashboard') { setProgress(null); setAssembling(false); return; }
        const action = doc && i.action === 'edit' ? 'edit' : 'new';
        editingRef.current = action === 'edit';
        editScrolledRef.current = false;
        track((b) => ({ ...b, action, understood: now() }));
        if (action === 'new') {
          pace = !reducedMotion();
          setAssembling(true);
          // The user takes over the moment they scroll: the page stops following.
          endFollow();
          streamedRef.current.clear();
          followRef.current = true;
          const stop = () => endFollow();
          stopFollowRef.current = stop;
          for (const t of ['wheel', 'touchmove', 'keydown']) window.addEventListener(t, stop, { passive: true });
        }
      },
      onDraft: (d) => {
        if (d.title) setDraftTitle(d.title);
        track((b) => ({ ...b, drafted: d.components, queries: { ...b.queries, total: Math.max(b.queries.total, d.queries) } }));
      },
      onLog: (e) => {
        if (e.kind === 'model') calls.push(e);
        if (e.kind === 'guard' && e.entry.dropped) removed += 1;
        if (e.kind === 'query' || e.kind === 'query_failed') {
          track((b) => ({ ...b, queries: { ...b.queries, done: b.queries.done + 1, failed: b.queries.failed + (e.kind === 'query_failed' ? 1 : 0) } }));
        }
        handlers().onLog?.(e);
      },
      onDone: (d) => {
        done = d;
        setSummary(d);
        track((b) => ({ ...b, ready: now(), components: b.components && { ...b.components, removed } }));
      },
      onError: (m) => { failure = m; setError(m); track((b) => ({ ...b, failed: true })); setAssembling(false); },
      onPlan: (p) => {
        applied = p;
        guardRef.current = [];
        setGuardLog([]);
        setChecks([]);
        setSummary(null);
        const nothingChanged = p.mode === 'edit' && p.changed && !p.changed.components.length && !p.changed.queries.length;
        if (nothingChanged) { setChange(p); setProgress(null); return; }
        // Counted like the AI Builder's "components used": the charts, grids and tiles, not the layout around them.
        const count = p.mode === 'edit' && p.changed ? p.changed.components.length
          : p.document.components.filter((c) => c.component.startsWith('Syncfusion') || c.component === 'KpiTile').length;
        // Queries of a new dashboard may have finished already: they start while the AI is still writing.
        track((b) => ({ ...b, laidOut: now(), components: { at: now(), count, removed }, queries: { ...b.queries, total: p.mode === 'edit' && p.changed ? p.changed.queries.length : p.document.queries.length } }));
        // The new dashboard is in: the one it replaces can go.
        if (p.mode === 'create' && previousSurface.current) {
          processor.processMessages([{ version: A2UI_VERSION, deleteSurface: { surfaceId: previousSurface.current } } as never]);
          previousSurface.current = null;
        }
        setReference(false);
        setDoc(p.document);
        if (p.mode === 'edit') {
          setChange(p);
          setVersions((v) => ({ list: [...v.list.slice(0, v.index + 1), p.document], index: v.index + 1 }));
          setNotes((n) => [...n.slice(0, versionsRef.current.index + 1), { ask: q, at: Date.now(), changed: p.changed?.components ?? [], mode: 'edit' }]);
        } else {
          setChange(null);
          setSavedId(null);
          setVersions({ list: [p.document], index: 0 });
          setNotes([{ ask: q, at: Date.now(), changed: [], mode: 'create' }]);
        }
      }
    }, abort.signal);
    const r = result as IntentResult | null;
    const p = applied as PlanEvent | null;
    const d = done as Summary | null;
    const ms = (agent: 'intent' | 'dashboard') => calls.filter((c) => c.agent === agent).reduce((t, c) => t + c.ms, 0) || undefined;
    if (failure) {
      setLastAction('failed');
      setChat((c) => [...c, { role: 'assistant', text: failure as string, failed: true }]);
    } else if (r && r.type === 'export') {
      // A download request in words the browser didn't recognise; the AI only classified it.
      await downloadFromBuilder(q, exportFormatIn(q) ?? 'excel', ms('intent'));
    } else if (r && (r.type !== 'dashboard' || !p)) {
      setLastAction('answer');
      setChat((c) => [...c, { role: 'assistant', text: r.reply }]);
    } else if (r && p) {
      const nothing = p.mode === 'edit' && p.changed && !p.changed.components.length && !p.changed.queries.length;
      setLastAction(p.mode === 'create' ? 'new' : nothing ? 'nochange' : 'edit');
      setLastChanged(p.changed?.components ?? []);
      const steps: BuildStep[] = [
        { label: 'Understood your question', ms: ms('intent'), state: 'done' },
        { label: p.mode === 'edit' ? (nothing ? 'Nothing needed to change' : `Changed ${plural(p.changed?.components.length ?? 0, 'component')}`) : `Picked ${plural(componentTags(p.document).reduce((t, x) => t + (Number(x.split('×')[1]) || 1), 0), 'component')}`, ms: ms('dashboard'), state: 'done' },
        { label: removed ? `Validated, ${removed} removed` : 'Validated, none removed', state: 'done' },
        ...(d && d.queries ? [{ label: `Ran ${plural(d.queries - d.failed, 'read-only query', 'read-only queries')}${d.failed ? `, ${d.failed} failed` : ''}`, ms: d.ms, state: (d.failed ? 'failed' : 'done') as BuildStep['state'] }] : [])
      ];
      setChat((c) => [...c, {
        role: 'assistant', text: r.reply, steps,
        components: p.mode === 'create' ? componentTags(p.document) : undefined,
        version: p.mode === 'edit' && !nothing ? versionsRef.current.index + 1 : undefined
      }]);
      if (p.mode === 'create') remember(p.document, q);
      else setRecent((list) => list.map((x) => (x.surfaceId === p.document.surfaceId ? { ...x, title: p.document.title, document: p.document } : x)));
    }
    askedRef.current = p ? q : askedRef.current;
    if (r?.type === 'dashboard' && p) {
      const turn: ConversationTurn = { question: q, intent: r.intent, action: p.mode === 'edit' ? 'edit' : 'new' };
      setHistory((h) => (p.mode === 'edit' ? [...h, turn].slice(-3) : [turn]));
      if (p.changed) setTimeout(() => markChanged(rootRef.current, p.changed!.components, docRef.current), 250);
    }
    // A build that failed after its preview had started: the dashboard that was on screen comes back.
    keepPrevious.current = false;
    if (previousSurface.current) {
      const back = surfacesRef.current.get(previousSurface.current);
      const preview = surfaceIdRef.current;
      if (preview && preview !== previousSurface.current && surfacesRef.current.has(preview)) {
        processor.processMessages([{ version: A2UI_VERSION, deleteSurface: { surfaceId: preview } } as never]);
      }
      surfaceIdRef.current = previousSurface.current;
      previousSurface.current = null;
      if (back) setSurface(back);
    }
    freshRef.current = false;
    setFreshBuild(false);
    await paced.drained();
    setStage(null);
    setBusy(false);
    setAssembling(false);
    // A follow-up that ended without a change (failed, or answered in words) clears its "Updating" marks.
    editingRef.current = false;
    // A followed new dashboard returns to its top once complete, so the whole layout can be read from the start.
    if (followRef.current && !failure) {
      setTimeout(() => rootRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }), 2500);
    }
    endFollow();
    const answered = result as IntentResult | null;
    if (!answered || answered.type !== 'dashboard' || failure) clearMarks(rootRef.current);
    // The tracker stays a moment so the finished times can be read, then gives the space back to the dashboard.
    setTimeout(() => { if (buildIdRef.current === buildId) setProgress(null); }, failure ? 6000 : 5000);
  };

  /** Sends the current build's messages to the page again, at a pace the eye can follow. */
  const replay = async () => {
    const list = records;
    if (!list.length || busy) return;
    setBusy(true);
    try {
      // A full build starts by opening its surface, so it replays from an empty page; a change replays onto the page as it is.
      const rebuild = list[0].kind === 'createSurface';
      if (rebuild && surfaceIdRef.current) processor.processMessages([{ version: A2UI_VERSION, deleteSurface: { surfaceId: surfaceIdRef.current } } as never]);
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        await wait(i ? Math.min(900, Math.max(450, r.at - list[i - 1].at)) : 500);
        processor.processMessages([r.message as never]);
      }
      await wait(900);
    } catch (e) {
      console.error('replay stopped', e);
    } finally {
      setBusy(false);
    }
  };

  /** A period, region or channel picked in the filter bar: a new version with the same layout, and no AI call. */
  const applyFilter = async (f: DashboardFilters) => {
    if (!doc || busy) return;
    setBusy(true);
    reset(false);
    const label = f.range ? `Period: ${RANGES.find((r) => r.value === f.range)?.label}`
      : f.region !== undefined ? `Region: ${f.region ?? 'All regions'}` : `Channel: ${f.channel ?? 'All channels'}`;
    setLastAction('filter');
    setFilterLabel(label.replace(/^[^:]+: /, ''));
    let applied: PlanEvent | null = null;
    await filterDashboard(doc, f, {
      ...handlers(),
      onPlan: (p) => {
        applied = p;
        if (p.document.revision === doc.revision) return;
        setDoc(p.document);
        setChange(p);
        setVersions((v) => ({ list: [...v.list.slice(0, v.index + 1), p.document], index: v.index + 1 }));
        setNotes((n) => [...n.slice(0, versionsRef.current.index + 1), { ask: `${label} (filter)`, at: Date.now(), changed: p.changed?.components ?? [], mode: 'edit' }]);
      }
    });
    const p = applied as PlanEvent | null;
    if (p?.changed?.components.length) setTimeout(() => markChanged(rootRef.current, p.changed!.components, docRef.current), 250);
    setBusy(false);
  };

  /** Undo and redo: the server sends only what differs between the version on screen and the one asked for. */
  const goToVersion = async (index: number) => {
    const target = versions.list[index];
    if (!doc || !target || busy) return;
    setBusy(true);
    reset(false);
    setLastAction('restore');
    let restored: PlanEvent | null = null;
    await restoreDashboard(doc, target, {
      ...handlers(),
      onPlan: (p) => {
        restored = p;
        setDoc(p.document);
        setChange(p);
        setVersions((v) => ({ ...v, index }));
      }
    });
    const p = restored as PlanEvent | null;
    if (p?.changed) setTimeout(() => markChanged(rootRef.current, p.changed!.components, docRef.current), 250);
    setBusy(false);
  };

  /**
   * Adds a dashboard to the sidebar's Recent list, newest first. A reopened dashboard comes back on a new surface, so
   * it also replaces the entry it was opened from (`replaces`) instead of listing the same dashboard twice.
   */
  const remember = (d: DashboardDocument, q: string, replaces?: string) =>
    setRecent((list) => [{ surfaceId: d.surfaceId, title: d.title, question: q, parts: componentTags(d).reduce((t, x) => t + (Number(x.split('×')[1]) || 1), 0), at: Date.now(), document: d },
      ...list.filter((x) => x.surfaceId !== d.surfaceId && x.surfaceId !== replaces)].slice(0, 6));

  /**
   * Opens a dashboard again (a saved one, or an earlier one from this session): the same layout on a new surface,
   * with fresh data. The AI is not called.
   */
  const reopen = async (d: DashboardDocument, q: string, unsupportedPart = false) => {
    if (busy) return;
    setView(unsupportedPart ? 'build' : 'dashboard');
    setBusy(true);
    reset(false);
    setSavedId(null);
    setChat([]);
    setLastAction('opened');
    setHistory([]);
    setIntent(null);
    let opened: DashboardDocument | null = null;
    await openDashboard(d, unsupportedPart, {
      ...handlers(),
      onPlan: (p) => {
        opened = p.document;
        setReference(false);
        setDoc(p.document);
        setChange(null);
        setVersions({ list: [p.document], index: 0 });
        setNotes([{ ask: q || p.document.title, at: Date.now(), changed: [], mode: 'create' }]);
      }
    });
    const o = opened as DashboardDocument | null;
    if (o) {
      askedRef.current = q || null;
      remember(o, q, d.surfaceId);
    }
    setBusy(false);
    return o;
  };

  /** Picks up where this account left off before a reload: the same version on screen, with its history. */
  const resume = async () => {
    const s = stored;
    if (!s?.versions.list.length) return;
    setStored(null);
    const opened = await reopen(s.versions.list[s.versions.index], s.asked ?? '');
    if (!opened) return;
    setVersions({ list: onSurface(s.versions.list, opened.surfaceId), index: s.versions.index });
    setNotes(s.notes);
  };

  // Keeps this account's session in the browser, so a reload can resume it (layouts and queries only).
  useEffect(() => {
    // The untouched reference dashboard isn't worth resuming; once a follow-up changes it, it is.
    if (!versions.list.length || (reference && versions.list.length < 2)) {
      if (recent.length) saveSession(account.email, { versions: stored?.versions ?? { list: [], index: 0 }, notes: stored?.notes ?? [], recent, asked: stored?.asked ?? null });
      return;
    }
    saveSession(account.email, { versions, notes, recent, asked: askedRef.current });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versions, notes, recent, reference]);

  const openRecent = (r: RecentDashboard) => {
    if (r.surfaceId === doc?.surfaceId) setView('dashboard');
    else void reopen(r.document, r.question);
  };

  const openSaved = async (d: SavedDashboard) => {
    // A dashboard shared by another account isn't yours to update: saving it makes your own copy.
    const opened = await reopen(d.document, d.question);
    if (opened) setSavedId(d.owner ? null : d.id);
  };

  const saveState = saveStateOf(doc, savedList, savedId, savedAs);
  // Greeting by the viewer's own clock, worded for the signed-in role and its data scope.
  const welcome = homeGreeting(account.role, account.label, new Date().getHours(), undefined, account.scope);

  /** Saves the dashboard on screen, or updates the saved copy it came from. It then shows as saved until it changes. */
  const save = async () => {
    if (!doc || saveState.kind === 'saved') return;
    const result = await saveDashboard(doc, askedRef.current ?? '', versions.list.length, saveState.kind === 'changed' ? saveState.id : undefined);
    if (typeof result === 'string') { setSaveNote(result); return; }
    setSavedId(result.id);
    setSavedAs((m) => ({ ...m, [result.id]: layoutSignature(doc) }));
    setSavedList((list) => [result, ...list.filter((x) => x.id !== result.id)]);
    setSaveNote(saveState.kind === 'changed' ? 'Changes saved to Saved dashboards' : 'Saved to Saved dashboards');
    setSavedRevision((n) => n + 1);
    setTimeout(() => setSaveNote(null), 3000);
  };

  /** Takes the dashboard on screen out of Saved dashboards; the dashboard itself stays open, now unsaved. */
  const unsave = async () => {
    if (saveState.kind !== 'saved') return;
    const id = saveState.id;
    if (!(await deleteSavedDashboard(id))) { setSaveNote('The dashboard could not be removed from Saved dashboards.'); return; }
    setSavedId(null);
    setSavedAs((m) => { const { [id]: _removed, ...rest } = m; return rest; });
    setSavedList((list) => list.filter((x) => x.id !== id));
    setSaveNote('Removed from Saved dashboards');
    setSavedRevision((n) => n + 1);
    setTimeout(() => setSaveNote(null), 3000);
  };

  /** Starts over on Home with an empty conversation. */
  const newDashboard = () => {
    setLastAction('none');
    setChat([]);
    setHistory([]);
    askedRef.current = null;
    setView('home');
  };

  /** Opens a view. The Dashboard view loads the reference dashboard the first time, if nothing has been built yet. */
  const openView = (v: View) => {
    setView(v);
    if (v === 'dashboard' && !surface && !busy) void showReference();
  };

  /** A question from Home: the dashboard view opens first, so the new dashboard draws while visible. */
  const askFromHome = (q: string) => {
    setView('dashboard');
    void ask(q);
  };

  /** Streams the dashboard's queries again: the same layout with fresh data, in the account's own scope. */
  const refreshData = async () => {
    if (!rootRef.current) return;
    setBusy(true);
    const before = snap(rootRef.current);
    reset(true);
    if (doc && !reference) await refreshDashboard(doc, handlers());
    else await openReferenceDashboard('data', handlers());
    await wait(1200);
    if (!rootRef.current) return;
    firstSnap.current = before;
    lastSnap.current = snap(rootRef.current);
    recheck();
    setBusy(false);
  };

  /** Back to the reference dashboard, which the render checks are written against. */
  const showReference = async () => {
    setBusy(true);
    setReference(true);
    setLastAction('none');
    setIntent(null);
    setHistory([]);
    reset(false);
    await openReferenceDashboard('all', handlers());
    await wait(1400);
    if (rootRef.current) {
      firstSnap.current = snap(rootRef.current);
      lastSnap.current = undefined;
      setChecks(runChecks(rootRef.current, guardRef.current, kpisRef.current, firstSnap.current, undefined));
    }
    setBusy(false);
  };

  const passed = checks.filter((c) => c.status === 'pass').length;
  const totals = modelCalls.reduce((t, c) => ({ ms: t.ms + c.ms, input: t.input + c.usage.prompt, output: t.output + c.usage.completion }), { ms: 0, input: 0, output: 0 });
  const canUndo = versions.index > 0;
  const canRedo = versions.index < versions.list.length - 1;
  // The answer being built, drawn in the chat: the real build steps with their times, and the newest A2UI messages.
  const pending: ChatMessage | null = busy && stage ? {
    role: 'assistant',
    text: intent?.reply || (stage === 'intent' ? 'Reading your question…' : 'Working on it…'),
    title: draftTitle ?? undefined,
    steps: progress ? progressSteps(progress).map((x) => ({ label: x.label, detail: x.detail, state: x.state })) : [{ label: 'Understood', detail: 'Reading question', state: 'now' }],
    feed: freshBuild ? [] : records.slice(-4).map((r) => ({ n: r.n, kind: r.kind, label: r.label }))
  } : null;
  // Next questions for this account, this dashboard and what just happened.
  /** The previous dashboard is still on screen while the AI works out the next one: dim it until the first new part arrives. */
  const stale = !!progress && !progress.ready && !progress.failed && progress.drafted === undefined && progress.laidOut === undefined && !!doc && !assembling;
  const guide = builderSuggestions({
    role: account.role, roleLabel: account.label, scope: account.scope, canDownload: account.grid.export,
    doc, reference, last: lastAction, changedIds: lastChanged, intentType: intent?.type,
    modelSuggestions: intent?.suggestions ?? [], asked: chat.filter((m) => m.role === 'user').map((m) => m.text),
    lastQuestion: [...chat].reverse().find((m) => m.role === 'user')?.text, filterLabel
  });
  const onSuggestion = (x: Suggestion) => {
    if (x.action.type === 'filter') void applyFilter(x.action.filters);
    else if (x.action.type === 'details') setDetailsOpen(true);
    else if (x.action.type === 'unsupported-part') { if (doc) void reopen(doc, askedRef.current ?? doc.title, true); }
    else void ask(x.text);
  };
  const title = busy && draftTitle ? draftTitle : doc && !reference ? doc.title : busy && stage && !doc ? 'New dashboard' : 'Sales last quarter';
  // The request behind the version on screen (each version keeps its own), not just the last thing asked this session.
  const noteAsk = notes[versions.index]?.ask;
  const versionAsk = noteAsk && noteAsk !== doc?.title ? noteAsk : askedRef.current;
  const subtitle = busy && stage && chat.length && chat[chat.length - 1].role === 'user' ? <>Building from your request: “{(chat[chat.length - 1] as { text: string }).text}”</> : versionAsk && !reference ? <>Generated from your request: “{versionAsk}”</> : <>Reference dashboard · ask the AI Builder for a different view</>;

  return (
    <div className="frame workspace-frame">
    <SiteHeader account={account} onSignOut={onSignOut} />
    <div className="shell">
      <AppSidebar view={view} onView={openView} recent={recent} currentSurfaceId={doc?.surfaceId ?? null} busy={busy} savedCount={savedCount} onOpenRecent={openRecent} />


      <div className="wrap">
        {view === 'home' ? (
          <header className="hd">
            <div className="grow">
              <h1>{welcome.title}</h1>
              <p>{welcome.body}</p>
            </div>
            <span className="live"><i />{welcome.pill}</span>
          </header>
        ) : view === 'adopt' || view === 'data' || view === 'classic' ? (
          <header className="hd">
            <span className="hico" aria-hidden="true"><Icon name={view === 'adopt' ? 'sparkle' : 'grid'} /></span>
            <div className="grow">
              <h1>{view === 'data' ? 'Connected data' : view === 'classic' ? 'Classic page' : 'Add A2UI to your app'}</h1>
              <p>{view === 'classic' ? 'The same sales data on a page built by hand, for comparison: fixed queries, fixed layout, no AI.' : view === 'data' ? 'The sales database the dashboards read: read only, queried only through typed tools, and never sent to the AI.' : 'Keep the Syncfusion pages you already ship. Add one provider, and the agent can build new screens from the same components.'}</p>
            </div>
          </header>
        ) : view === 'saved' || view === 'history' ? (
          <header className="hd">
            <span className="hico" aria-hidden="true"><Icon name={view === 'saved' ? 'bookmark' : 'history'} /></span>
            <div className="grow">
              <h1>{view === 'saved' ? 'Saved dashboards' : 'Dashboard history'}</h1>
              <p>{view === 'saved' ? 'Opening one re-runs its queries for fresh numbers. The AI isn\'t called.' : `${doc ? doc.title : 'No dashboard yet'} · each follow-up makes a new version; only the parts it touched change`}</p>
            </div>
            {view === 'saved'
              ? <button type="button" className="btn pri" onClick={newDashboard}><Icon name="plus" />New dashboard</button>
              : <button type="button" className="btn" onClick={() => openView('dashboard')}>Back to dashboard</button>}
          </header>
        ) : (
        <header className="hd">
          <span className="hico" aria-hidden="true"><Icon name="bars" /></span>
          <div className="grow">
            <h1>{title}</h1>
            <p>
              {subtitle}
              {versions.list.length > 1 ? <> · <span className="mono">Version {versions.index + 1} of {versions.list.length}</span></> : null}
            </p>
          </div>
          {versions.list.length > 1 ? (
            <div className="versions seg" role="group" aria-label="Dashboard versions">
              <button type="button" onClick={() => void goToVersion(versions.index - 1)} disabled={busy || !canUndo} aria-label="Undo the last change" title="Undo the last change"><Icon name="undo" /></button>
              <button type="button" onClick={() => void goToVersion(versions.index + 1)} disabled={busy || !canRedo} aria-label="Redo the change" title="Redo the change"><Icon name="redo" /></button>
            </div>
          ) : null}
          <span className={`live${busy ? ' is-busy' : ''}`}><i />{busy ? 'Updating' : 'Live data'}</span>
          <button type="button" className="btn" onClick={() => void refreshData()} disabled={busy || !surface}><Icon name="refresh" />Refresh data</button>
          {saveState.kind === 'saved' ? (
            <button type="button" className="btn is-saved" aria-pressed="true" onClick={() => void unsave()} disabled={busy} title="In Saved dashboards. Click to remove it from Saved."><Icon name="bookmarkFilled" className="filled" />Saved<Icon name="check" className="saved-check" /></button>
          ) : (
            <button type="button" className="btn" onClick={() => void save()} disabled={busy || !doc}><Icon name="bookmark" />{saveState.kind === 'changed' ? 'Save changes' : 'Save'}</button>
          )}
        </header>
        )}

        {saveNote ? (saveNote.startsWith('Removed')
          ? <div className="toast" role="status"><Icon name="check" />{saveNote}<button type="button" onClick={() => void save()}>Undo</button></div>
          : saveNote.startsWith('Saved') || saveNote.startsWith('Changes saved')
          ? <div className="toast" role="status"><Icon name="check" />{saveNote}<button type="button" onClick={() => setView('saved')}>View</button></div>
          : <div className="banner-error" role="alert">{saveNote}</div>) : null}
        {view === 'dashboard' || view === 'build' || view === 'adopt' || view === 'data' ? (
        <nav className="tabs" aria-label="Views">
          <button type="button" className={view === 'dashboard' ? 'on' : undefined} aria-current={view === 'dashboard' ? 'page' : undefined} onClick={() => openView('dashboard')}><Icon name="grid" />Dashboard</button>
          <button type="button" className={view === 'data' ? 'on' : undefined} aria-current={view === 'data' ? 'page' : undefined} onClick={() => setView('data')}><Icon name="grid" />Connected data</button>
          <button type="button" className={view === 'adopt' ? 'on' : undefined} aria-current={view === 'adopt' ? 'page' : undefined} onClick={() => setView('adopt')}><Icon name="sparkle" />Add to your app</button>
          <span className="sp" />
          <button type="button" className={view === 'build' ? 'on' : undefined} aria-current={view === 'build' ? 'page' : undefined} onClick={() => setView('build')}><Icon name="shield" />Build log</button>
        </nav>
        ) : null}

        <div className="body">
          <main className="col">
            {view === 'adopt' ? <AdoptView /> : null}
            {view === 'data' ? <DataView scope={account.scope} grid={account.grid} /> : null}
            {view === 'classic' ? <Suspense fallback={<div className="a2-loading" style={{ height: 480 }} aria-busy="true" />}><ClassicView busy={busy} onAsk={askFromHome} /></Suspense> : null}
            {view === 'saved' ? <SavedView revision={savedRevision} busy={busy} onOpen={openSaved} onNew={newDashboard} onCount={setSavedCount} /> : null}
            {view === 'history' ? (
              <HistoryView
                title={doc?.title ?? ''}
                versions={doc ? versions.list : []}
                notes={notes}
                current={versions.index}
                busy={busy}
                onRestore={(i) => { setView('dashboard'); void goToVersion(i); }}
                onBack={() => setView('home')}
                onMessages={() => setView('build')}
              />
            ) : null}
            {view === 'home' ? <HomeView busy={busy} recent={recent} onAsk={askFromHome} onOpenCurrent={() => setView('dashboard')} onOpenData={() => setView('data')}
                // Offered only until this page has work of its own; after that the current dashboard is the one to continue.
                resume={stored?.versions.list.length && !(versions.list.length > 1 || (doc && !reference)) ? { title: stored.versions.list[stored.versions.index].title, version: stored.versions.index + 1, of: stored.versions.list.length } : null}
                onResume={() => void resume()} currentSurfaceId={doc?.surfaceId ?? null} role={account.role} roleLabel={account.label} scope={account.scope} /> : null}
            {error && !chat.length ? <div className="banner-error" role="alert">{error}</div> : null}

            {/* The dashboard stays mounted on the other view, so charts keep their state and the checks keep their elements. */}
            <section className="dash" hidden={view !== 'dashboard'} aria-label="Dashboard">
              <div className="dash-tools">
                <FilterBar doc={doc} busy={busy} regionScoped={account.scope !== 'All regions'} onApply={(f) => void applyFilter(f)} />
                <span className="lbl">{doc ? `${doc.components.length} components · ${doc.queries.length} queries` : ''}{summary?.queries ? ` · last run ${summary.ms} ms` : ''}{summary ? ` · ${summary.scope}` : busy ? ' · building…' : ''}</span>
                <div className="seg surface-width" role="group" aria-label="Surface width">
                  {(['desktop', 'tablet', 'phone'] as Vp[]).map((v) => (
                    <button key={v} type="button" aria-pressed={vp === v} onClick={() => setVp(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
                  ))}
                </div>
              </div>
              {assembling ? <BuildPlaceholder intent={intent?.type === 'dashboard' ? intent.reply : null} /> : null}
              <div className={`surface${stale ? ' is-stale' : ''}`} data-vp={vp} ref={rootRef} hidden={assembling} aria-busy={stale || undefined}>
                {stale ? <div className="stale-pill" role="status"><span className="aib-live-spin" aria-hidden="true" />{progress?.action === 'edit' ? 'Working out the change…' : 'Designing a new dashboard: this one is replaced as the first parts arrive'}</div> : null}
                {surface ? <SyncfusionA2UIProvider surface={surface} onError={(e) => console.error('surface error', e)} /> : null}
              </div>
            </section>

            {view === 'build' ? (
              <BuildLogView
                doc={doc}
                calls={modelCalls}
                records={records}
                queries={queryLog.filter((e): e is Extract<LogEntry, { kind: 'query' | 'query_failed' }> => e.kind === 'query' || e.kind === 'query_failed')}
                guard={guardLog}
                planIssues={planIssues}
                summary={summary}
                busy={busy}
                onReplay={() => { setView('dashboard'); setTimeout(() => void replay(), 400); }}
                diagnostics={showDiagnostics && reference && checks.length ? (
                  <section className="card">
                    <div className="lbl">Checks · {`${passed} of ${checks.length} passed`}</div>
                    <h2 className="ct">Render diagnostics</h2>
                    <ul className="checks">
                      {checks.map((c) => (
                        <li key={c.name}>
                          <span className={`st ${c.status}`} aria-label={c.status}>{c.status === 'pass' ? '✓' : c.status === 'fail' ? '!' : '…'}</span>
                          <b>{c.name}</b>
                          <span className="d">{c.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                onUnsupportedPart={showDiagnostics && doc ? () => void reopen(doc, askedRef.current ?? '', true) : undefined}
              />
            ) : null}
          </main>

          {view === 'dashboard' ? (
          <AiBuilderPanel
            initials={account.initials}
            label={account.label}
            role={account.role}
            scope={account.scope}
            messages={chat}
            pending={pending}
            guide={guide}
            onSuggestion={onSuggestion}
            onAsk={(q) => void ask(q)}
            onUndo={() => void goToVersion(versions.index - 1)}
            canUndo={canUndo && !busy}
            onBuildDetails={() => setDetailsOpen(true)}
            busy={busy}
            collapsed={builderCollapsed}
            onToggle={() => setBuilderCollapsed((c) => !c)}
          />
          ) : null}
        </div>
      </div>
    </div>
    <SiteFooter className="sf-foot-app" />
    <BuildDetailsDialog
      open={detailsOpen}
      onClose={() => setDetailsOpen(false)}
      question={askedRef.current}
      doc={doc}
      calls={modelCalls}
      guard={guardLog}
      queries={queryLog.filter((e): e is Extract<LogEntry, { kind: 'query' | 'query_failed' }> => e.kind === 'query' || e.kind === 'query_failed')}
      records={records}
      summary={summary}
      planIssues={planIssues}
      onOpenBuildLog={() => { setDetailsOpen(false); setView('build'); }}
    />
    </div>
  );
}

// AI Builder suggestions: the next questions and actions offered under the chat, worked out in the browser from the
// dashboard on screen, the signed-in role and what just happened in the conversation. Pure and deterministic: the same
// input always gives the same list, so the workspace can compute it on every render.
//
// The model's own suggestions are candidates like any other. Every candidate passes the same guards: the account's
// region scope, the data the warehouse holds, the account's download rights, a length limit, and no repeats of
// questions already asked.
import type { DashboardDocument } from '@sales/a2ui/types';
import type { DashboardFilters, IntentResult } from '../api/dashboard-stream';
import type { RoleId } from '../api/session';
import type { IconName } from '../shell/Icon';
import { scopeName } from './role-copy';

export type SuggestionKind = 'change' | 'drill' | 'compare' | 'export' | 'explain';

export type SuggestionAction =
  | { type: 'ask' }
  | { type: 'filter'; filters: DashboardFilters }
  | { type: 'details' }
  | { type: 'unsupported-part' };

export type Suggestion = { id: string; text: string; kind: SuggestionKind; icon: IconName; hint: string; action: SuggestionAction };

/** What happened last in the workspace; it picks the heading and the order of kinds. */
export type LastAction = 'none' | 'new' | 'opened' | 'edit' | 'nochange' | 'filter' | 'restore' | 'export' | 'answer' | 'failed';

export type SuggestionInput = {
  role: RoleId;
  roleLabel: string;
  /** The account's scope label from the server: 'All regions', or for example 'Europe region data'. */
  scope: string;
  canDownload: boolean;
  doc: DashboardDocument | null;
  /** The dashboard on screen is the untouched reference dashboard. */
  reference: boolean;
  last: LastAction;
  /** Component ids (or query names) the last change touched. */
  changedIds: string[];
  intentType?: IntentResult['type'];
  modelSuggestions: string[];
  /** Questions the user has already asked in this conversation. */
  asked: string[];
  lastQuestion?: string;
  filterLabel?: string;
};

export type SuggestionGuide = { label: string; items: Suggestion[] };

export type StarterPreview = 'line' | 'bars' | 'growth' | 'target' | 'combo' | 'heat' | 'pivot' | 'doughnut' | 'rows';
export type HomeStarter = { id: string; text: string; preview: StarterPreview; tags: string[] };

type Grain = 'day' | 'week' | 'month';
type ChartShape = 'column' | 'bar' | 'doughnut' | 'line';

/** What a dashboard shows, read from its panels and the queries behind them. */
export type DashboardFacts = {
  title: string;
  /** The first named range among the dashboard's queries. */
  range: string | null;
  trend?: { grain: Grain; splitBy?: string; compare?: string; metric: string; lines: boolean; keys: string[] };
  breakdowns: { by: string; compare?: string; metric: string; chart: ChartShape; keys: string[] }[];
  targets?: { by: string; keys: string[] };
  returns?: { by: string; keys: string[] };
  topProducts?: { metric: string; keys: string[] };
  topCustomers?: { metric: string; keys: string[] };
  orders?: { keys: string[] };
  matrix?: { kind: 'heatmap' | 'pivot'; dimensions: number; keys: string[] };
  tables: { title: string; kind: 'grid' | 'pivot'; keys: string[] }[];
  kpiMetrics: string[];
  kpiKeys: string[];
  /** Every metric shown anywhere on the dashboard. */
  metrics: string[];
  /** For each panel, in layout order: the ids and query name that identify it, and a short noun for headings. */
  panels: { keys: string[]; noun: string }[];
};

type Component = { id: string; component: string; [prop: string]: unknown };
type Binding = { path?: unknown };

const MAX_TEXT = 90;
const NOT_IN_DATA = /forecast|predict|inventory|stock level|employee|staff|salar|sales ?rep|marketing|campaign|traffic|competitor|profit after/i;
const REGION_WORDS = /\b(north america|apac|latam|mea|regions?|by region)\b/i;

const ALL_REGIONS = 'All regions';
const isScoped = (scope: string) => scope.trim().toLowerCase() !== ALL_REGIONS.toLowerCase();

const PLURAL: Record<string, string> = { region: 'regions', channel: 'channels', segment: 'segments', category: 'categories', brand: 'brands', month: 'months', reason: 'reasons' };
const plural = (d: string) => PLURAL[d] ?? `${d}s`;
const GRAIN_WORD: Record<Grain, string> = { day: 'daily', week: 'weekly', month: 'monthly' };
const PERIOD_WORDS: Record<string, string> = {
  last_month: 'last month', last_quarter: 'last quarter', ytd: 'this year', last_year: 'last year', last_12_months: 'over the last 12 months', all_time: 'so far'
};

const HINT = {
  change: 'Edits this dashboard · new version',
  filter: 'Re-runs the queries · no AI call',
  newDashboard: 'New dashboard',
  addsPanel: 'Adds a panel',
  compare: 'Adds the comparison',
  export: 'In your browser · no AI call',
  words: 'Answer in words',
  details: 'Build log · model calls, guard and queries',
  fault: 'The guard drops a component the catalog rejects',
  retry: 'Asks the same question again'
} as const;

// ---------------------------------------------------------------------------------------------------------------------
// Reading the dashboard

const asString = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const pathOf = (v: unknown): string | undefined => asString((v as Binding | undefined)?.path);
/** '/data/trend' → 'trend'; '/data/kpis/metrics/net_sales' → 'kpis'. */
const queryNameOf = (path: string | undefined) => (path ? /^\/data\/([^/]+)/.exec(path)?.[1] : undefined);

function autoGrain(range: unknown): Grain {
  if (range === 'last_month') return 'day';
  if (range === 'last_quarter') return 'week';
  if (range && typeof range === 'object') {
    const r = range as { from?: unknown; to?: unknown };
    const from = Date.parse(String(r.from));
    const to = Date.parse(String(r.to));
    if (Number.isFinite(from) && Number.isFinite(to)) {
      const days = (to - from) / 86_400_000 + 1;
      return days <= 45 ? 'day' : days <= 190 ? 'week' : 'month';
    }
  }
  return 'month';
}

function chartShape(c: Component): ChartShape {
  if (c.component === 'SyncfusionAccumulationChart') return 'doughnut';
  const type = asString((c.series as { type?: unknown }[] | undefined)?.[0]?.type) ?? '';
  if (/Bar/.test(type)) return 'bar';
  if (/Column/.test(type)) return 'column';
  return 'line';
}

/** The facts the suggestion rules need, read panel by panel: panel → child component → data path → query. */
export function readDashboard(doc: DashboardDocument): DashboardFacts {
  const components = doc.components as Component[];
  const byId = new Map(components.map((c) => [c.id, c]));
  const queryByName = new Map(doc.queries.map((q) => [queryNameOf(q.path) ?? q.path, q]));
  const facts: DashboardFacts = { title: doc.title, range: null, breakdowns: [], tables: [], kpiMetrics: [], kpiKeys: [], metrics: [], panels: [] };
  const metrics = new Set<string>();

  for (const q of doc.queries) {
    if (typeof q.args.range === 'string') { facts.range = q.args.range; break; }
  }

  // KPI tiles: each binds to /data/<overview>/metrics/<metric>.
  for (const c of components) {
    if (c.component === 'KpiRow') facts.kpiKeys.push(c.id);
    if (c.component !== 'KpiTile') continue;
    const m = /\/metrics\/([a-z_]+)/.exec(pathOf(c.data) ?? '')?.[1];
    if (m) { facts.kpiMetrics.push(m); metrics.add(m); }
    facts.kpiKeys.push(c.id);
  }
  if (facts.kpiMetrics.length) {
    const name = queryNameOf(pathOf(components.find((c) => c.component === 'KpiTile')?.data));
    if (name) facts.kpiKeys.push(name);
    facts.panels.push({ keys: facts.kpiKeys, noun: 'headline numbers' });
  }

  for (const panel of components) {
    if (panel.component !== 'Panel') continue;
    const child = byId.get(asString(panel.child) ?? '');
    if (!child) continue;
    const series = child.series as { dataSource?: unknown; type?: unknown }[] | undefined;
    const path = pathOf(series?.[0]?.dataSource) ?? pathOf(child.dataSource);
    const name = queryNameOf(path);
    const query = name ? queryByName.get(name) : undefined;
    const keys = [panel.id, child.id, ...(name ? [name] : [])];
    const title = asString(panel.title) ?? '';

    if (child.component === 'SyncfusionDataGrid') facts.tables.push({ title, kind: 'grid', keys });
    if (child.component === 'SyncfusionPivotView') facts.tables.push({ title, kind: 'pivot', keys });
    if (!query) continue;
    const a = query.args;
    const metric = asString(a.metric) ?? (query.tool === 'returns_analysis' ? 'return_rate' : 'net_sales');
    let noun = '';

    switch (query.tool) {
      case 'sales_trend': {
        const trend = {
          grain: (asString(a.grain) as Grain | undefined) ?? autoGrain(a.range), splitBy: asString(a.splitBy), compare: asString(a.compare),
          metric, lines: chartShape(child) === 'line', keys
        };
        // The net sales trend is "the trend"; any other metric's trend is used only when there is no net sales one.
        if (!facts.trend || (facts.trend.metric !== 'net_sales' && metric === 'net_sales')) facts.trend = trend;
        noun = `${GRAIN_WORD[trend.grain]} trend`;
        metrics.add(metric);
        break;
      }
      case 'sales_breakdown': {
        const by = asString(a.by) ?? 'channel';
        facts.breakdowns.push({ by, compare: asString(a.compare), metric, chart: chartShape(child), keys });
        noun = `${by} chart`;
        metrics.add(metric);
        break;
      }
      case 'targets_vs_actuals':
        facts.targets ??= { by: asString(a.by) ?? 'region', keys };
        noun = 'target check';
        metrics.add('net_sales');
        break;
      case 'returns_analysis':
        facts.returns ??= { by: asString(a.by) ?? 'category', keys };
        noun = 'returns view';
        metrics.add('return_rate');
        break;
      case 'top_products':
        facts.topProducts ??= { metric, keys };
        noun = 'top products';
        metrics.add(metric);
        break;
      case 'top_customers':
        facts.topCustomers ??= { metric, keys };
        noun = 'top customers';
        metrics.add(metric);
        break;
      case 'order_details':
        facts.orders ??= { keys };
        noun = 'order list';
        metrics.add('net_sales');
        break;
      case 'sales_matrix': {
        const kind = child.component === 'SyncfusionHeatMap' ? 'heatmap' : 'pivot';
        const dimensions = Array.isArray(a.dimensions) ? a.dimensions.length : 2;
        facts.matrix ??= { kind, dimensions, keys };
        noun = kind === 'heatmap' ? 'heatmap' : 'pivot table';
        for (const m of Array.isArray(a.metrics) ? a.metrics : ['net_sales']) if (typeof m === 'string') metrics.add(m);
        break;
      }
      case 'sales_overview':
        noun = 'headline numbers';
        break;
    }
    if (noun) facts.panels.push({ keys, noun });
  }
  facts.metrics = [...metrics];
  return facts;
}

// ---------------------------------------------------------------------------------------------------------------------
// Role starters

const STARTERS: Record<RoleId, HomeStarter[]> = {
  sales_leader: [
    { id: 'starter-leader-growth', text: 'Which regions grew fastest last quarter?', preview: 'growth', tags: ['Bar chart', 'Last quarter'] },
    { id: 'starter-leader-targets', text: 'Which brands are behind target this year?', preview: 'target', tags: ['Targets', 'Year to date'] },
    { id: 'starter-leader-trend', text: 'Monthly net sales by region over the last 12 months', preview: 'line', tags: ['Line chart', '12 months'] },
    { id: 'starter-leader-orders', text: "Show last month's largest orders, with the share of net sales by channel", preview: 'rows', tags: ['Data grid', 'Downloadable'] }
  ],
  regional_manager: [
    { id: 'starter-regional-growth', text: 'Which channels grew fastest in Europe last quarter?', preview: 'growth', tags: ['Bar chart', 'Last quarter'] },
    { id: 'starter-regional-targets', text: 'Which brands are behind target in Europe this year?', preview: 'target', tags: ['Targets', 'Year to date'] },
    { id: 'starter-regional-trend', text: 'Monthly net sales in Europe by channel over the last 12 months', preview: 'line', tags: ['Line chart', '12 months'] },
    { id: 'starter-regional-returns', text: 'Return rate by category in Europe last quarter, with the reasons', preview: 'combo', tags: ['Returns', 'Last quarter'] }
  ],
  developer: [
    { id: 'starter-developer-heatmap', text: 'Net sales by region and month as a heatmap', preview: 'heat', tags: ['Heatmap', 'Sales matrix'] },
    { id: 'starter-developer-pivot', text: 'A pivot table of net sales by region and segment, across channels', preview: 'pivot', tags: ['Pivot table', 'Totals'] },
    { id: 'starter-developer-doughnut', text: 'Share of net sales by channel last quarter as a doughnut, with the weekly trend', preview: 'doughnut', tags: ['Doughnut', 'Line chart'] },
    { id: 'starter-developer-grid', text: "Show last month's largest orders in a data grid", preview: 'rows', tags: ['Data grid', 'Order details'] }
  ]
};

/** Four starter questions for the role's Home screen, each with the thumbnail kind that previews it. */
export function homeStarters(role: RoleId): HomeStarter[] {
  return STARTERS[role].map((s) => ({ ...s, tags: [...s.tags] }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Candidates

type Candidate = Suggestion & { score: number; order: number; keys?: string[]; source: 'rule' | 'model' | 'starter' | 'retry' };

const KIND_ICON: Record<SuggestionKind, IconName> = { change: 'bars', drill: 'drill', compare: 'compare', export: 'download', explain: 'info' };
const KIND_HINT: Record<SuggestionKind, string> = { change: HINT.change, drill: HINT.newDashboard, compare: HINT.compare, export: HINT.export, explain: HINT.words };

const EXPORT_TEXT = /download|export|excel|csv/i;
const COMPARE_TEXT = /compare|against|vs|versus|last year|previous|grew|growth/i;
const CHANGE_TEXT = /^(split|show (it|the|this) as|switch|change|add|remove|stack|sort)\b|as (horizontal )?(bars?|line|columns?|doughnut|heatmap|pivot|table)/i;
const EXPLAIN_TEXT = /^(what|how) (does|is)\b.*(mean|calculated)/i;

/** The kind of a free-text suggestion, from its wording. */
function classifySuggestion(text: string): SuggestionKind {
  if (EXPORT_TEXT.test(text)) return 'export';
  if (EXPLAIN_TEXT.test(text)) return 'explain';
  if (COMPARE_TEXT.test(text)) return 'compare';
  if (CHANGE_TEXT.test(text)) return 'change';
  return 'drill';
}

const DEFINITIONS: [string, string][] = [
  ['margin', 'How is gross margin calculated?'],
  ['aov', 'How is average order value calculated?'],
  ['return_rate', 'How is return rate calculated?'],
  ['net_sales', 'What counts as net sales?']
];

function ruleCandidates(input: SuggestionInput, f: DashboardFacts): Omit<Candidate, 'score' | 'order' | 'source'>[] {
  const scoped = isScoped(input.scope);
  const region = scopeName(input.scope);
  const range = f.range;
  const p = PERIOD_WORDS[range ?? ''] ?? 'last quarter';
  const P = range === 'last_month' ? 'month' : 'quarter';
  const shortRange = range === 'last_quarter' || range === 'last_month';
  const g = GRAIN_WORD[f.trend?.grain ?? autoGrain(range ?? 'last_12_months')];
  const out: Omit<Candidate, 'score' | 'order' | 'source'>[] = [];
  const add = (id: string, text: string, kind: SuggestionKind, extra: Partial<Candidate> = {}) =>
    out.push({ id, text, kind, icon: extra.icon ?? KIND_ICON[kind], hint: extra.hint ?? KIND_HINT[kind], action: extra.action ?? { type: 'ask' }, keys: extra.keys });

  // Change: edits to what is on screen.
  const t = f.trend;
  if (t && !t.splitBy) add('change-split-trend', `Split the ${GRAIN_WORD[t.grain]} trend by channel`, 'change', { keys: t.keys, icon: 'layers' });
  if (t && t.splitBy && t.lines) add('change-stack-trend', `Show the ${GRAIN_WORD[t.grain]} split as stacked columns`, 'change', { keys: t.keys });
  if (t && t.splitBy === 'channel' && !scoped) add('change-split-region', `Split the ${GRAIN_WORD[t.grain]} trend by region instead`, 'change', { keys: t.keys, icon: 'layers' });
  for (const b of f.breakdowns) {
    if (b.chart === 'column' && !(scoped && b.by === 'region')) add(`change-bars-${b.by}`, `Show the ${plural(b.by)} as horizontal bars`, 'change', { keys: b.keys });
  }
  for (const b of f.breakdowns) {
    const mixable = b.by === 'channel' || b.by === 'segment' || (b.by === 'region' && !scoped);
    if (mixable && !b.compare && b.chart !== 'doughnut') add(`change-doughnut-${b.by}`, `Show the ${b.by} mix as a doughnut`, 'change', { keys: b.keys });
  }
  if (!f.tables.length) add('change-add-table', "Add a table of last month's largest orders", 'change', { icon: 'plus', hint: HINT.addsPanel });
  if (f.matrix?.kind === 'heatmap') add('change-heatmap-pivot', 'Show the heatmap as a pivot table with totals', 'change', { keys: f.matrix.keys, icon: 'grid' });
  if (f.matrix?.kind === 'pivot' && f.matrix.dimensions === 2) add('change-pivot-heatmap', 'Show the pivot as a heatmap', 'change', { keys: f.matrix.keys, icon: 'grid' });
  if (shortRange) add('change-range-ytd', 'Switch the period to year to date', 'change', { icon: 'filter', hint: HINT.filter, action: { type: 'filter', filters: { range: 'ytd' } } });
  if (range === 'ytd' || range === 'last_12_months') add('change-range-quarter', 'Switch the period to last quarter', 'change', { icon: 'filter', hint: HINT.filter, action: { type: 'filter', filters: { range: 'last_quarter' } } });
  if (f.kpiMetrics.length && f.kpiMetrics.length < 5 && !f.kpiMetrics.includes('units')) add('change-kpi-units', 'Add units sold to the headline numbers', 'change', { keys: f.kpiKeys, icon: 'plus' });

  // Drill: a new question that goes one level deeper.
  if (!f.topProducts) add('drill-top-products', `Which products drove net sales ${p}?`, 'drill');
  if (f.targets?.by === 'brand') add('drill-targets-month', 'Show target attainment by month this year', 'drill', { keys: f.targets.keys });
  else add('drill-targets-brand', 'Which brands are furthest behind target?', 'drill', { keys: f.targets?.keys });
  if (f.returns?.by !== 'reason') add('drill-returns-reason', 'Show returns by reason', 'drill', { keys: f.returns?.keys });
  if (f.topProducts && f.topProducts.metric !== 'return_rate') add('drill-products-returns', 'Show the 10 products with the highest return rate', 'drill', { keys: f.topProducts.keys });
  if (f.topCustomers?.metric !== 'lifetime_value') add('drill-customers-ltv', 'Rank customers by lifetime value', 'drill', { keys: f.topCustomers?.keys });
  if (f.orders) add('change-orders-marketplace', "Show only last month's Marketplace orders", 'change', { keys: f.orders.keys, icon: 'filter' });
  if (!t) add('drill-add-trend', `Add a ${g} trend of net sales`, 'drill', { icon: 'trend', hint: HINT.addsPanel });
  if (!scoped && f.breakdowns.some((b) => b.by === 'region')) add('drill-region-pivot', 'Break net sales down by region and channel in a pivot table', 'drill', { icon: 'grid' });
  if (scoped && !f.breakdowns.some((b) => b.by === 'category')) add('drill-scope-categories', `Which categories sell best in ${region} ${p}?`, 'drill');

  // Compare: the same view against another period.
  if (t && !t.compare && !t.splitBy && shortRange) add('compare-trend', `Compare the ${GRAIN_WORD[t.grain]} trend with the previous ${P}`, 'compare', { keys: t.keys });
  for (const b of f.breakdowns) {
    if (!b.compare) add(`compare-${b.by}`, `Compare the ${plural(b.by)} with the previous ${P}`, 'compare', { keys: b.keys });
  }
  if (range !== 'ytd') add('compare-ytd', 'Compare year to date with the same days last year', 'compare');
  if (f.returns?.by !== 'channel') add('compare-returns-channel', 'Compare return rate by channel against last year', 'compare', { keys: f.returns?.keys });

  // Export: the tables on screen, downloaded in the browser.
  if (input.canDownload) {
    f.tables.slice(0, 2).forEach((table, i) => {
      const title = cut(table.title || (table.kind === 'pivot' ? 'Pivot table' : 'Table'), 40);
      add(`export-${i}`, i === 0 ? `Download “${title}” to Excel` : `Download “${title}” as CSV`, 'export', { keys: table.keys });
    });
  }

  // Explain: a definition for a metric on screen, the build log, and the unsupported-part check.
  const def = DEFINITIONS.find(([m]) => f.metrics.includes(m));
  if (def) add(`explain-${def[0]}`, def[1], 'explain');
  if (input.last === 'new' || input.last === 'edit') add('explain-details', 'See how this dashboard was built', 'explain', { hint: HINT.details, action: { type: 'details' } });
  if (input.role === 'developer' && input.reference) add('explain-reference-details', 'See how the reference dashboard was built', 'explain', { hint: HINT.details, action: { type: 'details' } });
  if (input.role === 'developer') add('explain-unsupported-part', 'Break one part on purpose', 'explain', { icon: 'wrench', hint: HINT.fault, action: { type: 'unsupported-part' } });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Guards

const STOPWORDS = new Set(['a', 'an', 'the', 'of', 'by', 'in', 'on', 'for', 'to', 'as', 'and', 'with', 'me', 'my', 'is', 'are', 'it', 'this', 'that', 'show', 'please', 'what', 'which', 'how', 'do', 'does', 'can', 'you', 'i', 'our', 'we']);

const words = (text: string) =>
  new Set(
    text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
      .filter((w) => w && !STOPWORDS.has(w))
  );

/** Word overlap of two texts, ignoring case, punctuation and filler words: 1 for the same words, 0 for none shared. */
export function textSimilarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size && !y.size) return 1;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

const NEAR_DUPLICATE = 0.6;
const isRepeat = (text: string, others: string[]) => others.some((o) => textSimilarity(text, o) >= NEAR_DUPLICATE);

function passesGuards(c: Candidate, input: SuggestionInput): boolean {
  if (c.source === 'retry') return true;
  if (!c.text.trim() || c.text.length > MAX_TEXT) return false;
  if (NOT_IN_DATA.test(c.text)) return false;
  if (isScoped(input.scope) && REGION_WORDS.test(c.text)) return false;
  if (c.kind === 'export' && !input.canDownload) return false;
  if ((c.kind === 'change' || c.kind === 'export') && !input.doc) return false;
  if (c.action.type !== 'ask' && c.action.type !== 'details' && !input.doc) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// Headings and picking

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

function heading(input: SuggestionInput, facts: DashboardFacts | null): string {
  switch (input.last) {
    case 'new':
    case 'opened':
      return facts ? `Next, for “${cut(facts.title, 32)}”` : 'Suggested next';
    case 'edit': {
      // The first changed id that belongs to a panel names the heading.
      for (const id of input.changedIds) {
        const hit = facts?.panels.find((p) => p.keys.includes(id));
        if (hit) return `Next, after the ${hit.noun}`;
      }
      return 'Next, after the change';
    }
    case 'nochange':
      return 'It already shows that · try instead';
    case 'filter':
      return input.filterLabel ? `Next, for ${input.filterLabel}` : 'Next, for the new filter';
    case 'restore':
      return 'Next, from this version';
    case 'export':
      return 'Next, after the download';
    case 'answer':
      switch (input.intentType) {
        case 'missing_data': return 'Closest questions the data can answer';
        case 'ambiguous': return 'Did you mean';
        case 'definition': return 'See it on a dashboard';
        default: return 'Questions I can answer';
      }
    case 'failed':
      return 'Try again, or ask another way';
    case 'none':
    default:
      return `Try asking as ${input.roleLabel.toLowerCase()}${isScoped(input.scope) ? ` · ${scopeName(input.scope)}` : ''}`;
  }
}

type KindSlot = SuggestionKind | 'export|explain';
const PREFERRED: Record<LastAction, KindSlot[]> = {
  none: ['drill', 'compare', 'change', 'export|explain'],
  new: ['change', 'drill', 'compare', 'export|explain'],
  opened: ['change', 'drill', 'compare', 'export|explain'],
  edit: ['change', 'compare', 'drill'],
  nochange: ['change', 'compare', 'drill'],
  filter: ['compare', 'drill', 'change'],
  restore: ['compare', 'drill', 'change'],
  export: ['drill', 'change', 'compare'],
  answer: ['drill', 'change', 'compare'],
  failed: ['drill', 'change', 'compare']
};

const MODEL_SCORE_AFTER_DASHBOARD = 70;
const MODEL_SCORE_AFTER_ANSWER = 130;
const BASE_SCORE = 100;
const CHANGED_PANEL_BONUS = 20;
/** The unsupported-part check is the Developer's showcase action, so it ranks just above the other rules. */
const UNSUPPORTED_PART_BONUS = 5;

/**
 * The AI Builder's suggestions for the current moment: a heading and three or four chips (four before the conversation
 * starts), with a mix of kinds, no repeats of questions already asked, and at most one chip that acts directly
 * (filter, build details, unsupported-part check), placed last.
 */
export function builderSuggestions(input: SuggestionInput): SuggestionGuide {
  const facts = input.doc ? readDashboard(input.doc) : null;
  const limit = input.asked.length ? 3 : 4;
  const changed = new Set(input.changedIds);
  const userBuilt = !!input.doc && !input.reference;
  let order = 0;
  const candidates: Candidate[] = [];

  if (input.last === 'failed' && input.lastQuestion?.trim()) {
    candidates.push({
      id: 'retry-last-question', text: input.lastQuestion.trim(), kind: 'drill', icon: 'refresh', hint: HINT.retry, action: { type: 'ask' },
      score: Number.MAX_SAFE_INTEGER, order: order++, source: 'retry'
    });
  }

  const afterAnswer = input.intentType !== undefined && input.intentType !== 'dashboard' && input.intentType !== 'export';
  const modelScore = afterAnswer ? MODEL_SCORE_AFTER_ANSWER : MODEL_SCORE_AFTER_DASHBOARD;
  input.modelSuggestions.forEach((text, i) => {
    const t = text.trim();
    const kind = classifySuggestion(t);
    candidates.push({ id: `model-${i}`, text: t, kind, icon: KIND_ICON[kind], hint: KIND_HINT[kind], action: { type: 'ask' }, score: modelScore, order: order++, source: 'model' });
  });

  if (facts) {
    for (const c of ruleCandidates(input, facts)) {
      const bonus = (c.keys?.some((k) => changed.has(k)) ? CHANGED_PANEL_BONUS : 0) + (c.action.type === 'unsupported-part' ? UNSUPPORTED_PART_BONUS : 0);
      candidates.push({ ...c, score: BASE_SCORE + bonus, order: order++, source: 'rule' });
    }
  }

  for (const s of STARTERS[input.role]) {
    candidates.push({ id: s.id, text: s.text, kind: 'drill', icon: 'sparkle', hint: HINT.newDashboard, action: { type: 'ask' }, score: userBuilt ? 40 : 90, order: order++, source: 'starter' });
  }

  // Guards, then repeats: against the questions asked and against candidates already kept (best first).
  const ranked = candidates
    .filter((c) => passesGuards(c, input))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const kept: Candidate[] = [];
  for (const c of ranked) {
    if (c.source !== 'retry' && isRepeat(c.text, input.asked)) continue;
    if (isRepeat(c.text, kept.map((k) => k.text))) continue;
    kept.push(c);
  }

  // Pick: one of each preferred kind first, then the best of the rest, with at most one direct action.
  const picked: Candidate[] = [];
  let actions = 0;
  const take = (c: Candidate | undefined) => {
    if (!c || picked.length >= limit || picked.includes(c)) return;
    if (c.action.type !== 'ask') {
      if (actions) return;
      actions++;
    }
    picked.push(c);
  };
  const allowed = (c: Candidate) => !picked.includes(c) && (c.action.type === 'ask' || actions === 0);

  for (const c of kept) if (c.source === 'retry') take(c);
  if (input.last === 'answer') for (const c of kept) if (c.source === 'model') take(c);
  for (const slot of PREFERRED[input.last]) {
    const kinds = slot === 'export|explain' ? ['export', 'explain'] : [slot];
    take(kept.find((c) => kinds.includes(c.kind) && allowed(c)));
  }
  for (const c of kept) if (allowed(c)) take(c);

  const items = [...picked.filter((c) => c.action.type === 'ask'), ...picked.filter((c) => c.action.type !== 'ask')]
    .map(({ id, text, kind, icon, hint, action }): Suggestion => ({ id, text, kind, icon, hint, action }));
  return { label: heading(input, facts), items };
}

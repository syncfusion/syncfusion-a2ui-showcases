// Component guard: an allow-list of what the model may set on each component (structure, wording, data bindings).
// Anything visual (style, cssClass, colours, margins, sizes) is removed and logged, and so is any number the model
// writes into a KPI tile. The host app's own layout components are then validated against their schemas.
// Given the query plan, it also checks every data binding against the queries and their result columns.
// Containers left empty by a drop are removed. The server runs it before anything is streamed to the browser.
import type { ZodTypeAny } from 'zod';
import { KPI_METRICS, KPI_ROW_MAX, KPI_ROW_MIN, KpiRowSchema, KpiTileSchema, PanelSchema, SectionSchema } from '../schemas/layout-components.ts';
import { AXIS_LABEL_FORMATS, CHART_SERIES_TYPES, GRID_COLUMN_FORMATS, GRID_MAX_COLUMNS, QUERY_DATA_ROOT } from '../constants.ts';
import type { A2uiComponent } from '../types.ts';
import { checkLayout } from './layout-check.ts';

export type GuardEntry = { id: string; component: string; removed: string[]; dropped?: string; notes?: string[] };

/** What the guard knows about one query in the plan, keyed by query name. */
export type QueryShape = {
  tool: string;
  /** 'kpis': a sales_overview result (caption + metrics). 'rows': a list of rows for charts. */
  kind: 'kpis' | 'rows';
  /** Columns every row has. Null when unknown: then column names are not checked. */
  columns: readonly string[] | null;
  /** For a sales_matrix query: the columns that name a cell (its dimensions). The other columns are measures. */
  keys?: readonly string[];
};
export type GuardOptions = {
  queries?: Record<string, QueryShape>;
  /**
   * While a dashboard streams in: ids a container already names that the model hasn't written yet. They are kept as
   * placeholders (the browser draws an empty slot), so a section, row or panel shows as soon as it is named instead
   * of waiting for its chart. Never set for a finished plan, where an unwritten id is removed.
   */
  pending?: ReadonlySet<string>;
};

type Rule = { [prop: string]: true | Rule | [Rule] };

const COMMON: Rule = { id: true, component: true, accessibility: true };

/** Props the model may send, per component. Nested objects list their own allowed keys; [rule] means an array of objects. */
export const ALLOW: Record<string, Rule> = {
  Column: { ...COMMON, children: true, justify: true, align: true },
  Row: { ...COMMON, children: true, justify: true, align: true },
  Text: { ...COMMON, text: true, variant: true },
  Panel: { ...COMMON, title: true, subtitle: true, span: true, size: true, child: true },
  Section: { ...COMMON, title: true, description: true, children: true },
  KpiRow: { ...COMMON, children: true },
  KpiTile: { ...COMMON, data: true, label: true, sparkline: true },
  SyncfusionChart: {
    ...COMMON,
    series: [{ type: true, xName: true, yName: true, name: true, dataSource: true }],
    primaryXAxis: { title: true, valueType: true, labelFormat: true },
    primaryYAxis: { title: true, labelFormat: true },
    legendSettings: { visible: true }
  },
  // A doughnut: one series of parts that add up to a whole. The hole, colours and labels come from the presets.
  SyncfusionAccumulationChart: {
    ...COMMON,
    series: [{ type: true, xName: true, yName: true, name: true, dataSource: true }],
    legendSettings: { visible: true }
  },
  // Detail rows. Paging, sorting, row height and the look come from the presets.
  SyncfusionDataGrid: {
    ...COMMON,
    dataSource: true,
    columns: [{ field: true, headerText: true, format: true, textAlign: true }]
  },
  // One measure across two dimensions. Colours, cell labels, the legend and the size come from the presets.
  SyncfusionHeatMap: {
    ...COMMON,
    dataSource: true,
    dataSourceSettings: { xDataMapping: true, yDataMapping: true, valueMapping: true }
  },
  // Dimensions on rows and columns, measures in the cells, with totals. Number formats and the size come from the presets.
  SyncfusionPivotView: {
    ...COMMON,
    dataSource: true,
    dataSourceSettings: { rows: [{ name: true, caption: true }], columns: [{ name: true, caption: true }], values: [{ name: true, caption: true }] }
  }
};

/** How many fields a pivot table may have on each axis. */
const PIVOT_LIMITS = { rows: 2, columns: 1, values: 3 } as const;

/** The host app's layout components are validated against their full schemas after the allow-list. */
const SCHEMAS: Record<string, ZodTypeAny> = { Panel: PanelSchema, Section: SectionSchema, KpiRow: KpiRowSchema, KpiTile: KpiTileSchema };

function clean(value: unknown, rule: Rule | [Rule], path: string, removed: string[]): unknown {
  if (Array.isArray(rule)) {
    if (!Array.isArray(value)) return value;
    return value.map((v, i) => clean(v, rule[0], `${path}[${i}]`, removed));
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const r = rule[k];
    const p = path ? `${path}.${k}` : k;
    if (!r) { removed.push(p); continue; }
    out[k] = r === true ? v : clean(v, r, p, removed);
  }
  return out;
}

const isQueryBinding = (v: unknown): v is { path: string } =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 && typeof (v as { path?: unknown }).path === 'string' && (v as { path: string }).path.startsWith(QUERY_DATA_ROOT);

const KPI_PATH = /^\/data\/([a-z][a-z0-9_]*)\/metrics\/([a-z_]+)$/;
const CAPTION_PATH = /^\/data\/([a-z][a-z0-9_]*)\/caption$/;
const ROWS_PATH = /^\/data\/([a-z][a-z0-9_]*)$/;

/** Why a component can't be shown, or null when it's fine. */
function problem(c: A2uiComponent, opts: GuardOptions): string | null {
  const schema = SCHEMAS[c.component];
  if (schema) {
    const { id: _id, component: _c, ...props } = c;
    const parsed = schema.safeParse(props);
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      return `${c.component} isn't valid: ${i.path.join('.') || '(props)'}: ${i.message}`;
    }
  }
  if (c.component === 'KpiTile') {
    if (!isQueryBinding(c.data)) {
      return 'KpiTile needs a binding to a query result, such as {path:"/data/kpis/metrics/net_sales"}. The model can\'t write numbers.';
    }
    // A tile bound to a metric the KPI query does not return would never receive data.
    const path = (c.data as { path: string }).path;
    const m = KPI_PATH.exec(path);
    if (!m || !(KPI_METRICS as readonly string[]).includes(m[2])) {
      return `KpiTile can only bind to /data/<query>/metrics/<metric>, where metric is ${KPI_METRICS.join(', ')}; got ${path}.`;
    }
    const q = opts.queries?.[m[1]];
    if (opts.queries && q?.kind !== 'kpis') return `KpiTile is bound to "${m[1]}", which is not a sales_overview query in the plan.`;
  }
  if (c.component === 'Section' && isQueryBinding(c.description)) {
    const m = CAPTION_PATH.exec(c.description.path);
    const q = m ? opts.queries?.[m[1]] : undefined;
    if (!m || (opts.queries && q?.kind !== 'kpis')) return `Section description can only bind to /data/<query>/caption of a sales_overview query; got ${c.description.path}.`;
  }
  return null;
}

/** Checks a chart's series against the plan. Removes series that can't receive data; returns notes, and a reason when none is left. */
function checkChart(c: A2uiComponent, opts: GuardOptions): { notes: string[]; dropped?: string } {
  const series = Array.isArray(c.series) ? (c.series as Record<string, unknown>[]) : [];
  const notes: string[] = [];
  const kept = series.filter((s, i) => {
    const why = seriesProblem(s, opts);
    if (why) notes.push(`removed series ${i + 1}: ${why}`);
    return !why;
  });
  c.series = kept;
  for (const axis of ['primaryXAxis', 'primaryYAxis'] as const) {
    const a = c[axis] as { labelFormat?: unknown } | undefined;
    if (a?.labelFormat !== undefined && !(AXIS_LABEL_FORMATS as readonly unknown[]).includes(a.labelFormat)) {
      notes.push(`removed ${axis}.labelFormat "${String(a.labelFormat)}"`);
      delete a.labelFormat;
    }
  }
  return kept.length ? { notes } : { notes, dropped: 'SyncfusionChart has no series that can receive data' };
}

function seriesProblem(s: Record<string, unknown>, opts: GuardOptions): string | null {
  if (!(CHART_SERIES_TYPES as readonly unknown[]).includes(s.type)) return `type "${String(s.type)}" is not one of ${CHART_SERIES_TYPES.join(', ')}`;
  if (typeof s.xName !== 'string' || typeof s.yName !== 'string') return 'xName and yName are required';
  return rowsBindingProblem(s.dataSource, { xName: s.xName, yName: s.yName }, opts);
}

/** Why a binding can't receive rows with these columns (by the prop that names each), or null when it can. */
function rowsBindingProblem(dataSource: unknown, fields: Record<string, string>, opts: GuardOptions): string | null {
  if (!isQueryBinding(dataSource)) return 'dataSource must be a binding such as {path:"/data/<query>"}';
  const m = ROWS_PATH.exec(dataSource.path);
  if (!m) return `dataSource must be /data/<query>; got ${dataSource.path}`;
  if (!opts.queries) return null;
  const q = opts.queries[m[1]];
  if (!q) return `no query named "${m[1]}" in the plan`;
  if (q.kind !== 'rows') return `"${m[1]}" is a sales_overview query; bind KPI tiles to it, not charts or grids`;
  for (const [prop, field] of Object.entries(fields)) {
    if (q.columns && !q.columns.includes(field)) return `${prop} "${field}" is not a column of ${q.tool} (columns: ${q.columns.join(', ')})`;
  }
  return null;
}

/** A doughnut has exactly one Pie series bound to rows; anything else can't be drawn as parts of a whole. */
function checkAccumulation(c: A2uiComponent, opts: GuardOptions): { notes: string[]; dropped?: string } {
  const series = Array.isArray(c.series) ? (c.series as Record<string, unknown>[]) : [];
  const notes: string[] = [];
  if (series.length > 1) notes.push(`kept the first of ${series.length} series; a doughnut shows one`);
  const s = series[0];
  if (!s) return { notes, dropped: 'SyncfusionAccumulationChart has no series' };
  if (s.type !== undefined && s.type !== 'Pie') return { notes, dropped: `series type "${String(s.type)}" is not supported; a doughnut uses "Pie"` };
  if (typeof s.xName !== 'string' || typeof s.yName !== 'string') return { notes, dropped: 'xName and yName are required' };
  const why = rowsBindingProblem(s.dataSource, { xName: s.xName, yName: s.yName }, opts);
  if (why) return { notes, dropped: why };
  c.series = [{ ...s, type: 'Pie' }];
  return { notes };
}

/** Removes grid columns that can't receive data and formats that aren't allowed. Drops a grid left with no columns. */
function checkGrid(c: A2uiComponent, opts: GuardOptions): { notes: string[]; dropped?: string } {
  const notes: string[] = [];
  const bound = rowsBindingProblem(c.dataSource, {}, opts);
  if (bound) return { notes, dropped: bound };
  const columns = Array.isArray(c.columns) ? (c.columns as Record<string, unknown>[]) : [];
  const query = opts.queries?.[ROWS_PATH.exec((c.dataSource as { path: string }).path)![1]];
  const seen = new Set<string>();
  const kept = columns.filter((col, i) => {
    const field = col.field;
    const why = typeof field !== 'string' ? 'field is required'
      : seen.has(field) ? `"${field}" is shown twice`
      : query?.columns && !query.columns.includes(field) ? `"${field}" is not a column of ${query.tool}` : null;
    if (why) notes.push(`removed column ${i + 1}: ${why}`);
    else seen.add(field as string);
    return !why;
  });
  if (kept.length > GRID_MAX_COLUMNS) notes.push(`kept the first ${GRID_MAX_COLUMNS} of ${kept.length} columns`);
  c.columns = kept.slice(0, GRID_MAX_COLUMNS).map((col) => {
    if (col.format === undefined || (GRID_COLUMN_FORMATS as readonly unknown[]).includes(col.format)) return col;
    notes.push(`removed the format "${String(col.format)}" of column "${String(col.field)}"`);
    const { format: _f, ...rest } = col;
    return rest;
  });
  if (clearInvalidTextAlign(c.columns as Record<string, unknown>[])) notes.push('removed a textAlign that is not Left, Center or Right');
  return kept.length ? { notes } : { notes, dropped: 'SyncfusionDataGrid has no columns that can receive data' };
}

/**
 * A pivot table or heatmap adds its cells up itself, so it reads only a sales_matrix query, whose measures add up.
 * Returns the query's shape (when the plan is known), or why the binding can't work.
 */
function matrixQuery(dataSource: unknown, opts: GuardOptions): { name?: string; shape?: QueryShape; problem?: string } {
  const bound = rowsBindingProblem(dataSource, {}, opts);
  if (bound) return { problem: bound };
  const name = ROWS_PATH.exec((dataSource as { path: string }).path)![1];
  const shape = opts.queries?.[name];
  if (shape && shape.tool !== 'sales_matrix') return { problem: `"${name}" is a ${shape.tool} query; a pivot table or heatmap reads a sales_matrix query, whose cells add up` };
  return { name, shape };
}

/** A heatmap needs exactly two dimensions (one across, one down) and one measure for the colour. */
function checkHeatMap(c: A2uiComponent, opts: GuardOptions): { notes: string[]; dropped?: string } {
  const notes: string[] = [];
  const { name, shape, problem: why } = matrixQuery(c.dataSource, opts);
  if (why) return { notes, dropped: why };
  const s = (c.dataSourceSettings ?? {}) as Record<string, unknown>;
  const [x, y, value] = [s.xDataMapping, s.yDataMapping, s.valueMapping];
  if (typeof x !== 'string' || typeof y !== 'string' || typeof value !== 'string') return { notes, dropped: 'dataSourceSettings needs xDataMapping, yDataMapping and valueMapping' };
  if (x === y) return { notes, dropped: 'xDataMapping and yDataMapping must be two different dimensions' };
  const keys = shape?.keys;
  if (keys) {
    if (keys.length !== 2) return { notes, dropped: `a heatmap needs a sales_matrix query with exactly two dimensions; "${name}" has ${keys.length}` };
    if (!keys.includes(x) || !keys.includes(y)) return { notes, dropped: `xDataMapping and yDataMapping must be the dimensions of "${name}" (${keys.join(', ')})` };
    if (keys.includes(value) || (shape?.columns && !shape.columns.includes(value))) return { notes, dropped: `valueMapping "${value}" is not a measure of "${name}"` };
  }
  return { notes };
}

/** Keeps the pivot fields that are columns of the query (dimensions on rows and columns, measures in values). */
function checkPivot(c: A2uiComponent, opts: GuardOptions): { notes: string[]; dropped?: string } {
  const notes: string[] = [];
  const { name, shape, problem: why } = matrixQuery(c.dataSource, opts);
  if (why) return { notes, dropped: why };
  const s = (c.dataSourceSettings ?? {}) as Record<string, unknown>;
  const keys = shape?.keys;
  const measures = keys && shape?.columns ? shape.columns.filter((k) => !keys.includes(k)) : null;
  const used = new Set<string>();
  const fields = (axis: keyof typeof PIVOT_LIMITS) => {
    const list = Array.isArray(s[axis]) ? (s[axis] as Record<string, unknown>[]) : [];
    const kept = list.filter((f, i) => {
      const field = f.name;
      const reason = typeof field !== 'string' ? 'name is required'
        : used.has(field) ? `"${field}" is used twice`
        : axis === 'values' ? (measures && !measures.includes(field) ? `"${field}" is not a measure of "${name}"` : null)
        : keys && !keys.includes(field) ? `"${field}" is not a dimension of "${name}"` : null;
      if (reason) notes.push(`removed ${axis} field ${i + 1}: ${reason}`);
      else used.add(field as string);
      return !reason;
    });
    if (kept.length > PIVOT_LIMITS[axis]) notes.push(`kept the first ${PIVOT_LIMITS[axis]} of ${kept.length} ${axis} fields`);
    return kept.slice(0, PIVOT_LIMITS[axis]);
  };
  const settings = { rows: fields('rows'), columns: fields('columns'), values: fields('values') };
  if (!settings.rows.length) return { notes, dropped: 'SyncfusionPivotView has no row field that is a dimension of its query' };
  if (!settings.values.length) return { notes, dropped: 'SyncfusionPivotView has no value field that is a measure of its query' };
  c.dataSourceSettings = settings;
  return { notes };
}

/** Clears textAlign values other than Left, Center and Right; returns whether any was cleared. */
function clearInvalidTextAlign(columns: Record<string, unknown>[]): boolean {
  let changed = false;
  for (const col of columns) {
    if (col.textAlign !== undefined && !['Left', 'Center', 'Right'].includes(col.textAlign as string)) { delete col.textAlign; changed = true; }
  }
  return changed;
}

/** Component-specific checks, run after the allow-list. */
const CHECKS: Record<string, (c: A2uiComponent, opts: GuardOptions) => { notes: string[]; dropped?: string }> = {
  SyncfusionChart: checkChart,
  SyncfusionAccumulationChart: checkAccumulation,
  SyncfusionDataGrid: checkGrid,
  SyncfusionHeatMap: checkHeatMap,
  SyncfusionPivotView: checkPivot
};

/** Returns the components with only allowed props, plus a log of what was removed, dropped or adjusted. */
export function guardComponents(components: A2uiComponent[], opts: GuardOptions = {}): { components: A2uiComponent[]; log: GuardEntry[] } {
  const log: GuardEntry[] = [];
  const entry = (c: A2uiComponent) => {
    let e = log.find((x) => x.id === c.id);
    if (!e) { e = { id: c.id, component: c.component, removed: [] }; log.push(e); }
    return e;
  };
  const dropped = new Set<string>();
  const kept: A2uiComponent[] = [];
  for (const c of components) {
    const rule = ALLOW[c.component];
    if (!rule) {
      dropped.add(c.id);
      entry(c).dropped = `${c.component} is not in the catalog`;
      continue;
    }
    const removed: string[] = [];
    const cleaned = clean(c, rule, '', removed) as A2uiComponent;
    if (removed.length) entry(c).removed.push(...removed);
    const why = problem(cleaned, opts);
    if (why) {
      dropped.add(c.id);
      entry(c).dropped = why;
      continue;
    }
    const check = CHECKS[cleaned.component];
    if (check) {
      const chart = check(cleaned, opts);
      if (chart.notes.length) (entry(c).notes ??= []).push(...chart.notes);
      if (chart.dropped) {
        dropped.add(c.id);
        entry(c).dropped = chart.dropped;
        continue;
      }
    }
    kept.push(cleaned);
  }

  // A parent must not point at a dropped or undefined child. Ids still being written stay, as placeholders.
  const keptIds = new Set([...kept.map((c) => c.id), ...[...(opts.pending ?? [])].filter((id) => !components.some((c) => c.id === id))]);
  for (const c of kept) {
    if (Array.isArray(c.children)) {
      c.children = (c.children as unknown[]).filter((id): id is string => typeof id === 'string' && keptIds.has(id));
    }
    if (c.child !== undefined && (typeof c.child !== 'string' || !keptIds.has(c.child))) delete c.child;
  }

  // KPI rows: tiles only, at most five. A tile cut from a row is dropped too, so nothing unreferenced is streamed.
  const kindOf = new Map(kept.map((c) => [c.id, c.component]));
  const cut = new Set<string>();
  for (const c of kept) {
    if (c.component !== 'KpiRow' || !Array.isArray(c.children)) continue;
    const ids = c.children as string[];
    const notes: string[] = [];
    const tiles = ids.filter((id) => kindOf.get(id) === 'KpiTile' || (opts.pending?.has(id) && !kindOf.has(id)));
    if (tiles.length < ids.length) notes.push(`removed ${ids.length - tiles.length} child(ren) that aren't KpiTiles`);
    if (tiles.length > KPI_ROW_MAX) notes.push(`kept the first ${KPI_ROW_MAX} of ${tiles.length} tiles`);
    if (tiles.length < KPI_ROW_MIN && !opts.pending) notes.push(`only ${tiles.length} tile(s); a row is meant to hold ${KPI_ROW_MIN} to ${KPI_ROW_MAX}`);
    c.children = tiles.slice(0, KPI_ROW_MAX);
    for (const id of tiles.slice(KPI_ROW_MAX)) cut.add(id);
    if (notes.length) (entry(c).notes ??= []).push(...notes);
  }
  const referenced = new Set(kept.flatMap((c) => [...(Array.isArray(c.children) ? (c.children as string[]) : []), ...(typeof c.child === 'string' ? [c.child] : [])]));
  for (const c of kept) {
    if (cut.has(c.id) && !referenced.has(c.id)) entry(c).dropped = `over the KPI row limit of ${KPI_ROW_MAX} tiles`;
  }
  let result = kept.filter((c) => !(cut.has(c.id) && !referenced.has(c.id)));

  // Rows of panels are arranged by the layout rules: at most three panels, balanced spans, one height per row.
  result = checkLayout(result, (c, n) => { (entry(c).notes ??= []).push(`layout: ${n}`); });

  // Containers left without content are removed too, repeatedly, so nothing empty is streamed.
  const CONTAINERS = new Set(['Row', 'Section', 'KpiRow', 'Panel']);
  for (;;) {
    const ids = new Set([...result.map((c) => c.id), ...[...(opts.pending ?? [])].filter((id) => !kindOf.has(id))]);
    const empty = result.filter((c) => {
      if (!CONTAINERS.has(c.component)) return false;
      if (c.component === 'Panel') return typeof c.child !== 'string' || !ids.has(c.child);
      return !Array.isArray(c.children) || !(c.children as string[]).some((id) => ids.has(id));
    });
    if (!empty.length) break;
    for (const c of empty) entry(c).dropped ??= `${c.component} has no content left`;
    const gone = new Set(empty.map((c) => c.id));
    result = result.filter((c) => !gone.has(c.id));
    for (const c of result) {
      if (Array.isArray(c.children)) c.children = (c.children as string[]).filter((id) => !gone.has(id));
    }
  }
  return { components: result, log };
}

// Component presets: the host app's look, merged into each component after the guard.
// The model never sets these values; they come from the design tokens.
import { QUERY_DATA_ROOT, QUERY_META_ROOT } from '../constants.ts';
import type { A2uiComponent, GridFeatures } from '../types.ts';

export const SIZE_HEIGHT = { compact: 220, regular: 300, tall: 420 } as const;
export type PanelSize = keyof typeof SIZE_HEIGHT;

/** Chart colours, in order. Taken from the design tokens (accent blue first). */
export const PALETTE = ['#2457e6', '#7c5cf6', '#10b39a', '#f59e0b', '#8492ad'];

export const AXIS_TEXT = { color: '#5b6678', size: '12px', fontFamily: 'Inter, "Segoe UI", sans-serif' };
/** Space the Panel header takes above the chart, so the whole panel matches its size preset. */
const PANEL_CHROME = 64;

function chartPreset(c: A2uiComponent, size: PanelSize): A2uiComponent {
  const series = ((c.series as Record<string, unknown>[] | undefined) ?? []).map((s) => {
    const t = String(s.type ?? 'Column');
    const area = /Area/.test(t);
    const line = /Line|Spline/.test(t) && !area;
    return {
      ...s,
      ...(area ? { opacity: 0.2, border: { width: 2.4 } } : {}),
      ...(line ? { width: 2.4 } : {}),
      ...(t === 'Column' ? { columnWidth: 0.55, cornerRadius: { topLeft: 4, topRight: 4 } } : {}),
      ...(t === 'Bar' ? { columnWidth: 0.6, cornerRadius: { topRight: 4, bottomRight: 4 } } : {}),
      animation: { enable: true, duration: 600 }
    };
  });
  const xAxis = (c.primaryXAxis as Record<string, unknown> | undefined) ?? {};
  const yAxis = (c.primaryYAxis as Record<string, unknown> | undefined) ?? {};
  const legend = (c.legendSettings as Record<string, unknown> | undefined) ?? {};
  // In horizontal bars the value axis runs along the bottom, where long amounts would be cut short: fewer labels (about
  // one per 70 px), the edge labels moved inside the plot, and any label that still doesn't fit is hidden.
  const horizontal = series.some((s) => /Bar$/.test(String((s as Record<string, unknown>).type)));
  return {
    ...c,
    series,
    theme: 'Fluent2',
    palettes: PALETTE,
    background: 'transparent',
    width: '100%',
    height: `${SIZE_HEIGHT[size] - PANEL_CHROME}px`,
    chartArea: { border: { width: 0 } },
    // Room above the plot so the top axis label isn't clipped.
    margin: { left: 4, right: 12, top: 12, bottom: 0 },
    primaryXAxis: {
      valueType: 'Category',
      ...xAxis,
      majorGridLines: { width: 0 },
      majorTickLines: { width: 0 },
      // Long category names ("North America") wrap onto two lines in a narrow chart instead of being cut off.
      labelIntersectAction: 'Wrap',
      lineStyle: { width: 1, color: '#d5dce8' },
      labelStyle: AXIS_TEXT
    },
    primaryYAxis: {
      ...(horizontal ? { maximumLabels: 1.5, edgeLabelPlacement: 'Shift', labelIntersectAction: 'Hide' } : {}),
      ...yAxis,
      lineStyle: { width: 0 },
      majorTickLines: { width: 0 },
      majorGridLines: { width: 1, color: '#edf1f6' },
      labelStyle: AXIS_TEXT
    },
    legendSettings: {
      visible: series.length > 1,
      ...legend,
      position: 'Top',
      alignment: 'Near',
      textStyle: { ...AXIS_TEXT, color: '#334155' }
    },
    tooltip: { enable: true, shared: true },
    useGroupingSeparator: true
  };
}

/** A doughnut: one ring with a hole, the share of each slice in the tooltip, the legend beside it when there is room. */
function accumulationPreset(c: A2uiComponent, size: PanelSize, span: number): A2uiComponent {
  const series = ((c.series as Record<string, unknown>[] | undefined) ?? []).map((s) => ({
    ...s,
    type: 'Pie',
    innerRadius: '62%',
    radius: '88%',
    startAngle: 0,
    border: { width: 2, color: '#ffffff' },
    // A doughnut takes its colours from the series, not the chart.
    palettes: PALETTE,
    dataLabel: { visible: false },
    // No entry animation: it reveals the doughnut through a growing clip mask, and a redraw during it (the panel
    // resizing as the dashboard streams in) leaves the mask stuck, so only a sliver shows.
    animation: { enable: false }
  }));
  const legend = (c.legendSettings as Record<string, unknown> | undefined) ?? {};
  return {
    ...c,
    series,
    theme: 'Fluent2',
    background: 'transparent',
    width: '100%',
    height: `${SIZE_HEIGHT[size] - PANEL_CHROME}px`,
    enableSmartLabels: true,
    legendSettings: {
      visible: true,
      ...legend,
      position: span >= 6 ? 'Right' : 'Bottom',
      textStyle: { ...AXIS_TEXT, color: '#334155' }
    },
    tooltip: { enable: true, format: '${point.x}: <b>${point.y}</b> (${point.percentage}%)' },
    useGroupingSeparator: true
  };
}

const GRID_ROW_HEIGHT = 36;
/** Header row and pager, which share the panel with the rows. */
const GRID_CHROME = 42 + 48;
/** The filter row, when the account has one. */
const GRID_FILTER_ROW = 41;
/** Grid features for a caller that names none: sorting and paging only. */
const NO_GRID_FEATURES: GridFeatures = { filter: false, export: false };
/** Export actions a Panel shows above a grid when the account may export. */
const GRID_EXPORT_TOOLS = ['excel', 'csv'] as const;
const DATE = /(^|_)(date|day|first_order|last_order|period)$/;
const NAME = /^(customer|product)$/;

/**
 * Every column gets a width: ids, dates and numbers by the length of their values, so they are never cut off; text
 * columns a readable minimum, ending in an ellipsis with a tooltip when a value doesn't fit. When the panel has room
 * the grid stretches all columns in proportion; when the model picked more columns than fit, the grid scrolls
 * sideways. (A text column without a width shrinks to nothing next to fixed ones; the adapter ignores minWidth.)
 */
function columnWidth(field: string, format: unknown, header: string): number {
  const byValue = field === 'order_id' || field === 'rank' ? 80
    : DATE.test(field) ? 108
    : typeof format === 'string' && format.startsWith('C') ? 108
    : format !== undefined ? 84
    : NAME.test(field) ? 140 : 104;
  // The header label must fit on one line too, with room for the cell padding and the sort arrow.
  const byHeader = Math.ceil(header.length * 7.2) + 44;
  return Math.max(byValue, byHeader);
}
/** Columns whose values are amounts of money, counts or 0..1 rates, by name, for a format the model left out. */
const MONEY = /(^|_)(net|gross|discount|returns|returns_value|net_sales|lifetime_value|target|actual|variance|value|previous|delta)$/;
const COUNT = /(^|_)(units|orders|lines|rank|order_id|sold_units|returned_units)$/;
const RATE = /(^|_)(margin|return_rate|share|attainment|change_pct|variance_pct|previous_rate)$/;

/** Rows in the host look: horizontal lines, paging sized to the panel, sorting, numbers right-aligned and formatted. */
function gridPreset(c: A2uiComponent, size: PanelSize, features: GridFeatures): A2uiComponent {
  const bodyHeight = SIZE_HEIGHT[size] - PANEL_CHROME - GRID_CHROME - (features.filter ? GRID_FILTER_ROW : 0);
  const columns = ((c.columns as Record<string, unknown>[] | undefined) ?? []).map((col) => {
    const field = String(col.field);
    const format = col.format ?? (MONEY.test(field) ? 'C2' : RATE.test(field) ? 'P1' : COUNT.test(field) && field !== 'order_id' ? 'N0' : undefined);
    const numeric = format !== undefined || field === 'order_id';
    return {
      ...col,
      ...(format ? { format } : {}),
      ...(numeric ? { type: 'number', textAlign: col.textAlign ?? 'Right' } : {}),
      width: columnWidth(field, format, String(col.headerText ?? field)),
      allowSorting: true,
      // The filter row needs a filter object on every column: the published grid adapter passes `filter: undefined`
      // otherwise, which replaces the grid's default and breaks filtering. Text matches anywhere ("rope" finds
      // Europe); numbers match exactly unless the value starts with an operator (">1000").
      ...(features.filter ? { filter: numeric ? {} : { operator: 'contains' } } : {})
    };
  });
  return {
    ...c,
    columns,
    // The grid grows to fit one page of rows, so it never scrolls inside itself.
    height: 'auto',
    rowHeight: GRID_ROW_HEIGHT,
    gridLines: 'Horizontal',
    enableHover: true,
    allowSorting: true,
    allowPaging: true,
    pageSettings: { pageSize: Math.max(5, Math.floor(bodyHeight / GRID_ROW_HEIGHT)) },
    allowTextWrap: false,
    clipMode: 'EllipsisWithTooltip',
    // Account features: the filter row filters the loaded rows as you type; export loads the grid's Excel module,
    // and the Panel around the grid shows the download buttons.
    ...(features.filter ? { allowFiltering: true, filterSettings: { type: 'FilterBar', mode: 'Immediate' } } : {}),
    ...(features.export ? { allowExcelExport: true } : {})
  };
}

/** Readable names for sales_matrix columns, for pivot headers the model left without a caption. */
const FIELD_CAPTION: Record<string, string> = {
  net_sales: 'Net sales', gross_sales: 'Gross sales', discounts: 'Discounts', returns_value: 'Returns', units: 'Units', orders: 'Orders'
};
const fieldCaption = (name: string) => FIELD_CAPTION[name] ?? name.charAt(0).toUpperCase() + name.slice(1).replace(/_/g, ' ');
/** sales_matrix measures that are amounts of money; the rest are counts. */
const MONEY_MEASURE = /^(net_sales|gross_sales|discounts|returns_value)$/;
/** The heatmap's colour scale: the accent blue, from light (small values) to deep (large values). */
export const HEATMAP_SCALE = ['#e9effd', '#a9c0f5', '#5b86ee', '#2457e6', '#173a9c'];

/**
 * Heatmap in the host look: the accent-blue scale, rounded cells with white gaps, compact labels in each cell
 * ("$312K"), a legend and axis text in the app's font, sized to the panel. `valueFormat` tells the host adapter how
 * to write the numbers in cells and tooltips.
 */
function heatmapPreset(c: A2uiComponent, size: PanelSize, span: number): A2uiComponent {
  // span only places the legend: beside a wide heatmap, under a narrow one.
  const value = String((c.dataSourceSettings as Record<string, unknown> | undefined)?.valueMapping ?? '');
  return {
    ...c,
    theme: 'Fluent2',
    width: '100%',
    height: `${SIZE_HEIGHT[size] - PANEL_CHROME}px`,
    renderingMode: 'SVG',
    valueFormat: MONEY_MEASURE.test(value) ? 'currency' : 'number',
    paletteSettings: { type: 'Gradient', palette: HEATMAP_SCALE.map((color) => ({ color })) },
    // Cell labels in the app's font; the heatmap picks a label colour that reads on each cell's colour. The host
    // adapter hides them when the cells are too narrow to read.
    cellSettings: { showLabel: true, border: { width: 2, color: '#ffffff', radius: 4 }, textStyle: { size: '11px', fontWeight: '600', fontFamily: AXIS_TEXT.fontFamily } },
    legendSettings: { visible: true, position: span >= 8 ? 'Right' : 'Bottom', textStyle: AXIS_TEXT },
    xAxis: { textStyle: AXIS_TEXT, labelIntersectAction: 'Rotate45' },
    yAxis: { textStyle: AXIS_TEXT },
    showTooltip: true,
    allowSelection: false
  };
}

/**
 * Pivot table in the host look: every field named, money as whole dollars and counts as whole numbers, rows expanded
 * with subtotals and a grand total, sized to the panel (it scrolls inside itself). Download follows the account, as
 * for grids.
 */
function pivotPreset(c: A2uiComponent, size: PanelSize, features: GridFeatures): A2uiComponent {
  const s = (c.dataSourceSettings as Record<string, Record<string, unknown>[] | undefined> | undefined) ?? {};
  const named = (fields: Record<string, unknown>[] | undefined): Record<string, unknown>[] =>
    (fields ?? []).map((f) => ({ ...f, caption: typeof f.caption === 'string' && f.caption ? f.caption : fieldCaption(String(f.name)) }));
  const values = named(s.values);
  return {
    ...c,
    dataSourceSettings: {
      rows: named(s.rows),
      columns: named(s.columns),
      values,
      formatSettings: values.map((v) => ({ name: v.name, format: MONEY_MEASURE.test(String(v.name)) ? 'C0' : 'N0' })),
      expandAll: true,
      showSubTotals: true,
      showGrandTotals: true
    },
    width: '100%',
    height: SIZE_HEIGHT[size] - PANEL_CHROME,
    gridSettings: { columnWidth: 120, rowHeight: GRID_ROW_HEIGHT, gridLines: 'Horizontal' },
    showTooltip: true,
    enableValueSorting: true,
    ...(features.export ? { allowExcelExport: true } : {})
  };
}

/**
 * Applies presets. A chart or grid takes its height from the size of the Panel that holds it, and every grid and pivot
 * table gets the signed-in account's grid features.
 */
export function applyPresets(components: A2uiComponent[], grid: GridFeatures = NO_GRID_FEATURES): A2uiComponent[] {
  const sizeOf = new Map<string, PanelSize>();
  const spanOf = new Map<string, number>();
  for (const c of components) {
    if (c.component === 'Panel' && typeof c.child === 'string') {
      sizeOf.set(c.child, (c.size as PanelSize) in SIZE_HEIGHT ? (c.size as PanelSize) : 'regular');
      spanOf.set(c.child, typeof c.span === 'number' ? c.span : 12);
    }
  }
  const byId = new Map(components.map((c) => [c.id, c]));
  return components.map((c) => {
    const size = sizeOf.get(c.id) ?? 'regular';
    const span = spanOf.get(c.id) ?? 12;
    switch (c.component) {
      case 'SyncfusionChart': return chartPreset(span <= 4 ? barsForNarrow(c) : c, size);
      case 'SyncfusionAccumulationChart': return accumulationPreset(c, size, span);
      case 'SyncfusionDataGrid': return gridPreset(c, size, grid);
      case 'SyncfusionHeatMap': return heatmapPreset(c, size, span);
      case 'SyncfusionPivotView': return pivotPreset(c, size, grid);
      case 'Panel': return panelForTable(c, byId, grid);
      default: return c;
    }
  });
}

/**
 * A panel around a grid shows the server's line about the grid's rows ("Showing 500 of 1,240 matching orders"),
 * from /meta/<query>/footer, which the server writes only for queries that cap their rows. When the account may
 * export, a panel around a grid or a pivot table also shows the Excel and CSV download buttons.
 */
function panelForTable(panel: A2uiComponent, byId: Map<string, A2uiComponent>, grid: GridFeatures): A2uiComponent {
  const child = typeof panel.child === 'string' ? byId.get(panel.child) : undefined;
  const isGrid = child?.component === 'SyncfusionDataGrid';
  if (!isGrid && child?.component !== 'SyncfusionPivotView') {
    // Only a table has rows to download or count; nothing a document carries over gives a chart these.
    const { tools: _tools, footer: _footer, ...rest } = panel;
    return rest;
  }
  const path = (child.dataSource as { path?: unknown } | undefined)?.path;
  return {
    ...panel,
    ...(isGrid && typeof path === 'string' && path.startsWith(QUERY_DATA_ROOT) ? { footer: { path: `${QUERY_META_ROOT}${path.slice(QUERY_DATA_ROOT.length)}/footer` } } : {}),
    ...(grid.export ? { tools: [...GRID_EXPORT_TOOLS] } : {})
  };
}

/**
 * In a narrow panel, category names don't fit under columns, so columns turn into horizontal bars, and the value axis
 * hides labels that don't fit instead of cutting long amounts ($2,000,000) short.
 */
function barsForNarrow(c: A2uiComponent): A2uiComponent {
  const series = Array.isArray(c.series) ? (c.series as Record<string, unknown>[]) : [];
  if (!series.length || !series.every((s) => s.type === 'Column')) return c;
  const y = (c.primaryYAxis as Record<string, unknown> | undefined) ?? {};
  return { ...c, series: series.map((s) => ({ ...s, type: 'Bar' })), primaryYAxis: { ...y, edgeLabelPlacement: 'Hide', labelIntersectAction: 'Hide' } };
}

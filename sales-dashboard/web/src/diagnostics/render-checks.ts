// Render diagnostics: checks the rendered dashboard against what the server sent, using the real DOM.
// Covers catalog registration, nested rendering, design control, data binding, in-place updates and layout.
import { salesCatalog } from '../a2ui/catalog';
import { panelRenders } from '../a2ui/components/Panel';
import { tileRenders } from '../a2ui/components/KpiTile';
import { PALETTE } from '@sales/a2ui/component-presets';
import { formatValue, type KpiDatum } from '../lib/number-format';
import type { GuardEntry } from '@sales/a2ui/component-guard';

/** The /data/kpis value the server sent: the checks compare the tiles with it. */
export type KpiSet = { caption: string; metrics: Record<string, KpiDatum> };

export type Check = { name: string; status: 'pass' | 'fail' | 'wait'; detail: string };

const PANEL_IDS = ['panel-weekly-net-sales', 'panel-channels', 'panel-monthly-orders', 'panel-monthly-aov', 'panel-regions'];
const SECTION_IDS = ['section-headline', 'section-trends', 'section-mix'];
const TILE_IDS = ['kpi-net-sales', 'kpi-orders', 'kpi-average-order-value', 'kpi-units', 'kpi-gross-margin'];
const TILE_METRIC: Record<string, string> = { 'kpi-net-sales': 'net_sales', 'kpi-orders': 'orders', 'kpi-average-order-value': 'aov', 'kpi-units': 'units', 'kpi-gross-margin': 'margin' };
const SPARK_TILES = TILE_IDS.filter((id) => id !== 'kpi-gross-margin');
const norm = (c: string | null | undefined) => (c ?? '').trim().toLowerCase();
const txt = (el: Element | null | undefined) => (el?.textContent ?? '').trim();

export type Snapshot = {
  panel: Element | null;
  chart: Element | null;
  /**
   * How many data updates for the weekly chart's rows (/data/trend) the page has processed. A refresh adds one even
   * when the numbers are the same; the Syncfusion chart then skips redrawing because the new rows equal the old ones.
   */
  dataUpdates: number;
  path: string;
  renders: number;
  tile: Element | null;
  tileValue: string;
  tileRenders: number;
};


export function snapshot(root: HTMLElement, dataUpdates = 0): Snapshot {
  const panel = root.querySelector('[data-panel-id="panel-weekly-net-sales"]');
  const chart = panel?.querySelector('.e-chart') ?? null;
  const path = chart?.querySelector('[id$="_Series_0"]')?.getAttribute('d') ?? '';
  const tile = root.querySelector('[data-kpi-id="kpi-net-sales"]');
  return { panel, chart, dataUpdates, path, renders: panelRenders['panel-weekly-net-sales'] ?? 0, tile, tileValue: txt(tile?.querySelector('.a2-kpi__value [aria-hidden]')), tileRenders: tileRenders['kpi-net-sales'] ?? 0 };
}

function expectedTiles(kpis: KpiSet) {
  return { caption: kpis.caption, values: Object.fromEntries(TILE_IDS.map((id) => [id, formatValue(kpis.metrics[TILE_METRIC[id]].value, kpis.metrics[TILE_METRIC[id]].format)])) };
}

export function runChecks(root: HTMLElement, guardLog: GuardEntry[], kpis: KpiSet | undefined, before?: Snapshot, after?: Snapshot): Check[] {
  const panels = PANEL_IDS.map((id) => root.querySelector(`[data-panel-id="${id}"]`));
  const sections = SECTION_IDS.map((id) => root.querySelector(`[data-section-id="${id}"]`));
  const tiles = TILE_IDS.map((id) => root.querySelector(`[data-kpi-id="${id}"]`));
  const count = (xs: (Element | null)[]) => xs.filter(Boolean).length;

  // 1. Host app and Syncfusion components resolve from one catalog.
  const ours = ['Panel', 'Section', 'KpiRow', 'KpiTile'];
  const registered = ours.every((n) => salesCatalog.components.has(n)) && salesCatalog.components.has('SyncfusionChart');
  const allThere = count(panels) === PANEL_IDS.length && count(sections) === SECTION_IDS.length && count(tiles) === TILE_IDS.length;
  const c1: Check = {
    name: 'Custom catalog registration',
    status: registered && allThere ? 'pass' : 'fail',
    detail: `Catalog "${salesCatalog.id}" has ${salesCatalog.components.size} components incl. ${ours.join(', ')}. Rendered: ${count(sections)}/${SECTION_IDS.length} sections, ${count(tiles)}/${TILE_IDS.length} tiles, ${count(panels)}/${PANEL_IDS.length} panels.`
  };

  // 2. Real EJ2 charts in each Panel, real EJ2 sparklines in the tiles that asked for one.
  const withChart = panels.filter((p) => p?.querySelector('.e-chart svg')).length;
  const withSpark = SPARK_TILES.filter((id) => root.querySelector(`[data-kpi-id="${id}"] .a2-kpi__spark svg`)).length;
  const noSparkOnMargin = !root.querySelector('[data-kpi-id="kpi-gross-margin"] .a2-kpi__spark');
  const c2: Check = {
    name: 'Nested rendering',
    status: withChart === PANEL_IDS.length && withSpark === SPARK_TILES.length && noSparkOnMargin ? 'pass' : 'fail',
    detail: `${withChart}/${PANEL_IDS.length} panels hold a SyncfusionChart SVG; ${withSpark}/${SPARK_TILES.length} tiles hold a Syncfusion Sparkline; the margin tile, which turned it off, has ${noSparkOnMargin ? 'none' : 'one'}.`
  };

  // 3. The host app's look is applied, and no model-supplied styling reaches the page.
  const changes = guardLog.filter((e) => e.removed.length || e.dropped || e.notes?.length).length;
  const styled = [root.querySelector('[data-panel-id="panel-weekly-net-sales"]'), root.querySelector('[data-section-id="section-headline"]'), root.querySelector('[data-kpi-id="kpi-net-sales"]')]
    .some((el) => !!el && (el.getAttribute('style') ?? '').length > 0);
  const series0 = root.querySelector('[data-panel-id="panel-weekly-net-sales"] [id$="_Series_0"]');
  const paint = (v: string) => (v && v !== 'transparent' && v !== 'none' ? v : '');
  const colour = paint(norm(series0?.getAttribute('fill'))) || paint(norm(series0?.getAttribute('stroke')));
  const c3: Check = {
    name: 'Design control',
    status: !styled && colour === PALETTE[0] ? 'pass' : 'fail',
    detail: `First series colour ${colour || 'n/a'} (host palette: ${PALETTE[0]}); inline styles on panel, section or tile: ${styled ? 'found' : 'none'}. Server guard changes: ${changes}.`
  };

  // 4. Charts and tiles drew from rows the server sent in updateDataModel; tile numbers match that data exactly.
  const want = kpis ? expectedTiles(kpis) : { caption: '(no KPI data received)', values: {} as Record<string, string> };
  const shown = Object.fromEntries(TILE_IDS.map((id) => [id, txt(root.querySelector(`[data-kpi-id="${id}"] .a2-kpi__value [aria-hidden]`))]));
  const wrong = TILE_IDS.filter((id) => shown[id] !== want.values[id]);
  const caption = txt(root.querySelector('[data-section-id="section-headline"] .a2-section__desc'));
  const pointsDrawn = (before?.path ?? '').length > 40;
  const c4: Check = {
    name: 'Data binding',
    status: pointsDrawn && !wrong.length && caption === want.caption ? 'pass' : pointsDrawn ? 'fail' : 'wait',
    detail: !pointsDrawn ? 'Waiting for the data messages.'
      : `Charts drew from {path:"/data/…"} rows streamed by the server. Tiles show ${TILE_IDS.map((id) => shown[id]).join(' · ')}${wrong.length ? `; expected ${wrong.map((id) => `${id} ${want.values[id]}`).join(', ')}` : ', matching the sales_overview result the server sent'}. Section caption bound: "${caption}".`
  };

  // 5. A later data update (the same queries streamed again) reaches the charts and tiles without rebuilding them.
  let c5: Check = { name: 'Incremental update', status: 'wait', detail: 'Press "Refresh data" to stream the same queries again; the panels, charts and tiles should stay in place.' };
  if (before && after) {
    const samePanel = !!before.panel && before.panel === after.panel;
    const sameChart = !!before.chart && before.chart === after.chart;
    const sameTile = !!before.tile && before.tile === after.tile;
    const newData = after.dataUpdates > before.dataUpdates;
    const drawn = after.path.length > 40;
    const tileRight = after.tileValue === want.values['kpi-net-sales'];
    c5 = {
      name: 'Incremental update',
      status: samePanel && sameChart && sameTile && newData && drawn && tileRight ? 'pass' : 'fail',
      detail: `New rows in the data model: ${newData ? 'yes' : 'no'}; panel kept: ${samePanel ? 'yes' : 'no'}; chart kept: ${sameChart ? 'yes' : 'no'}; series drawn: ${drawn ? 'yes' : 'no'}. Net sales tile kept: ${sameTile ? 'yes' : 'no'}, showing ${after.tileValue}. Panel renders ${before.renders} → ${after.renders}.`
    };
  }
  return [c1, c2, c3, c4, c5, spanCheck(root)];
}

// 6. Spans give a consistent grid, and KPI tiles share their row evenly.
function spanCheck(root: HTMLElement): Check {
  const all = [...root.querySelectorAll<HTMLElement>('.a2-panel')];
  if (!all.length) return { name: 'Span layout', status: 'wait', detail: 'No panels yet.' };
  // A hidden dashboard (another tab is open) has no layout to measure; the checks run again when it is shown.
  if (!root.getClientRects().length) return { name: 'Span layout', status: 'wait', detail: 'Measured when the dashboard is on screen.' };
  const gap = parseFloat(getComputedStyle(root).getPropertyValue('--gap')) || 16;
  const problems: string[] = [];
  const shapes: string[] = [];
  const byRow = (els: HTMLElement[]) => {
    const rows = new Map<number, HTMLElement[]>();
    for (const el of els) {
      const top = Math.round(el.getBoundingClientRect().top);
      rows.set(top, [...(rows.get(top) ?? []), el]);
    }
    return [...rows.values()];
  };
  for (const panels of byRow(all)) {
    const full = panels[0].parentElement!.getBoundingClientRect().width;
    const spans = panels.map((p) => Number(getComputedStyle(p).getPropertyValue('--span')) || 12);
    shapes.push(spans.join('+'));
    const heights = new Set(panels.map((p) => Math.round(p.getBoundingClientRect().height)));
    if (heights.size > 1) problems.push(`row ${spans.join('+')} has uneven heights`);
    panels.forEach((p, i) => {
      const want = ((full + gap) * spans[i]) / 12 - gap;
      if (Math.abs(p.getBoundingClientRect().width - want) > 2) problems.push(`${p.dataset.panelId} is ${Math.round(p.getBoundingClientRect().width)}px, span ${spans[i]} wants ${Math.round(want)}px`);
    });
    const used = panels.reduce((n, p) => n + p.getBoundingClientRect().width, 0) + gap * (panels.length - 1);
    if (spans.reduce((a, b) => a + b, 0) === 12 && Math.abs(used - full) > 3) problems.push(`row ${spans.join('+')} leaves ${Math.round(full - used)}px`);
  }

  // KPI tiles: same height everywhere; same width within a line, unless a line has fewer tiles that share it out.
  const tiles = [...root.querySelectorAll<HTMLElement>('.a2-kpirow .a2-kpi')];
  const tileLines = byRow(tiles);
  const tileShape = tileLines.map((l) => l.length).join('+');
  if (new Set(tiles.map((t) => Math.round(t.getBoundingClientRect().height))).size > 1) problems.push('KPI tiles have uneven heights');
  for (const line of tileLines) {
    if (new Set(line.map((t) => Math.round(t.getBoundingClientRect().width))).size > 1) problems.push(`KPI line of ${line.length} has uneven widths`);
  }
  const rowEl = root.querySelector<HTMLElement>('.a2-kpirow');
  if (rowEl && tiles.some((t) => t.getBoundingClientRect().right > rowEl.getBoundingClientRect().right + 1)) problems.push('a KPI tile overflows its row');
  const clipped = tiles.filter((t) => { const v = t.querySelector<HTMLElement>('.a2-kpi__value'); return !!v && v.scrollWidth > v.clientWidth + 1; });
  if (clipped.length) problems.push(`${clipped.length} KPI value(s) clipped`);
  const cut = tiles.filter((t) => [...t.querySelectorAll<HTMLElement>('.a2-kpi__label, .a2-kpi__cmp')].some((el) => el.scrollWidth > el.clientWidth + 1));
  if (cut.length) problems.push(`${cut.length} KPI tile(s) with a cut-off label or comparison (${cut.map((t) => t.dataset.kpiId).join(', ')})`);

  // Each Syncfusion chart and sparkline fills its container, also after a reflow.
  const unfitted = [...root.querySelectorAll<HTMLElement>('.a2-panel__body, .a2-kpi__spark')].flatMap((box) => {
    const svg = box.querySelector('svg');
    if (!svg) return [];
    const diff = Math.abs(svg.getBoundingClientRect().width - box.getBoundingClientRect().width);
    return diff > 4 ? [`${(box.closest('[data-panel-id]') as HTMLElement | null)?.dataset.panelId ?? (box.closest('[data-kpi-id]') as HTMLElement | null)?.dataset.kpiId} off by ${Math.round(diff)}px`] : [];
  });
  if (unfitted.length) problems.push(`charts not filling their box: ${unfitted.join(', ')}`);

  // Syncfusion trims axis labels that don't fit with "...": none should be.
  const trimmedLabels = [...root.querySelectorAll('.a2-panel .e-chart text')].map((t) => txt(t)).filter((t) => t.endsWith('...'));
  if (trimmedLabels.length) problems.push(`chart labels cut off: ${trimmedLabels.slice(0, 4).join(', ')}`);

  const surface = root.getBoundingClientRect().width;
  return {
    name: 'Span layout',
    status: problems.length ? 'fail' : 'pass',
    detail: problems.length ? problems.join('; ') : `Surface ${Math.round(surface)}px wide. Panel rows ${shapes.join(' · ')} line up with their spans; KPI tiles in lines of ${tileShape}, even sizes, no clipped values or labels; no chart label cut off; every chart and sparkline fills its box.`
  };
}

// Dashboard thumbnail model: a faithful miniature of a saved dashboard, drawn from its document alone.
// A saved dashboard keeps its layout and queries, never its numbers, and may be opened by an account in another data
// scope, so the thumbnail never shows data. It reproduces the structure instead: the title bar, each section heading,
// the KPI row with its real tile labels, every panel at its real span with its real title, and a glyph for the real
// component and series types. Shapes are pseudo-random, seeded by component id, so each thumbnail is stable but varied.
// This file is pure (no React, no DOM) so the layout can be tested; DashboardThumbnail.tsx draws it.
import type { DashboardDocument } from '@sales/a2ui/types';

// -------------------------------------------------------------------------------------------------------- Types
export type SeriesKind = 'line' | 'area' | 'column' | 'bar' | 'scatter';
export type PanelSize = 'compact' | 'regular' | 'tall';

export type ThumbnailSeries = {
  /** Drawing kind derived from the Syncfusion series type. */
  kind: SeriesKind;
  /** The series type as written in the document, for example "SplineArea". */
  type: string;
  stacked: boolean;
  /** Placeholder heights between 0 and 1, one per category. Never data. */
  values: number[];
};

export type ThumbnailGlyph =
  | { kind: 'chart'; series: ThumbnailSeries[] }
  | { kind: 'doughnut'; slices: number[] }
  | { kind: 'grid'; columns: string[]; rows: number[][] }
  | { kind: 'heatmap'; cols: number; rows: number; cells: number[] }
  | { kind: 'pivot'; cols: number; rows: number; cells: number[] }
  | { kind: 'sparkline'; values: number[] }
  | { kind: 'other' };

export type ThumbnailPanel = { id: string; title: string; subtitle: string; span: number; size: PanelSize; changed: boolean; glyph: ThumbnailGlyph };
export type ThumbnailTile = { id: string; label: string; changed: boolean; valueWidth: number; sparkline: number[] | null };

export type ThumbnailBlock =
  | { type: 'section'; id: string; title: string; description: string; changed: boolean }
  | { type: 'kpis'; id: string; tiles: ThumbnailTile[] }
  | { type: 'row'; id: string; panels: ThumbnailPanel[] };

export type ThumbnailModel = { title: string; blocks: ThumbnailBlock[]; changedCount: number };

type Component = {
  id: string; component: string; children?: string[]; child?: string; span?: unknown; size?: unknown;
  title?: unknown; subtitle?: unknown; description?: unknown; label?: unknown; sparkline?: unknown;
  data?: { path?: unknown }; series?: { type?: unknown }[]; columns?: { headerText?: unknown; field?: unknown }[];
};

// ------------------------------------------------------------------------------------------- Seeded randomness
/** FNV-1a hash of a string, as an unsigned 32-bit seed. */
function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32: a small deterministic generator returning numbers in [0, 1). */
function seededRandom(seed: number | string): () => number {
  let a = typeof seed === 'string' ? seedOf(seed) : seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (rnd: () => number, lo: number, hi: number) => lo + (hi - lo) * rnd();
const count = (rnd: () => number, lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** A gentle upward random walk between 0.2 and 0.95, for lines and areas. */
function walk(rnd: () => number, n: number): number[] {
  let v = between(rnd, 0.3, 0.55);
  const drift = between(rnd, 0, 0.035);
  return Array.from({ length: n }, () => {
    v = Math.min(0.95, Math.max(0.2, v + drift + between(rnd, -0.13, 0.13)));
    return round(v);
  });
}

const heights = (rnd: () => number, n: number, lo = 0.3, hi = 1) => Array.from({ length: n }, () => round(between(rnd, lo, hi)));

// ------------------------------------------------------------------------------------------------ Document walk
/** Readable names for the headline metrics a KpiTile can bind to, as the server's metric glossary names them. */
const KPI_METRIC_LABELS: Record<string, string> = {
  net_sales: 'Net sales', orders: 'Orders', aov: 'Average order value', units: 'Units sold', margin: 'Gross margin'
};

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const humanize = (id: string) => {
  const words = id.replace(/^(kpi|panel|chart|grid|tile)-/, '').replace(/[-_]+/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : id;
};

function tileLabel(c: Component): string {
  const label = text(c.label);
  if (label) return label;
  const metric = text(c.data?.path).split('/').pop() ?? '';
  return KPI_METRIC_LABELS[metric] ?? humanize(c.id);
}

/** Drawing kind for a Syncfusion chart series type. */
export function seriesKind(type: string): SeriesKind {
  if (/Bar$/.test(type)) return 'bar';
  if (/Area/.test(type)) return 'area';
  if (/Line|Spline/.test(type)) return 'line';
  if (/Scatter|Bubble/.test(type)) return 'scatter';
  return 'column';
}

function glyphOf(c: Component | undefined, size: PanelSize): ThumbnailGlyph {
  if (!c) return { kind: 'other' };
  const rnd = seededRandom(c.id);
  switch (c.component) {
    case 'SyncfusionChart': {
      const list = (c.series?.length ? c.series : [{ type: 'Column' }]).slice(0, 4);
      const kinds = list.map((s) => seriesKind(text(s.type) || 'Column'));
      const categorical = kinds.some((k) => k === 'column' || k === 'bar');
      const n = kinds.every((k) => k === 'bar') ? count(rnd, 4, 6) : categorical ? count(rnd, 5, 8) : count(rnd, 9, 13);
      const base = categorical ? heights(rnd, n, 0.35, 1) : walk(rnd, n);
      const series = list.map((s, i) => {
        const type = text(s.type) || 'Column';
        const values = i === 0 ? base : base.map((v) => round(Math.min(1, Math.max(0.12, v * between(rnd, 0.62, 0.9) + between(rnd, -0.06, 0.06)))));
        return { kind: kinds[i], type, stacked: type.startsWith('Stacking'), values };
      });
      return { kind: 'chart', series };
    }
    case 'SyncfusionAccumulationChart': {
      const n = count(rnd, 3, 5);
      const raw = Array.from({ length: n }, (_, i) => between(rnd, 0.6, 1.4) / (1 + i * 0.35));
      const total = raw.reduce((a, b) => a + b, 0);
      return { kind: 'doughnut', slices: raw.map((v) => round(v / total)) };
    }
    case 'SyncfusionDataGrid':
    case 'SyncfusionGrid': {
      const columns = (Array.isArray(c.columns) && c.columns.length ? c.columns : Array.from({ length: count(rnd, 4, 5) }, (): { headerText?: unknown; field?: unknown } => ({})))
        .slice(0, 7)
        .map((col) => text(col.headerText) || humanize(text(col.field)));
      const rowCount = size === 'tall' ? 8 : size === 'compact' ? 4 : 6;
      return { kind: 'grid', columns, rows: Array.from({ length: rowCount }, () => columns.map(() => round(between(rnd, 0.35, 0.9)))) };
    }
    case 'SyncfusionHeatMap': {
      const cols = count(rnd, 6, 9);
      const rows = count(rnd, 4, 5);
      return { kind: 'heatmap', cols, rows, cells: Array.from({ length: cols * rows }, () => Math.floor(rnd() * 5)) };
    }
    case 'SyncfusionPivotView': {
      const cols = count(rnd, 3, 4);
      const rows = count(rnd, 4, 6);
      return { kind: 'pivot', cols, rows, cells: Array.from({ length: cols * rows }, () => round(between(rnd, 0.3, 0.9))) };
    }
    default:
      if (/Sparkline/.test(c.component)) return { kind: 'sparkline', values: walk(rnd, count(rnd, 9, 13)) };
      return { kind: 'other' };
  }
}

const sizeOf = (v: unknown): PanelSize => (v === 'compact' || v === 'tall' ? v : 'regular');
const spanOf = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Math.min(12, Math.max(2, Number.isFinite(n) && n > 0 ? Math.round(n) : fallback));
};

/** Builds the thumbnail model of a dashboard. Ids in `changed` (panels, their components, tiles, rows, sections) are highlighted. */
export function dashboardThumbnail(doc: DashboardDocument, changed: string[] = []): ThumbnailModel {
  const byId = new Map((doc.components as unknown as Component[]).map((c) => [c.id, c]));
  const touched = new Set(changed);
  const blocks: ThumbnailBlock[] = [];
  const seen = new Set<string>();

  const panelOf = (id: string, fallbackSpan: number, rowTouched: boolean): ThumbnailPanel | null => {
    const c = byId.get(id);
    if (!c) return null;
    if (c.component === 'Panel') {
      const inner = c.child ? byId.get(c.child) : undefined;
      const size = sizeOf(c.size);
      return {
        id, title: text(c.title), subtitle: text(c.subtitle), span: spanOf(c.span, 12), size,
        changed: rowTouched || touched.has(id) || (!!c.child && touched.has(c.child)), glyph: glyphOf(inner, size)
      };
    }
    // A component placed straight in a row, without a panel frame.
    return { id, title: text(c.title), subtitle: '', span: spanOf(c.span, fallbackSpan), size: 'regular', changed: rowTouched || touched.has(id), glyph: glyphOf(c, 'regular') };
  };

  const walkId = (id: string, parentTouched: boolean) => {
    const c = byId.get(id);
    if (!c || seen.has(id)) return;
    seen.add(id);
    const self = parentTouched || touched.has(id);
    switch (c.component) {
      case 'Section':
        blocks.push({ type: 'section', id, title: text(c.title), description: text(c.description), changed: touched.has(id) });
        for (const k of c.children ?? []) walkId(k, self);
        return;
      case 'KpiRow': {
        const tiles = (c.children ?? []).map((t) => byId.get(t)).filter((t): t is Component => !!t).map((t) => {
          const rnd = seededRandom(t.id);
          return {
            id: t.id, label: tileLabel(t), changed: self || touched.has(t.id), valueWidth: round(between(rnd, 0.45, 0.75)),
            sparkline: t.sparkline === false ? null : walk(rnd, 8)
          };
        });
        if (tiles.length) blocks.push({ type: 'kpis', id, tiles });
        return;
      }
      case 'KpiTile':
        blocks.push({ type: 'kpis', id, tiles: [{ id, label: tileLabel(c), changed: self, valueWidth: 0.6, sparkline: c.sparkline === false ? null : walk(seededRandom(id), 8) }] });
        return;
      case 'Row': {
        const kids = c.children ?? [];
        const fallback = Math.max(3, Math.floor(12 / Math.max(1, kids.length)));
        const panels = kids.map((k) => panelOf(k, fallback, self)).filter((p): p is ThumbnailPanel => !!p);
        // Rows wrap like the 12-column grid they render into.
        let line: ThumbnailPanel[] = [];
        let used = 0;
        const flush = () => { if (line.length) blocks.push({ type: 'row', id: blocks.some((b) => b.id === id) ? `${id}#${blocks.length}` : id, panels: line }); line = []; used = 0; };
        for (const p of panels) {
          if (used + p.span > 12) flush();
          line.push(p);
          used += p.span;
        }
        flush();
        return;
      }
      case 'Panel': {
        const p = panelOf(id, 12, parentTouched);
        if (p) blocks.push({ type: 'row', id, panels: [p] });
        return;
      }
      default:
        if (c.component.startsWith('Syncfusion') || /Sparkline/.test(c.component)) {
          const p = panelOf(id, 12, parentTouched);
          if (p) blocks.push({ type: 'row', id, panels: [p] });
          return;
        }
        for (const k of c.children ?? []) walkId(k, self);
        if (c.child) walkId(c.child, self);
    }
  };

  walkId(byId.has('root') ? 'root' : (doc.components[0] as unknown as Component | undefined)?.id ?? 'root', false);

  const changedCount = blocks.reduce((n, b) => n + (b.type === 'row' ? b.panels.filter((p) => p.changed).length : b.type === 'kpis' ? b.tiles.filter((t) => t.changed).length : 0), 0);
  return { title: doc.title, blocks, changedCount };
}

/** Every glyph in the model, in reading order, as a short kind name ("line", "column", "doughnut", "grid", …). */
export function glyphKinds(model: ThumbnailModel): string[] {
  return model.blocks.flatMap((b) => (b.type === 'row' ? b.panels.map((p) => (p.glyph.kind === 'chart' ? p.glyph.series.map((s) => s.kind).join('+') : p.glyph.kind)) : []));
}

// ------------------------------------------------------------------------------------------------------- Layout
export type ThumbnailVariant = 'card' | 'preview';
export type Rect = { x: number; y: number; w: number; h: number };

export type ThumbnailMetrics = {
  width: number; height: number; pad: number; gap: number; radius: number;
  titleH: number; titleFont: number; sectionH: number; sectionFont: number;
  kpiH: number; kpiFont: number; panelTitleFont: number; rowMin: number; rowMax: number;
  /** Whether panel titles, subtitles and grid headers are drawn as text (otherwise as placeholder bars). */
  labels: boolean;
};

/** Virtual sizes. The card is drawn at about 300×170 and the history preview at about 640×360, so text stays legible. */
export const THUMBNAIL_METRICS: Record<ThumbnailVariant, ThumbnailMetrics> = {
  card: { width: 280, height: 158, pad: 7, gap: 4, radius: 3.5, titleH: 14, titleFont: 7.6, sectionH: 8, sectionFont: 5.6, kpiH: 23, kpiFont: 4.8, panelTitleFont: 4.8, rowMin: 18, rowMax: 58, labels: false },
  preview: { width: 640, height: 360, pad: 14, gap: 8, radius: 7, titleH: 26, titleFont: 12.5, sectionH: 17, sectionFont: 9.5, kpiH: 46, kpiFont: 7.6, panelTitleFont: 8.2, rowMin: 46, rowMax: 140, labels: true }
};

const SIZE_WEIGHT: Record<PanelSize, number> = { compact: 1, regular: 1.25, tall: 1.6 };

/** Shortens text to fit a width at a font size, with an ellipsis. Width is estimated at 0.56 em per character. */
export function fitText(value: string, width: number, fontSize: number): string {
  const max = Math.floor(width / (fontSize * 0.56));
  if (max <= 0) return '';
  if (value.length <= max) return value;
  return max <= 1 ? '…' : `${value.slice(0, max - 1).trimEnd()}…`;
}

export type LaidOutSection = { id: string; x: number; y: number; title: string; description: string; changed: boolean };
export type LaidOutTile = { tile: ThumbnailTile; rect: Rect; label: string };
export type LaidOutPanel = { panel: ThumbnailPanel; rect: Rect; title: string; subtitle: string; body: Rect };

export type ThumbnailLayout = {
  metrics: ThumbnailMetrics;
  /** Total drawn height; larger than metrics.height when the dashboard is taller than the frame (the rest is cropped). */
  height: number;
  clipped: boolean;
  title: { rect: Rect; text: string };
  sections: LaidOutSection[];
  tiles: LaidOutTile[];
  panels: LaidOutPanel[];
};

/**
 * Places every part of the model in the variant's virtual frame. Panel rows share the space left after fixed parts.
 * `aspect` (width ÷ height of the frame on screen) widens or narrows the virtual frame so a card fills its box
 * without cropping the sides; it is clamped so text keeps its size.
 */
export function layoutThumbnail(model: ThumbnailModel, variant: ThumbnailVariant, aspect?: number): ThumbnailLayout {
  const base = THUMBNAIL_METRICS[variant];
  const m = aspect && Number.isFinite(aspect) && aspect > 0
    ? { ...base, width: Math.round(Math.min(base.width * 1.9, Math.max(base.width * 0.8, base.height * aspect))) }
    : base;
  const inner = m.width - m.pad * 2;
  const blockH = (b: ThumbnailBlock) => (b.type === 'section' ? m.sectionH : b.type === 'kpis' ? m.kpiH : 0);
  const weightOf = (b: ThumbnailBlock) => (b.type === 'row' ? Math.max(...b.panels.map((p) => SIZE_WEIGHT[p.size])) : 0);

  const fixed = m.pad * 2 + m.titleH + model.blocks.reduce((s, b) => s + blockH(b) + (b.type === 'section' ? m.gap / 2 : m.gap), 0);
  const totalWeight = model.blocks.reduce((s, b) => s + weightOf(b), 0);
  const unit = totalWeight ? (m.height - fixed) / totalWeight : 0;
  const rowH = (w: number) => Math.min(m.rowMax * w, Math.max(m.rowMin * w, unit * w));

  const sections: LaidOutSection[] = [];
  const tiles: LaidOutTile[] = [];
  const panels: LaidOutPanel[] = [];
  const title = { rect: { x: 0, y: 0, w: m.width, h: m.pad + m.titleH }, text: fitText(model.title, m.width * 0.62, m.titleFont) };
  let y = m.pad + m.titleH + m.gap;

  for (const b of model.blocks) {
    if (b.type === 'section') {
      const titleText = fitText(b.title, inner * (m.labels ? 0.55 : 0.9), m.sectionFont);
      const used = titleText.length * m.sectionFont * 0.56 + m.sectionFont;
      sections.push({ id: b.id, x: m.pad, y: y + m.sectionH * 0.72, title: titleText, description: m.labels && b.description ? fitText(b.description, inner - used, m.sectionFont * 0.82) : '', changed: b.changed });
      y += m.sectionH + m.gap / 2;
    } else if (b.type === 'kpis') {
      const n = b.tiles.length;
      const w = (inner - m.gap * (n - 1)) / n;
      b.tiles.forEach((tile, i) => {
        tiles.push({ tile, rect: { x: m.pad + i * (w + m.gap), y, w, h: m.kpiH }, label: fitText(tile.label, w - m.kpiFont * 2.2, m.kpiFont) });
      });
      y += m.kpiH + m.gap;
    } else {
      const h = rowH(weightOf(b));
      const col = (inner - m.gap * 11) / 12;
      let x = m.pad;
      for (const panel of b.panels) {
        const w = col * panel.span + m.gap * (panel.span - 1);
        const headH = m.panelTitleFont * (m.labels && panel.subtitle && h > m.rowMin * 1.3 ? 3.3 : 2.2);
        const ip = m.panelTitleFont * 0.9;
        panels.push({
          panel, rect: { x, y, w, h },
          title: fitText(panel.title, w - ip * 2, m.panelTitleFont),
          subtitle: m.labels && headH > m.panelTitleFont * 3 ? fitText(panel.subtitle, w - ip * 2, m.panelTitleFont * 0.82) : '',
          body: { x: x + ip, y: y + headH, w: Math.max(4, w - ip * 2), h: Math.max(4, h - headH - ip) }
        });
        x += w + m.gap;
      }
      y += h + m.gap;
    }
  }
  const height = Math.max(m.height, y - m.gap + m.pad);
  return { metrics: m, height, clipped: height > m.height + 0.5, title, sections, tiles, panels };
}

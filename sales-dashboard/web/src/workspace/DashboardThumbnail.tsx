// Draws a dashboard thumbnail: a miniature of the real layout (title bar, sections, KPI tiles, panels at their spans)
// with a glyph for each real component and series type, in the host chart palette. No numbers are drawn; see
// dashboard-thumbnail.ts for why. Changed panels (History) are outlined in the accent colour.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardDocument } from '@sales/a2ui/types';
import { HEATMAP_SCALE, PALETTE } from '@sales/a2ui/component-presets';
import {
  dashboardThumbnail, layoutThumbnail,
  type Rect, type ThumbnailGlyph, type ThumbnailLayout, type ThumbnailMetrics, type ThumbnailSeries, type ThumbnailVariant
} from './dashboard-thumbnail';

const INK = '#0f172a';
const INK_2 = '#334155';
const INK_3 = '#5b6678';
const LINE = '#e3e8f1';
const GRID_LINE = '#edf1f6';
const BAR = '#dfe5ef';
const ACCENT = '#2457e6';

const f = (n: number) => Math.round(n * 100) / 100;

function linePath(values: number[], r: Rect, centered: boolean): string {
  const n = values.length;
  const step = centered ? r.w / n : r.w / Math.max(1, n - 1);
  return values.map((v, i) => `${i ? 'L' : 'M'}${f(r.x + (centered ? step * (i + 0.5) : step * i))} ${f(r.y + r.h - v * r.h)}`).join(' ');
}

function ChartGlyph({ series, r, m }: { series: ThumbnailSeries[]; r: Rect; m: ThumbnailMetrics }) {
  const allBars = series.every((s) => s.kind === 'bar');
  const categorical = series.some((s) => s.kind === 'column' || s.kind === 'bar');
  const stroke = m.labels ? 1.6 : 0.9;
  const gridCount = r.h > 24 ? 3 : r.h > 12 ? 2 : 0;
  const plot: Rect = { x: r.x, y: r.y + r.h * 0.06, w: r.w, h: r.h * 0.92 };
  const guides = Array.from({ length: gridCount }, (_, i) => {
    const y = f(plot.y + (plot.h * i) / gridCount);
    return allBars
      ? <line key={i} x1={f(r.x + (r.w * (i + 1)) / (gridCount + 1))} x2={f(r.x + (r.w * (i + 1)) / (gridCount + 1))} y1={r.y} y2={r.y + r.h} stroke={GRID_LINE} strokeWidth={0.6} />
      : <line key={i} x1={r.x} x2={r.x + r.w} y1={y} y2={y} stroke={GRID_LINE} strokeWidth={0.6} />;
  });

  if (allBars) {
    // Horizontal bars, one row per category; several series group or stack.
    const n = Math.min(series[0].values.length, Math.max(2, Math.floor(r.h / (m.labels ? 9 : 4.5))));
    const band = r.h / n;
    const stacked = series.some((s) => s.stacked);
    const labelW = m.labels ? Math.min(r.w * 0.22, 40) : r.w * 0.14;
    const area: Rect = { x: r.x + labelW, y: r.y, w: r.w - labelW, h: r.h };
    return (
      <g>
        {guides}
        {Array.from({ length: n }, (_, i) => {
          const y = area.y + band * i;
          const labels = <rect key="l" x={r.x} y={f(y + band * 0.38)} width={f(labelW * (0.45 + series[0].values[i] * 0.4))} height={f(Math.max(1, band * 0.22))} rx={0.5} fill={BAR} />;
          if (stacked) {
            let x = area.x;
            const total = series.reduce((s, sr) => s + sr.values[i], 0);
            return <g key={i}>{labels}{series.map((s, k) => { const w = (area.w * 0.95 * s.values[i]) / Math.max(total, 1.2); const el = <rect key={k} x={f(x)} y={f(y + band * 0.18)} width={f(w)} height={f(band * 0.64)} fill={PALETTE[k % PALETTE.length]} />; x += w; return el; })}</g>;
          }
          const bh = (band * 0.68) / series.length;
          return <g key={i}>{labels}{series.map((s, k) => <rect key={k} x={f(area.x)} y={f(y + band * 0.16 + bh * k)} width={f(area.w * 0.95 * s.values[i])} height={f(bh)} rx={Math.min(1.5, bh / 3)} fill={PALETTE[k % PALETTE.length]} />)}</g>;
        })}
      </g>
    );
  }

  const columns = series.filter((s) => s.kind === 'column' || s.kind === 'bar');
  const others = series.filter((s) => s.kind !== 'column' && s.kind !== 'bar');
  const n = categorical ? Math.min(columns[0].values.length, Math.max(3, Math.floor(r.w / (m.labels ? 10 : 6)))) : series[0].values.length;
  const band = plot.w / n;
  const stacked = columns.some((s) => s.stacked);
  const colour = (s: ThumbnailSeries) => PALETTE[series.indexOf(s) % PALETTE.length];

  return (
    <g>
      {guides}
      <line x1={r.x} x2={r.x + r.w} y1={f(plot.y + plot.h)} y2={f(plot.y + plot.h)} stroke={LINE} strokeWidth={0.7} />
      {categorical ? Array.from({ length: n }, (_, i) => {
        const x0 = plot.x + band * i + band * 0.18;
        const bw = band * 0.64;
        if (stacked) {
          let top = plot.y + plot.h;
          const total = columns.reduce((s, c) => s + c.values[i], 0);
          return <g key={i}>{columns.map((c, k) => { const h = (plot.h * 0.95 * c.values[i]) / Math.max(total, 1.4); top -= h; return <rect key={k} x={f(x0)} y={f(top)} width={f(bw)} height={f(h)} fill={colour(c)} />; })}</g>;
        }
        const w = bw / columns.length;
        return <g key={i}>{columns.map((c, k) => { const h = plot.h * 0.95 * c.values[i]; return <rect key={k} x={f(x0 + w * k)} y={f(plot.y + plot.h - h)} width={f(Math.max(0.6, w - (columns.length > 1 ? w * 0.12 : 0)))} height={f(h)} rx={Math.min(1.2, w / 4)} fill={colour(c)} />; })}</g>;
      }) : null}
      {others.map((s, k) => {
        const values = s.values.slice(0, n);
        const d = linePath(values, plot, categorical);
        const c = colour(s);
        if (s.kind === 'scatter') {
          const step = plot.w / values.length;
          return <g key={k}>{values.map((v, i) => <circle key={i} cx={f(plot.x + step * (i + 0.5))} cy={f(plot.y + plot.h - v * plot.h)} r={m.labels ? 2.2 : 1.2} fill={c} opacity={0.8} />)}</g>;
        }
        const area = s.kind === 'area'
          ? <path d={`${d} L${f(categorical ? plot.x + plot.w - band / 2 : plot.x + plot.w)} ${f(plot.y + plot.h)} L${f(categorical ? plot.x + band / 2 : plot.x)} ${f(plot.y + plot.h)} Z`} fill={c} opacity={0.16} />
          : null;
        return (
          <g key={k}>
            {area}
            <path d={d} fill="none" stroke={c} strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={k > 0 && s.kind === 'line' && others.length > 1 ? `${stroke * 2.5} ${stroke * 1.8}` : undefined} />
          </g>
        );
      })}
    </g>
  );
}

function arc(cx: number, cy: number, ro: number, ri: number, a0: number, a1: number): string {
  const p = (r: number, a: number) => `${f(cx + r * Math.sin(a))} ${f(cy - r * Math.cos(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(ro, a0)} A${f(ro)} ${f(ro)} 0 ${large} 1 ${p(ro, a1)} L${p(ri, a1)} A${f(ri)} ${f(ri)} 0 ${large} 0 ${p(ri, a0)} Z`;
}

function Glyph({ glyph, r, m }: { glyph: ThumbnailGlyph; r: Rect; m: ThumbnailMetrics }) {
  switch (glyph.kind) {
    case 'chart':
      return <ChartGlyph series={glyph.series} r={r} m={m} />;
    case 'doughnut': {
      const legend = r.w > r.h * 1.7;
      const ro = Math.min(legend ? r.w * 0.5 : r.w, r.h) / 2 * 0.94;
      const cx = legend ? r.x + r.w * 0.28 : r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      let a = 0;
      const gapA = glyph.slices.length > 1 ? 0.03 : 0;
      const lh = Math.min(r.h / (glyph.slices.length + 0.5), m.labels ? 10 : 5);
      return (
        <g>
          {glyph.slices.map((s, i) => { const a0 = a; a += s * Math.PI * 2; return <path key={i} d={arc(cx, cy, ro, ro * 0.62, a0 + gapA, a - gapA)} fill={PALETTE[i % PALETTE.length]} />; })}
          {legend ? glyph.slices.map((s, i) => {
            const y = cy - (lh * glyph.slices.length) / 2 + lh * i + lh * 0.25;
            const x = r.x + r.w * 0.6;
            return <g key={`l${i}`}><rect x={f(x)} y={f(y)} width={f(lh * 0.5)} height={f(lh * 0.5)} rx={0.8} fill={PALETTE[i % PALETTE.length]} /><rect x={f(x + lh * 0.8)} y={f(y + lh * 0.12)} width={f(Math.min(r.w * 0.3, r.w * (0.12 + s * 0.4)))} height={f(lh * 0.26)} rx={0.6} fill={BAR} /></g>;
          }) : null}
        </g>
      );
    }
    case 'grid': {
      const cols = glyph.columns.length;
      const rowH = m.labels ? Math.max(7, r.h / (glyph.rows.length + 1)) : Math.max(3.4, r.h / (glyph.rows.length + 1));
      const rows = Math.max(1, Math.min(glyph.rows.length, Math.floor(r.h / rowH) - 1));
      const cw = r.w / cols;
      const font = Math.min(m.panelTitleFont * 0.78, rowH * 0.62);
      return (
        <g>
          <rect x={r.x} y={r.y} width={r.w} height={f(rowH)} rx={1} fill="#eef2f8" />
          {glyph.columns.map((name, c) => {
            const label = m.labels ? name.slice(0, Math.floor((cw - 3) / (font * 0.56))) : '';
            return label
              ? <text key={c} x={f(r.x + cw * c + 2)} y={f(r.y + rowH * 0.68)} fontSize={f(font)} fontWeight={600} fill={INK_3}>{label}</text>
              : <rect key={c} x={f(r.x + cw * c + cw * 0.12)} y={f(r.y + rowH * 0.38)} width={f(cw * 0.5)} height={f(rowH * 0.24)} rx={0.5} fill="#b8c3d6" />;
          })}
          {glyph.rows.slice(0, rows).map((row, i) => {
            const y = r.y + rowH * (i + 1);
            return (
              <g key={i}>
                <line x1={r.x} x2={r.x + r.w} y1={f(y + rowH)} y2={f(y + rowH)} stroke={GRID_LINE} strokeWidth={0.5} />
                {row.map((w, c) => {
                  const bw = cw * 0.7 * w;
                  const right = c > 0;
                  return <rect key={c} x={f(right ? r.x + cw * (c + 1) - bw - cw * 0.12 : r.x + cw * c + cw * 0.12)} y={f(y + rowH * 0.4)} width={f(bw)} height={f(rowH * 0.22)} rx={0.5} fill={c === 0 ? '#c9d2e2' : BAR} />;
                })}
              </g>
            );
          })}
        </g>
      );
    }
    case 'heatmap': {
      const labelW = r.w * 0.12;
      const cw = (r.w - labelW) / glyph.cols;
      const ch = r.h / glyph.rows;
      const g = Math.min(cw, ch) * 0.1;
      return (
        <g>
          {Array.from({ length: glyph.rows }, (_, i) => <rect key={`l${i}`} x={r.x} y={f(r.y + ch * i + ch * 0.38)} width={f(labelW * 0.7)} height={f(Math.max(0.8, ch * 0.2))} rx={0.5} fill={BAR} />)}
          {glyph.cells.map((v, i) => <rect key={i} x={f(r.x + labelW + cw * (i % glyph.cols) + g / 2)} y={f(r.y + ch * Math.floor(i / glyph.cols) + g / 2)} width={f(cw - g)} height={f(ch - g)} rx={f(Math.min(1.6, g * 1.5))} fill={HEATMAP_SCALE[v] ?? HEATMAP_SCALE[0]} />)}
        </g>
      );
    }
    case 'pivot': {
      const first = r.w * 0.3;
      const cw = (r.w - first) / (glyph.cols + 1);
      const rows = glyph.rows + 2;
      const rh = r.h / rows;
      return (
        <g>
          <rect x={r.x} y={r.y} width={r.w} height={f(rh)} rx={1} fill="#e6ebf4" />
          <rect x={r.x} y={f(r.y + rh * (rows - 1))} width={r.w} height={f(rh)} rx={1} fill="#eef2f8" />
          {Array.from({ length: rows }, (_, i) => (
            <g key={i}>
              {i > 0 ? <line x1={r.x} x2={r.x + r.w} y1={f(r.y + rh * i)} y2={f(r.y + rh * i)} stroke={GRID_LINE} strokeWidth={0.5} /> : null}
              <rect x={f(r.x + (i > 0 && i < rows - 1 ? first * 0.12 : first * 0.05))} y={f(r.y + rh * i + rh * 0.38)} width={f(first * (i === 0 ? 0.4 : 0.55))} height={f(rh * 0.24)} rx={0.5} fill={i === 0 || i === rows - 1 ? '#a6b3c9' : '#c9d2e2'} />
              {Array.from({ length: glyph.cols + 1 }, (_, c) => {
                const v = i === 0 ? 0.55 : i === rows - 1 || c === glyph.cols ? 0.8 : glyph.cells[((i - 1) * glyph.cols + c) % glyph.cells.length];
                const bw = cw * 0.7 * v;
                return <rect key={c} x={f(r.x + first + cw * (c + 1) - bw - cw * 0.1)} y={f(r.y + rh * i + rh * 0.38)} width={f(bw)} height={f(rh * 0.24)} rx={0.5} fill={i === 0 || i === rows - 1 || c === glyph.cols ? '#a6b3c9' : BAR} />;
              })}
            </g>
          ))}
          <line x1={f(r.x + first)} x2={f(r.x + first)} y1={r.y} y2={r.y + r.h} stroke={LINE} strokeWidth={0.6} />
        </g>
      );
    }
    case 'sparkline':
      return <path d={linePath(glyph.values, { x: r.x, y: r.y + r.h * 0.2, w: r.w, h: r.h * 0.6 }, false)} fill="none" stroke={PALETTE[0]} strokeWidth={m.labels ? 1.6 : 0.9} strokeLinejoin="round" />;
    default:
      return <g>{[0.9, 0.7, 0.8, 0.5].map((w, i) => <rect key={i} x={r.x} y={f(r.y + (r.h / 5) * (i + 0.6))} width={f(r.w * w)} height={f(Math.max(1, r.h / 14))} rx={0.6} fill={BAR} />)}</g>;
  }
}

function Thumbnail({ layout }: { layout: ThumbnailLayout }) {
  const m = layout.metrics;
  const { title } = layout;
  const toolbar = [0, 1, 2].map((i) => m.width - m.pad - i * m.titleH * 0.95 - m.titleH * 0.7);
  return (
    <svg className="tn-svg" viewBox={`0 0 ${m.width} ${f(layout.height)}`} preserveAspectRatio="xMidYMin slice" role="presentation" fontFamily="Inter, 'Segoe UI', system-ui, sans-serif">
      <rect width={m.width} height={f(layout.height)} fill="#f5f8fe" />
      {/* Title bar */}
      <rect x={0} y={0} width={m.width} height={f(title.rect.h)} fill="#ffffff" />
      <line x1={0} x2={m.width} y1={f(title.rect.h)} y2={f(title.rect.h)} stroke={LINE} strokeWidth={0.6} />
      <rect x={m.pad} y={f(m.pad + m.titleH * 0.18 - m.pad * 0.5)} width={f(m.titleH * 0.62)} height={f(m.titleH * 0.62)} rx={f(m.titleH * 0.16)} fill={ACCENT} />
      <text x={f(m.pad + m.titleH * 0.9)} y={f(m.pad * 0.5 + m.titleH * 0.62)} fontSize={m.titleFont} fontWeight={700} fill={INK}>{title.text}</text>
      {toolbar.map((x, i) => <rect key={i} x={f(x)} y={f(m.pad * 0.5 + m.titleH * 0.2)} width={f(m.titleH * 0.75)} height={f(m.titleH * 0.55)} rx={f(m.titleH * 0.15)} fill={i === 0 ? '#e8eefc' : '#f0f3f8'} />)}

      {layout.sections.map((s) => (
        <text key={s.id} x={f(s.x)} y={f(s.y)} fontSize={m.sectionFont} fontWeight={700} fill={s.changed ? ACCENT : INK_2}>
          {s.title}
          {s.description ? <tspan dx={m.sectionFont * 0.7} fontSize={f(m.sectionFont * 0.82)} fontWeight={400} fill={INK_3}>{s.description}</tspan> : null}
        </text>
      ))}

      {layout.tiles.map(({ tile, rect: r, label }) => {
        const p = m.kpiFont * 1.1;
        return (
          <g key={tile.id}>
            <rect x={f(r.x)} y={f(r.y)} width={f(r.w)} height={f(r.h)} rx={m.radius} fill={tile.changed ? '#f4f7ff' : '#ffffff'} stroke={tile.changed ? ACCENT : LINE} strokeWidth={tile.changed ? 1.1 : 0.6} />
            <text x={f(r.x + p)} y={f(r.y + p + m.kpiFont * 0.8)} fontSize={m.kpiFont} fontWeight={600} fill={INK_3}>{label}</text>
            <rect x={f(r.x + p)} y={f(r.y + r.h * 0.5)} width={f((r.w - p * 2) * tile.valueWidth * (tile.sparkline ? 0.7 : 1))} height={f(r.h * 0.17)} rx={f(r.h * 0.05)} fill={INK} opacity={0.82} />
            <rect x={f(r.x + p)} y={f(r.y + r.h * 0.78)} width={f((r.w - p * 2) * 0.3)} height={f(r.h * 0.07)} rx={0.5} fill={BAR} />
            {tile.sparkline ? <path d={linePath(tile.sparkline, { x: r.x + r.w * 0.64, y: r.y + r.h * 0.5, w: r.w * 0.36 - p, h: r.h * 0.32 }, false)} fill="none" stroke={PALETTE[0]} strokeWidth={m.labels ? 1.2 : 0.7} strokeLinejoin="round" /> : null}
          </g>
        );
      })}

      {layout.panels.map(({ panel, rect: r, title: panelTitle, subtitle, body }) => {
        const ip = m.panelTitleFont * 0.9;
        return (
          <g key={panel.id}>
            <rect x={f(r.x)} y={f(r.y)} width={f(r.w)} height={f(r.h)} rx={m.radius} fill={panel.changed ? '#f4f7ff' : '#ffffff'} stroke={panel.changed ? ACCENT : LINE} strokeWidth={panel.changed ? (m.labels ? 1.6 : 1.1) : 0.6} />
            {m.labels && panelTitle
              ? <text x={f(r.x + ip)} y={f(r.y + ip + m.panelTitleFont * 0.75)} fontSize={m.panelTitleFont} fontWeight={700} fill={INK}>{panelTitle}</text>
              : <rect x={f(r.x + ip)} y={f(r.y + ip * 0.9)} width={f(Math.min(r.w - ip * 2, Math.max(8, (panelTitle.length || 10) * m.panelTitleFont * 0.5)))} height={f(m.panelTitleFont * 0.55)} rx={0.8} fill="#c3cddd" />}
            {subtitle ? <text x={f(r.x + ip)} y={f(r.y + ip + m.panelTitleFont * 2.05)} fontSize={f(m.panelTitleFont * 0.82)} fill={INK_3}>{subtitle}</text> : null}
            {panel.changed && m.labels && r.w > 90 ? (
              <g>
                <rect x={f(r.x + r.w - 44)} y={f(r.y + 5)} width={38} height={12} rx={6} fill={ACCENT} />
                <text x={f(r.x + r.w - 25)} y={f(r.y + 13.4)} fontSize={7} fontWeight={700} fill="#ffffff" textAnchor="middle">Changed</text>
              </g>
            ) : null}
            <Glyph glyph={panel.glyph} r={body} m={m} />
          </g>
        );
      })}
    </svg>
  );
}

type Props = {
  document: DashboardDocument;
  /** "card" for the Saved dashboards grid (about 300×170), "preview" for History (about 640×360, with labels). */
  variant?: ThumbnailVariant;
  /** Component ids a follow-up changed; their panels and tiles are highlighted. */
  changed?: string[];
  className?: string;
};

/** A miniature of a dashboard's real layout, drawn from its document. Decorative: the caller names the dashboard. */
export function DashboardThumbnail({ document, variant = 'card', changed, className }: Props) {
  const key = changed?.join('|') ?? '';
  const box = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState<number | undefined>(undefined);

  // A card fills its box: the virtual frame takes the box's shape (rounded, so small resizes do not redraw).
  useEffect(() => {
    const el = box.current;
    if (variant !== 'card' || !el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setAspect(Math.round((width / height) * 20) / 20);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [variant]);

  const model = useMemo(
    () => dashboardThumbnail(document, changed),
    // `changed` is compared by value so a new array with the same ids does not redraw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [document, key]
  );
  const layout = useMemo(() => layoutThumbnail(model, variant, variant === 'card' ? aspect : undefined), [model, variant, aspect]);
  return (
    <div ref={box} className={`tn tn-${variant}${layout.clipped ? ' tn-clipped' : ''}${className ? ` ${className}` : ''}`} aria-hidden="true">
      <Thumbnail layout={layout} />
    </div>
  );
}

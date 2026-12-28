// Draws a dashboard outline: KPI tiles, chart and grid shapes in their panel spans. Changed panels are highlighted.
import type { OutlineCell, OutlineRow } from './dashboard-outline';

function Glyph({ kind }: { kind: OutlineCell['kind'] }) {
  switch (kind) {
    case 'kpi': return <span className="og-kpi"><i /><b /></span>;
    case 'line': return <svg viewBox="0 0 60 24" preserveAspectRatio="none"><path d="M0 20 10 14 20 16 30 8 40 11 50 4 60 7" /></svg>;
    case 'bar': return <span className="og-bars">{[60, 85, 45, 70, 35].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</span>;
    case 'doughnut': return <span className="og-ring" />;
    case 'grid': return <span className="og-grid">{[0, 1, 2, 3].map((i) => <i key={i} />)}</span>;
    case 'heatmap': return <span className="og-heat">{[4, 3, 4, 2, 3, 4, 3, 2, 3, 1, 2, 3, 1, 1, 2, 1, 1, 2].map((v, i) => <i key={i} className={`h${v}`} />)}</span>;
    case 'pivot': return <span className="og-pivot">{Array.from({ length: 16 }, (_, i) => <i key={i} />)}</span>;
    default: return <span className="og-other" />;
  }
}

export function DashboardOutline({ rows, labels = false, className }: { rows: OutlineRow[]; labels?: boolean; className?: string }) {
  return (
    <div className={`outline${className ? ` ${className}` : ''}`} aria-hidden="true">
      {rows.map((row, r) => (
        <div key={r} className="og-row">
          {row.map((cell) => (
            <div key={cell.id} className={`og-cell og-${cell.kind}${cell.changed ? ' changed' : ''}`} style={{ flexGrow: cell.span }}>
              {labels && cell.title ? <small>{cell.title}</small> : null}
              <Glyph kind={cell.kind} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

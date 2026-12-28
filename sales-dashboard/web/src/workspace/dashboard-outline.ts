// A small outline of a dashboard, drawn from its components, for thumbnails and the history preview: one row per row of
// panels, with each panel's span, kind and whether a change touched it.
import type { DashboardDocument } from '@sales/a2ui/types';

export type OutlineCell = { id: string; span: number; kind: 'kpi' | 'line' | 'bar' | 'doughnut' | 'grid' | 'heatmap' | 'pivot' | 'other'; title: string; changed: boolean };
export type OutlineRow = OutlineCell[];

type Component = { id: string; component: string; children?: string[]; child?: string; span?: number; title?: unknown; series?: { type?: string }[] };

function kindOf(c: Component | undefined): OutlineCell['kind'] {
  if (!c) return 'other';
  if (c.component === 'SyncfusionDataGrid' || c.component === 'SyncfusionGrid') return 'grid';
  if (c.component === 'SyncfusionAccumulationChart') return 'doughnut';
  if (c.component === 'SyncfusionHeatMap') return 'heatmap';
  if (c.component === 'SyncfusionPivotView') return 'pivot';
  if (c.component === 'SyncfusionChart') return /Line|Spline|Area/.test(c.series?.[0]?.type ?? '') ? 'line' : 'bar';
  return 'other';
}

/** Rows of the dashboard in order. A KPI row counts as one full-width cell per tile group. */
export function dashboardOutline(doc: DashboardDocument, changed: string[] = []): OutlineRow[] {
  const byId = new Map((doc.components as Component[]).map((c) => [c.id, c]));
  const touched = new Set(changed);
  const rows: OutlineRow[] = [];
  const walk = (id: string) => {
    const c = byId.get(id);
    if (!c) return;
    if (c.component === 'KpiRow') {
      const tiles = c.children ?? [];
      const span = Math.max(2, Math.floor(12 / Math.max(1, tiles.length)));
      rows.push(tiles.map((t) => ({ id: t, span, kind: 'kpi', title: '', changed: touched.has(t) || touched.has(c.id) })));
      return;
    }
    if (c.component === 'Row') {
      const cells = (c.children ?? []).map((pid) => {
        const panel = byId.get(pid);
        const inner = panel?.child ? byId.get(panel.child) : undefined;
        return {
          id: pid, span: Math.min(12, Math.max(3, Number(panel?.span) || 6)), kind: kindOf(inner),
          title: typeof panel?.title === 'string' ? panel.title : '',
          changed: touched.has(pid) || (!!panel?.child && touched.has(panel.child))
        } satisfies OutlineCell;
      });
      if (cells.length) rows.push(cells);
      return;
    }
    for (const child of c.children ?? []) walk(child);
    if (c.child) walk(c.child);
  };
  walk('root');
  return rows;
}

/** How many charts, grids and tiles a dashboard has. */
export const partCount = (doc: DashboardDocument) =>
  (doc.components as Component[]).filter((c) => c.component.startsWith('Syncfusion') || c.component === 'KpiTile').length;

/** Readable names for changed component ids: the title of the panel or section they sit in, without repeats. */
export function changedNames(doc: DashboardDocument, ids: string[]): string[] {
  const list = doc.components as (Component & { title?: unknown })[];
  const owner = new Map<string, string>();
  for (const c of list) {
    const title = typeof c.title === 'string' ? c.title : '';
    if (!title) continue;
    owner.set(c.id, title);
    if (c.child) owner.set(c.child, title);
    if (c.component === 'Section') for (const k of c.children ?? []) if (!owner.has(k)) owner.set(k, `${title} row`);
  }
  const tile = (id: string) => (id.startsWith('kpi-') ? `${id.slice(4).replace(/-/g, ' ')} tile` : null);
  const names = ids.map((id) => owner.get(id) ?? tile(id) ?? id.replace(/--r\d+$/, '').replace(/-/g, ' '));
  return [...new Set(names)];
}

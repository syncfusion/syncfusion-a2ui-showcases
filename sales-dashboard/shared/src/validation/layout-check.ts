// The layout check: rows of panels are arranged by fixed rules, whatever the model wrote. A row holds one to three
// panels, the spans come from a short list of balanced shapes, panels in a row share a height, and a data grid never
// sits squeezed in a row of three; a heatmap or pivot table takes the wide side of a row of two. Each change is noted
// in the guard log so the Build log can show it.
import type { A2uiComponent } from '../types.ts';

/** The balanced row shapes, by number of panels. The first is the default when the model's spans don't fit. */
const ROW_SHAPES: Record<number, number[][]> = {
  1: [[12]],
  2: [[6, 6], [8, 4], [4, 8]],
  3: [[4, 4, 4]]
};
const MAX_PANELS_PER_ROW = 3;

/** The named dashboard shapes the model picks from, listed in its prompt. */
export const DASHBOARD_SHAPES = [
  { name: 'overview', rows: 'KPIs, then 8+4 (trend and a breakdown), then 12 (a grid or a wide chart)' },
  { name: 'comparison', rows: 'KPIs, then 6+6 (the same measure two ways), then 12' },
  { name: 'breakdown', rows: 'KPIs, then 4+4+4 (three breakdowns), then 12' },
  { name: 'trend', rows: 'KPIs, then 12 (one wide trend), then 6+6' },
  { name: 'detail', rows: 'KPIs, then 12 (a grid of rows), optionally 6+6 above it' }
] as const;

type Note = (c: A2uiComponent, note: string) => void;

/** Components that show rows and columns of values. */
const TABLES: ReadonlySet<string> = new Set(['SyncfusionDataGrid', 'SyncfusionPivotView']);
/** Components whose cells don't fit in a third of the row. */
const NEEDS_ROOM: ReadonlySet<string> = new Set(['SyncfusionHeatMap', 'SyncfusionPivotView']);

const spanOf = (c: A2uiComponent) => (typeof c.span === 'number' ? c.span : 12);
const sameShape = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The shape for a row: the model's spans when they are one of the allowed shapes, otherwise the closest one. */
export function shapeFor(spans: number[]): number[] {
  const shapes = ROW_SHAPES[spans.length] ?? ROW_SHAPES[1];
  const exact = shapes.find((s) => sameShape(s, spans));
  if (exact) return exact;
  if (spans.length === 2) return spans[0] > spans[1] ? [8, 4] : spans[0] < spans[1] ? [4, 8] : [6, 6];
  return shapes[0];
}

/**
 * Rearranges rows of panels in place and returns the components (new rows included). Only Rows whose children are
 * all Panels are touched; anything else is left as the guard already checked it.
 */
export function checkLayout(components: A2uiComponent[], note: Note): A2uiComponent[] {
  const byId = new Map(components.map((c) => [c.id, c]));
  const parentOf = new Map<string, A2uiComponent>();
  for (const c of components) for (const id of Array.isArray(c.children) ? (c.children as string[]) : []) parentOf.set(id, c);
  const added: A2uiComponent[] = [];

  for (const row of [...components]) {
    if (row.component !== 'Row' || !Array.isArray(row.children)) continue;
    const panels = (row.children as string[]).map((id) => byId.get(id)).filter((c): c is A2uiComponent => !!c && c.component === 'Panel');
    if (!panels.length || panels.length !== (row.children as string[]).length) continue;

    // A grid or pivot table gets a row of its own when it shares a row with two or more other panels.
    const isGrid = (p: A2uiComponent) => typeof p.child === 'string' && TABLES.has(byId.get(p.child)?.component ?? '');
    const groups: A2uiComponent[][] = [];
    const grids = panels.length > 2 ? panels.filter(isGrid) : [];
    const rest = panels.filter((p) => !grids.includes(p));
    for (let i = 0; i < rest.length; i += MAX_PANELS_PER_ROW) groups.push(rest.slice(i, i + MAX_PANELS_PER_ROW));
    for (const g of grids) groups.push([g]);
    if (grids.length) note(row, `moved ${grids.length} grid panel(s) to a row of their own`);
    if (rest.length > MAX_PANELS_PER_ROW) note(row, `split ${rest.length} panels into rows of at most ${MAX_PANELS_PER_ROW}`);

    const rows = groups.map((group, i) => {
      if (i === 0) {
        row.children = group.map((p) => p.id);
        return row;
      }
      let id = `${row.id}-${i + 1}`;
      while (byId.has(id)) id = `${id}-x`;
      const next: A2uiComponent = { id, component: 'Row', children: group.map((p) => p.id) };
      byId.set(id, next);
      added.push(next);
      return next;
    });
    const parent = parentOf.get(row.id);
    if (parent && rows.length > 1) {
      const list = parent.children as string[];
      list.splice(list.indexOf(row.id) + 1, 0, ...rows.slice(1).map((r) => r.id));
    }

    for (const r of rows) {
      const ps = (r.children as string[]).map((id) => byId.get(id)!);
      const before = ps.map(spanOf);
      let after = shapeFor(before);
      // A heatmap or pivot table needs room for its cells: in a row of two it takes the wide side.
      const roomy = ps.map((p) => typeof p.child === 'string' && NEEDS_ROOM.has(byId.get(p.child)?.component ?? ''));
      if (ps.length === 2 && roomy[0] !== roomy[1] && after[roomy.indexOf(true)] === 4) after = [after[1], after[0]];
      if (!sameShape(before, after)) {
        ps.forEach((p, i) => { p.span = after[i]; });
        note(r === row ? row : r, `spans ${before.join('+')} → ${after.join('+')}`);
      }
      const sizes = new Set(ps.map((p) => p.size ?? 'regular'));
      if (sizes.size > 1) {
        const size = ps.some((p) => p.size === 'tall') ? 'tall' : 'regular';
        ps.forEach((p) => { p.size = size; });
        note(r === row ? row : r, `panels share one height: ${size}`);
      }
    }
  }
  return [...components, ...added];
}

// How tall a pivot table needs to be for its rows, so a short table ends where its rows end.

type Field = { name?: string };
/** Heights the pivot table draws at: each header level, each row, and the horizontal scrollbar under the cells. */
const HEADER_LEVEL = 37;
const ROW = 36;
const SCROLLBAR = 24;

/**
 * The height the table needs for these rows, with every row expanded: the first row field's values, the pairs of the
 * first and second (when there are two), and the grand total; plus a header level for the column field and one for the
 * measures. A short table then ends where its rows end instead of leaving its scrollbar halfway down the panel.
 */
export function pivotHeight(rows: Record<string, unknown>[], settings: { rows?: Field[]; columns?: Field[]; values?: Field[] }, max: number): number {
  const [first, second] = (settings.rows ?? []).map((f) => String(f.name));
  const distinct = (key: (r: Record<string, unknown>) => string) => new Set(rows.map(key)).size;
  const bodyRows = (first ? distinct((r) => String(r[first])) : 0) + (second ? distinct((r) => `${String(r[first])}\u0000${String(r[second])}`) : 0) + 1;
  const levels = ((settings.columns ?? []).length ? 1 : 0) + ((settings.values ?? []).length > 1 || !(settings.columns ?? []).length ? 1 : 0);
  return Math.min(max, levels * HEADER_LEVEL + bodyRows * ROW + SCROLLBAR);
}

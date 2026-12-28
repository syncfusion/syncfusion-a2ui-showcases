// Whether the dashboard on screen is saved. A saved dashboard opened again is on a new surface, so a match is decided by
// its layout and queries, never by the surface id.
import type { DashboardDocument } from '@sales/a2ui/types';

export type SaveState =
  /** This layout is saved as it is. */
  | { kind: 'saved'; id: string }
  /** It was saved, and has changed since: saving updates that copy. */
  | { kind: 'changed'; id: string }
  /** Never saved. */
  | { kind: 'unsaved' };

/** JSON with object keys sorted, so two copies compare equal whatever order their keys were stored in. */
const canonical = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

/**
 * The parts of a dashboard a save keeps, in a form two copies can be compared by. The server stores the layout as
 * Postgres jsonb, which reorders object keys, so the comparison sorts them.
 */
export const layoutSignature = (d: Pick<DashboardDocument, 'title' | 'components' | 'queries'>): string =>
  canonical({ title: d.title, components: d.components, queries: d.queries });

/**
 * The save state of `doc`, given the account's saved dashboards and the saved copy this dashboard came from or was last
 * saved as (`savedId`). The server checks a layout again when it stores it, so the stored copy can differ in small ways
 * from the one on screen: `savedAs` holds the signature of what the page saved, by saved id, and matches as well.
 */
export function saveStateOf(
  doc: DashboardDocument | null,
  saved: { id: string; document: DashboardDocument }[],
  savedId: string | null,
  savedAs: Readonly<Record<string, string>> = {}
): SaveState {
  if (!doc) return { kind: 'unsaved' };
  const sig = layoutSignature(doc);
  const own = savedId ? saved.find((s) => s.id === savedId) : undefined;
  if (own) return layoutSignature(own.document) === sig || savedAs[own.id] === sig ? { kind: 'saved', id: own.id } : { kind: 'changed', id: own.id };
  const same = saved.find((s) => layoutSignature(s.document) === sig);
  return same ? { kind: 'saved', id: same.id } : { kind: 'unsaved' };
}

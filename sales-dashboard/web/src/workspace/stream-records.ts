// What the page keeps about each A2UI message it receives: the message itself, a short label, its size and when it
// arrived. The Building view's message stream, its replay and the "How it was built" log all read these.

export type StreamRecord = {
  /** 1-based position in the current build. */
  n: number;
  kind: 'createSurface' | 'updateComponents' | 'updateDataModel' | 'deleteSurface' | 'other';
  label: string;
  /** Size of the message as sent, in bytes. */
  bytes: number;
  /** Milliseconds since the request started. */
  at: number;
  message: Record<string, unknown>;
};

export function toRecord(m: Record<string, unknown>, n: number, at: number): StreamRecord {
  const bytes = new TextEncoder().encode(JSON.stringify(m)).length;
  if (m.createSurface) return { n, kind: 'createSurface', label: 'createSurface', bytes, at, message: m };
  if (m.updateComponents) {
    const count = (m.updateComponents as { components: unknown[] }).components.length;
    return { n, kind: 'updateComponents', label: `updateComponents · ${count} ${count === 1 ? 'component' : 'components'}`, bytes, at, message: m };
  }
  if (m.updateDataModel) {
    const u = m.updateDataModel as { path: string; value: unknown };
    return { n, kind: 'updateDataModel', label: `updateDataModel · ${u.path}`, bytes, at, message: m };
  }
  if (m.deleteSurface) return { n, kind: 'deleteSurface', label: 'deleteSurface', bytes, at, message: m };
  return { n, kind: 'other', label: Object.keys(m).filter((k) => k !== 'version').join(', '), bytes, at, message: m };
}

/** One line on what a message does, for the build progress and message lists. */
export function explain(r: StreamRecord): string {
  switch (r.kind) {
    case 'createSurface': return 'Opens the dashboard surface with the sales catalog.';
    case 'updateComponents': return 'Components the server checked and styled before sending. The AI chose them; it set no colours or spacing.';
    case 'updateDataModel': {
      const v = (r.message.updateDataModel as { value: unknown }).value;
      const rows = Array.isArray(v) ? `${v.length} ${v.length === 1 ? 'row' : 'rows'}` : 'values';
      return `${rows} from the read-only query queue, not from the AI.`;
    }
    default: return '';
  }
}

/** A readable copy of a message: long arrays keep their first items, long strings are cut. */
export function previewJson(m: Record<string, unknown>, maxLines = 24): string {
  const shorten = (v: unknown, depth: number): unknown => {
    if (Array.isArray(v)) {
      const keep = depth === 0 ? 3 : 2;
      const head = v.slice(0, keep).map((x) => shorten(x, depth + 1));
      return v.length > keep ? [...head, `… ${v.length - keep} more`] : head;
    }
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, shorten(x, depth + 1)]));
    }
    if (typeof v === 'string' && v.length > 72) return `${v.slice(0, 69)}…`;
    return v;
  };
  const lines = JSON.stringify(shorten(m, 0), null, 2).split('\n');
  return lines.length > maxLines ? [...lines.slice(0, maxLines - 1), '  …'].join('\n') : lines.join('\n');
}

export const kb = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
export const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

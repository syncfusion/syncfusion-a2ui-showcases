// Shapes query results for charts. The tools return every bucket, including part weeks or months at the edges of a
// range (their totals must add up). Drawn as a line, a 3-day "week" looks like a collapse, so charts leave the part
// buckets at the edges out and say so. The numbers themselves are never changed.
import type { ToolSuccess } from '../tools/common.ts';

/** Keep at least this many whole buckets; below it, part buckets stay in (a short range is all part buckets). */
const MIN_WHOLE_BUCKETS = 4;

/** Indexes to keep: everything between the first and last whole bucket, when there are enough whole buckets. */
export function wholeSpan(partial: boolean[]): { from: number; to: number } | null {
  const whole = partial.flatMap((p, i) => (p ? [] : [i]));
  if (whole.length < MIN_WHOLE_BUCKETS) return null;
  const from = whole[0];
  const to = whole[whole.length - 1];
  if (from === 0 && to === partial.length - 1) return null;
  return { from, to };
}

type TrendRow = Record<string, unknown> & { label?: string; partial?: boolean };

/** sales_trend rows for a chart, with part buckets at the edges left out. */
export function trendChartRows(result: ToolSuccess): { rows: TrendRow[]; note: string | null } {
  if (result.tool !== 'sales_trend') return { rows: result.rows as TrendRow[], note: null };
  const rows = result.rows as TrendRow[];
  const span = wholeSpan(rows.map((r) => r.partial === true));
  if (!span) return { rows, note: null };
  const kept = rows.slice(span.from, span.to + 1);
  const grain = String(result.meta.grain ?? 'bucket');
  return { rows: kept, note: `The chart shows whole ${grain}s only (${kept[0].label} to ${kept.at(-1)!.label}); the part ${grain}s at the ends of ${result.meta.range.label} are left out.` };
}

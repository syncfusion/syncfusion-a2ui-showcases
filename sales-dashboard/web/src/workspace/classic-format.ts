// Formatting for the classic page: the fixed rules a hand-built page codes once (money, changes, sparklines, which
// breakdown to show). Kept apart from the view so they can be tested without rendering.

export type ClassicKpi = {
  metric: string; label: string; format: string; value: number; delta: number | null; change_pct: number | null;
  spark?: (number | null)[]; spark_labels?: string[];
};
export type ClassicBreakdownRow = { key: string; value: number; share: number | null; change_pct: number | null };
export type ClassicData = {
  kpis: ClassicKpi[];
  byRegion: ClassicBreakdownRow[];
  /** Missing from servers older than the channel breakdown; treated as empty. */
  byChannel?: ClassicBreakdownRow[];
  trend: { label: string; value: number }[];
  period: string;
  compare: string | null;
  scope: string;
};

/** Short money: $1.53M, $41.3K, $86.20. */
export function money(n: number): string {
  const a = Math.abs(n);
  return a >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : a >= 1e4 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`;
}

/** Whole dollars with separators, for table cells: $1,531,399. */
export const dollars = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export function showValue(v: number, format: string): string {
  if (format === 'currency') return money(v);
  if (format === 'percent') return `${(v * 100).toFixed(1)}%`;
  return Math.round(v).toLocaleString('en-US');
}

export type Change = { direction: 'up' | 'down' | 'flat'; text: string };

/** The change against the comparison period: a percentage, or percentage points for a rate such as margin. */
export function kpiChange(kpi: Pick<ClassicKpi, 'format' | 'delta' | 'change_pct'>): Change | null {
  const points = kpi.change_pct === null && kpi.delta !== null && kpi.format === 'percent';
  const change = points ? kpi.delta : kpi.change_pct;
  if (change === null) return null;
  return changeOf(change, points ? ' pt' : '%');
}

/** A fractional change such as 0.052 as 5.2%, with its direction; a change that rounds to zero is flat. */
export function changeOf(change: number, unit = '%'): Change {
  const shown = (Math.abs(change) * 100).toFixed(1);
  const direction = Number(shown) === 0 ? 'flat' : change > 0 ? 'up' : 'down';
  return { direction, text: `${shown}${unit}` };
}

/** SVG polyline points for a sparkline in a width × height box; gaps (null) are skipped. */
export function sparkPoints(values: (number | null)[] | undefined, width: number, height: number, pad = 2): string {
  const all = values ?? [];
  const pts = all.flatMap((v, i) => (v !== null && Number.isFinite(v) ? [[i, v] as const] : []));
  if (pts.length < 2) return '';
  const n = all.length - 1;
  const ys = pts.map((p) => p[1]);
  const lo = Math.min(...ys);
  const span = Math.max(...ys) - lo || 1;
  return pts.map(([i, v]) => `${round1((i / n) * width)},${round1(pad + (1 - (v - lo) / span) * (height - pad * 2))}`).join(' ');
}
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The breakdown the page shows: by region when the account sees several, otherwise by channel within its region. */
export function breakdownFor(data: Pick<ClassicData, 'byRegion' | 'byChannel'>): { by: 'region' | 'channel'; label: string; rows: ClassicBreakdownRow[] } {
  if (data.byRegion.length > 1 || !data.byChannel?.length) return { by: 'region', label: 'Region', rows: data.byRegion };
  return { by: 'channel', label: 'Channel', rows: data.byChannel };
}

/** Share of the total for each row, worked out when the server didn't send one. */
export function withShares(rows: ClassicBreakdownRow[]): (ClassicBreakdownRow & { share: number })[] {
  const total = rows.reduce((t, r) => t + (r.value ?? 0), 0);
  return rows.map((r) => ({ ...r, share: r.share ?? (total ? r.value / total : 0) }));
}

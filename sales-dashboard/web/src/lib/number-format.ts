// Number formatting for KPI tiles. The host app owns it: the model never writes or formats a number.
// The shape below is what the server puts at /data/kpis/metrics/<metric> (server/src/a2ui/kpi-model.ts).

export type MetricFormat = 'currency' | 'count' | 'percent';

export type KpiDatum = {
  metric: string;
  label: string;
  format: MetricFormat;
  better: 'up' | 'down';
  value: number | null;
  previous: number | null;
  delta: number | null;
  change_pct: number | null;
  spark: (number | null)[];
  spark_labels: string[];
  period_label: string;
  compare_label: string | null;
  scope: string;
};

const MINUS = '\u2212';
const sign = (v: number) => (v < 0 ? MINUS : '');
const group = (v: number, digits = 0) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Short form for the big number on a tile: $6.47M, $527.30, 12,271, 47.0%. */
export function formatValue(v: number | null | undefined, format: MetricFormat): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (format === 'percent') return `${sign(v)}${(a * 100).toFixed(1)}%`;
  if (format === 'currency') {
    if (a >= 1e9) return `${sign(v)}$${(a / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${sign(v)}$${(a / 1e6).toFixed(2)}M`;
    if (a >= 1e4) return `${sign(v)}$${(a / 1e3).toFixed(1)}K`;
    return `${sign(v)}$${group(a, 2)}`;
  }
  if (a >= 1e6) return `${sign(v)}${(a / 1e6).toFixed(2)}M`;
  return `${sign(v)}${group(a)}`;
}

/** Full form for screen readers and tooltips: $6,470,525.96. */
export function formatExact(v: number | null | undefined, format: MetricFormat): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'no value';
  if (format === 'percent') return `${sign(v)}${(Math.abs(v) * 100).toFixed(2)}%`;
  if (format === 'currency') return `${sign(v)}$${group(Math.abs(v), 2)}`;
  return `${sign(v)}${group(Math.abs(v))}`;
}

export type Tone = 'good' | 'bad' | 'flat' | 'none';
export type Change = { text: string; spoken: string; tone: Tone };

/**
 * The change pill: relative change for money and counts, points for percentages.
 * Its colour says whether the change is good news, which depends on the metric (returns going down is good).
 */
export function formatChange(d: Pick<KpiDatum, 'format' | 'better' | 'delta' | 'change_pct' | 'previous' | 'compare_label'>): Change {
  if (d.delta === null || d.previous === null || !d.compare_label) return { text: 'No comparison', spoken: 'No comparison is available for this period.', tone: 'none' };
  const dir = d.delta > 0 ? 'up' : d.delta < 0 ? 'down' : 'flat';
  const tone: Tone = dir === 'flat' ? 'flat' : (dir === d.better) ? 'good' : 'bad';
  const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '';
  let amount: string;
  let spokenAmount: string;
  if (d.format === 'percent') {
    const pts = Math.abs(d.delta * 100).toFixed(1);
    amount = `${pts} pt`;
    spokenAmount = `${pts} points`;
  } else if (d.change_pct !== null) {
    amount = `${Math.abs(d.change_pct * 100).toFixed(1)}%`;
    spokenAmount = amount;
  } else {
    amount = formatValue(Math.abs(d.delta), d.format);
    spokenAmount = amount;
  }
  const text = dir === 'flat' ? `No change` : `${arrow} ${amount}`;
  const spoken = dir === 'flat' ? `No change from ${d.compare_label}.` : `${dir === 'up' ? 'Up' : 'Down'} ${spokenAmount} from ${d.compare_label}${tone === 'bad' ? ', which is worse' : tone === 'good' ? ', which is better' : ''}.`;
  return { text, spoken, tone };
}

/** Sparkline points with the gaps (null) left out, labelled by bucket. */
export function sparkPoints(d: Pick<KpiDatum, 'spark' | 'spark_labels'>): { x: string; y: number }[] {
  return d.spark.flatMap((y, i) => (y === null || !Number.isFinite(y) ? [] : [{ x: d.spark_labels[i] ?? String(i + 1), y }]));
}

/** EJ2 number format for the sparkline tooltip. */
export const sparkFormat = (f: MetricFormat) => (f === 'currency' ? 'c0' : f === 'percent' ? 'p1' : 'n0');

/** Whether a resolved data binding looks like a KPI datum (the binding may not have arrived yet). */
export function isKpiDatum(v: unknown): v is KpiDatum {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.label === 'string' && (o.format === 'currency' || o.format === 'count' || o.format === 'percent') && 'value' in o && Array.isArray(o.spark);
}

// Turns a sales_overview result into what KPI tiles bind to in the A2UI data model.
// The model only writes a path such as /data/kpis/metrics/net_sales; every number here comes from the query.
import type { ToolSuccess } from '../tools/common.ts';
import { METRICS, betterDirection, type MetricFormat, type MetricKey } from '../tools/metrics.ts';
import { wholeSpan } from './trend-chart-data.ts';

export type KpiDatum = {
  metric: MetricKey;
  label: string;
  format: MetricFormat;
  /** Which way is good news, so the tile can colour the change. */
  better: 'up' | 'down';
  value: number | null;
  previous: number | null;
  /** value − previous. For percent metrics it's in fractions (0.008 = 0.8 points). */
  delta: number | null;
  /** Relative change. Null for percent metrics, which show the change in points instead. */
  change_pct: number | null;
  spark: (number | null)[];
  spark_labels: string[];
  period_label: string;
  /** Null when there's no comparison, for example when the earlier period starts before the data. */
  compare_label: string | null;
  scope: string;
};

export type KpiModel = {
  /** One line for a heading to bind to, such as "Q3 2026 vs Q2 2026 · All regions". */
  caption: string;
  period_label: string;
  compare_label: string | null;
  scope: string;
  notes: string[];
  metrics: Partial<Record<MetricKey, KpiDatum>>;
};

type OverviewRow = {
  metric: MetricKey;
  value: number | null;
  previous: number | null;
  delta: number | null;
  change_pct: number | null;
  spark: (number | null)[];
  spark_labels: string[];
  spark_partial?: boolean[];
};

export function kpiModel(result: ToolSuccess): KpiModel {
  if (result.tool !== 'sales_overview') throw new Error(`KPI tiles bind to sales_overview, not ${result.tool}.`);
  const { range, compare, scope, notes } = result.meta;
  const compareLabel = compare ? compare.label : null;
  const metrics: KpiModel['metrics'] = {};
  for (const row of result.rows as unknown as OverviewRow[]) {
    const def = METRICS[row.metric];
    const span = row.spark_partial ? wholeSpan(row.spark_partial) : null;
    metrics[row.metric] = {
      metric: row.metric,
      label: def.label,
      format: def.format,
      better: betterDirection(row.metric),
      value: row.value,
      previous: compare ? row.previous : null,
      delta: compare ? row.delta : null,
      change_pct: compare ? row.change_pct : null,
      // Whole weeks or months only, like the trend charts: a part week at the end would look like a drop.
      spark: span ? row.spark.slice(span.from, span.to + 1) : row.spark,
      spark_labels: span ? row.spark_labels.slice(span.from, span.to + 1) : row.spark_labels,
      period_label: range.label,
      compare_label: compareLabel,
      scope
    };
  }
  const sparkNote = (result.rows as unknown as OverviewRow[]).some((r) => r.spark_partial && wholeSpan(r.spark_partial));
  const allNotes = sparkNote ? [...notes.filter((n) => !n.startsWith('Sparklines are weekly')), 'Sparklines show whole weeks or months only; the part ones at the ends of the period are left out. The headline numbers cover the whole period.'] : notes;
  const caption = `${range.label}${compareLabel ? ` vs ${compareLabel}` : ''} · ${scope}`;
  return { caption, period_label: range.label, compare_label: compareLabel, scope, notes: allNotes, metrics };
}

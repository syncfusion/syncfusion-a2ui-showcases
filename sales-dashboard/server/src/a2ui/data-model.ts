// What the server puts in the A2UI data model for one query result. KPI tiles get the mapped KpiModel; trend charts
// get whole weeks or months only; everything else gets the tool's rows as they are.
import type { ToolSuccess } from '../tools/common.ts';
import { trendChartRows } from './trend-chart-data.ts';
import { kpiModel } from './kpi-model.ts';

export function toDataModel(path: string, result: ToolSuccess): { value: unknown; rows: number; notes: string[] } {
  if (result.tool === 'sales_overview') {
    const m = kpiModel(result);
    return { value: m, rows: result.rows.length, notes: m.notes };
  }
  if (result.tool === 'sales_trend') {
    const t = trendChartRows(result);
    const notes = t.note ? [...result.meta.notes.filter((n) => !n.includes('can be partial')), t.note] : result.meta.notes;
    return { value: t.rows, rows: t.rows.length, notes };
  }
  void path;
  return { value: result.rows, rows: result.rows.length, notes: result.meta.notes };
}

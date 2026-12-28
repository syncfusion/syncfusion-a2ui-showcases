// Names comparison series after the dates their query actually covers ("Nov 2026" / "Oct 2026"), so a legend can't
// keep saying "This quarter" after a follow-up moves the dashboard to another period. The model's own series names
// are kept for everything else.
import type { A2uiComponent, DataQuery } from '@sales/a2ui/types';
import type { ToolContext } from '../tools/common.ts';
import { BadRangeError, compareRange, defaultCompare, resolveRange, type CompareMode, type RangeInput } from '../tools/ranges.ts';

const COMPARISON_TOOLS = new Set(['sales_trend', 'sales_breakdown']);

type Series = { yName?: unknown; name?: unknown; dataSource?: { path?: unknown } };

/** The current and comparison period labels for a query, or null when it has no comparison. */
function periodLabels(q: DataQuery, ctx: Pick<ToolContext, 'asOf' | 'dataStart'>): { value: string; previous: string } | null {
  if (!COMPARISON_TOOLS.has(q.tool)) return null;
  const range = (q.args.range ?? 'last_quarter') as RangeInput;
  const mode = (q.args.compare as CompareMode | undefined) ?? (q.tool === 'sales_trend' ? 'none' : defaultCompare(range));
  try {
    const r = resolveRange(range, ctx.asOf, ctx.dataStart);
    const c = compareRange(r, mode, ctx.dataStart);
    return c ? { value: r.label, previous: c.label } : null;
  } catch (e) {
    if (e instanceof BadRangeError) return null; // The query itself reports the bad range.
    throw e;
  }
}

/** Returns the components with each comparison chart's "value" and "previous" series named by period. */
export function nameComparisonSeries(components: A2uiComponent[], queries: DataQuery[], ctx: Pick<ToolContext, 'asOf' | 'dataStart'>): A2uiComponent[] {
  const labels = new Map<string, { value: string; previous: string }>();
  for (const q of queries) {
    const l = periodLabels(q, ctx);
    if (l) labels.set(q.path, l);
  }
  if (!labels.size) return components;
  return components.map((c) => {
    if (c.component !== 'SyncfusionChart' || !Array.isArray(c.series)) return c;
    const series = c.series as Series[];
    // Only a chart that shows both sides of the comparison: a lone "value" series keeps its own name.
    const hasBoth = (path: unknown) => series.some((s) => s.dataSource?.path === path && s.yName === 'previous') && series.some((s) => s.dataSource?.path === path && s.yName === 'value');
    let touched = false;
    const named = series.map((s) => {
      const l = labels.get(s.dataSource?.path as string);
      if (!l || (s.yName !== 'value' && s.yName !== 'previous') || !hasBoth(s.dataSource?.path)) return s;
      const name = s.yName === 'value' ? l.value : l.previous;
      if (s.name === name) return s;
      touched = true;
      return { ...s, name };
    });
    return touched ? { ...c, series: named } : c;
  });
}

// The classic page's data: the fixed set of queries a hand-built sales page runs, always the same four, for the
// comparison with the AI-built dashboards. Same typed tools, same scope rules; only the choice of queries is fixed.
import type { ToolContext } from './common.ts';
import { runTool } from './registry.ts';

export type ClassicPageData = {
  kpis: Record<string, unknown>[];
  byRegion: Record<string, unknown>[];
  /** Net sales by channel: the breakdown the page shows when the account sees a single region. */
  byChannel: Record<string, unknown>[];
  trend: Record<string, unknown>[];
  period: string;
  compare: string | null;
  scope: string;
};

export async function classicPageData(ctx: ToolContext): Promise<ClassicPageData> {
  const [kpis, byRegion, byChannel, trend] = await Promise.all([
    runTool('sales_overview', { range: 'last_quarter' }, ctx),
    runTool('sales_breakdown', { range: 'last_quarter', by: 'region', metric: 'net_sales' }, ctx),
    runTool('sales_breakdown', { range: 'last_quarter', by: 'channel', metric: 'net_sales' }, ctx),
    runTool('sales_trend', { range: 'last_12_months', metric: 'net_sales', grain: 'month' }, ctx)
  ]);
  if (!kpis.ok || !byRegion.ok || !byChannel.ok || !trend.ok) throw new Error('A classic page query failed.');
  return {
    kpis: kpis.rows,
    byRegion: byRegion.rows,
    byChannel: byChannel.rows,
    trend: trend.rows.filter((r) => r.partial !== true),
    period: kpis.meta.range.label,
    compare: kpis.meta.compare?.label ?? null,
    scope: kpis.meta.scope
  };
}

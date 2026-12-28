// Reference dashboard: a fixed layout for "How did sales do last quarter?", written in the form the dashboard model
// returns. The web app opens with it, and the dashboard prompt uses it as its example.
// It is valid output: the component guard passes it unchanged.
// referenceDashboardQueries lists the typed query that fills each data path.
import type { A2uiComponent, DataQuery } from '../types.ts';

const kpi = (id: string, metric: string, extra: Record<string, unknown> = {}): A2uiComponent =>
  ({ id, component: 'KpiTile', data: { path: `/data/kpis/metrics/${metric}` }, ...extra });

export const referenceDashboardTitle = 'Sales last quarter';
export const referenceDashboardSummary = 'Headline numbers for last quarter against the quarter before, the weekly trend, the channel and region mix, and monthly orders and order value.';

export const referenceDashboardComponents: A2uiComponent[] = [
  { id: 'root', component: 'Column', children: ['section-headline', 'section-trends', 'section-mix'] },

  // Section 1: headline numbers. The description binds to the query's caption ("Q3 2026 vs Q2 2026 · All regions").
  { id: 'section-headline', component: 'Section', title: 'Headline numbers', description: { path: '/data/kpis/caption' }, children: ['kpi-row'] },
  { id: 'kpi-row', component: 'KpiRow', children: ['kpi-net-sales', 'kpi-orders', 'kpi-average-order-value', 'kpi-units', 'kpi-gross-margin'] },
  kpi('kpi-net-sales', 'net_sales'),
  kpi('kpi-orders', 'orders'),
  kpi('kpi-average-order-value', 'aov', { label: 'Avg order value' }),
  kpi('kpi-units', 'units'),
  kpi('kpi-gross-margin', 'margin', { sparkline: false }),

  // Section 2: trends.
  { id: 'section-trends', component: 'Section', title: 'How sales moved', description: 'Weekly this quarter, monthly over six months', children: ['row-trends', 'row-monthly'] },
  { id: 'row-trends', component: 'Row', children: ['panel-weekly-net-sales', 'panel-channels'] },
  { id: 'row-monthly', component: 'Row', children: ['panel-monthly-orders', 'panel-monthly-aov'] },
  { id: 'panel-weekly-net-sales', component: 'Panel', title: 'Weekly net sales', subtitle: 'This quarter against the one before', span: 8, size: 'regular', child: 'chart-weekly-net-sales' },
  { id: 'chart-weekly-net-sales', component: 'SyncfusionChart',
    series: [
      { type: 'SplineArea', name: 'This quarter', xName: 'label', yName: 'value', dataSource: { path: '/data/trend' } },
      { type: 'Line', name: 'Previous quarter', xName: 'label', yName: 'previous', dataSource: { path: '/data/trend' } }
    ],
    primaryYAxis: { labelFormat: 'c0' } },
  { id: 'panel-channels', component: 'Panel', title: 'Net sales by channel', subtitle: 'This quarter', span: 4, size: 'regular', child: 'chart-channels' },
  { id: 'chart-channels', component: 'SyncfusionChart',
    series: [{ type: 'Column', name: 'Net sales', xName: 'key', yName: 'value', dataSource: { path: '/data/channels' } }],
    primaryYAxis: { labelFormat: 'c0' } },
  { id: 'panel-monthly-orders', component: 'Panel', title: 'Orders by month', subtitle: 'April to September', span: 6, size: 'compact', child: 'chart-monthly-orders' },
  { id: 'chart-monthly-orders', component: 'SyncfusionChart',
    series: [{ type: 'Column', name: 'Orders', xName: 'label', yName: 'value', dataSource: { path: '/data/orders' } }],
    primaryYAxis: { labelFormat: 'n0' } },
  { id: 'panel-monthly-aov', component: 'Panel', title: 'Average order value', subtitle: 'April to September', span: 6, size: 'compact', child: 'chart-monthly-aov' },
  { id: 'chart-monthly-aov', component: 'SyncfusionChart',
    series: [{ type: 'Spline', name: 'AOV', xName: 'label', yName: 'value', dataSource: { path: '/data/aov' } }],
    primaryYAxis: { labelFormat: 'c0' } },

  // Section 3: sales mix.
  { id: 'section-mix', component: 'Section', title: 'Where sales came from', children: ['row-regions'] },
  { id: 'row-regions', component: 'Row', children: ['panel-regions'] },
  { id: 'panel-regions', component: 'Panel', title: 'Net sales by region', subtitle: 'This quarter against the one before', span: 12, size: 'compact', child: 'chart-regions' },
  { id: 'chart-regions', component: 'SyncfusionChart',
    series: [
      { type: 'Column', name: 'This quarter', xName: 'key', yName: 'value', dataSource: { path: '/data/regions' } },
      { type: 'Column', name: 'Previous quarter', xName: 'key', yName: 'previous', dataSource: { path: '/data/regions' } }
    ],
    primaryYAxis: { labelFormat: 'c0' } }
];

const SIX_MONTHS = { from: '2026-04-01', to: '2026-09-30' };

/** The typed query behind each data path. The server runs these; the dashboard model names its queries the same way. */
export const referenceDashboardQueries: DataQuery[] = [
  { path: '/data/kpis', tool: 'sales_overview', args: { range: 'last_quarter' } },
  { path: '/data/trend', tool: 'sales_trend', args: { range: 'last_quarter', grain: 'week', compare: 'prev_period' } },
  { path: '/data/channels', tool: 'sales_breakdown', args: { range: 'last_quarter', by: 'channel' } },
  { path: '/data/orders', tool: 'sales_trend', args: { range: SIX_MONTHS, metric: 'orders', grain: 'month' } },
  { path: '/data/aov', tool: 'sales_trend', args: { range: SIX_MONTHS, metric: 'aov', grain: 'month' } },
  { path: '/data/regions', tool: 'sales_breakdown', args: { range: 'last_quarter', by: 'region', compare: 'prev_period' } }
];

// npm run benchmark: times each tool and a whole typical dashboard against data/pgdata.
// Prints median and 95th percentile over several runs, and how long queries waited in the queue.
import { openSalesData } from './db/open.ts';
import { QueryLog } from './log/query-log.ts';
import { runTool } from './tools/registry.ts';

/** The queries behind the example dashboard in the design ("net sales by region, last quarter"). */
export const DASHBOARD: [string, object][] = [
  ['sales_overview', { range: 'last_quarter' }],
  ['sales_trend', { range: 'last_quarter', grain: 'week', compare: 'prev_period' }],
  ['sales_breakdown', { range: 'last_quarter', by: 'region' }],
  ['sales_breakdown', { range: 'last_quarter', by: 'channel' }],
  ['top_products', { range: 'last_quarter', limit: 8 }],
  ['targets_vs_actuals', { range: 'last_quarter', by: 'region' }],
  ['order_details', { range: 'last_quarter', limit: 2000 }]
];

const EXTRA: [string, object][] = [
  ['sales_trend', { range: 'last_12_months', grain: 'month', splitBy: 'region' }],
  ['sales_trend', { range: 'all_time', grain: 'week' }],
  ['top_customers', { metric: 'lifetime_value' }],
  ['top_customers', { range: 'last_12_months' }],
  ['returns_analysis', { range: 'ytd', by: 'month' }],
  ['returns_analysis', { range: 'last_quarter', by: 'category' }],
  ['top_products', { range: 'last_12_months', by: 'region', limit: 5 }],
  ['order_details', { range: 'last_12_months', limit: 2000, sort: 'largest' }]
];

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

if (import.meta.main) {
  const runs = Number(process.argv[2] ?? 7);
  const log = new QueryLog(100_000);
  const data = await openSalesData({ log });
  console.log(`Opened in ${data.queue.openMs} ms · as of ${data.asOf} · ${runs} runs each\n`);
  const ctx = data.context();
  await runTool('sales_overview', {}, ctx);

  const rows: string[][] = [];
  for (const [tool, args] of [...DASHBOARD, ...EXTRA]) {
    const times: number[] = [];
    for (let i = 0; i < runs; i++) {
      const t = performance.now();
      const r = await runTool(tool, args, ctx);
      if (!r.ok) throw new Error(`${tool}: ${JSON.stringify(r.error)}`);
      times.push(performance.now() - t);
    }
    rows.push([tool, JSON.stringify(args), String(Math.round(pct(times, 50))), String(Math.round(pct(times, 95)))]);
  }
  const w = [20, 64, 6, 6];
  console.log(['tool', 'args', 'p50', 'p95'].map((h, i) => h.padEnd(w[i])).join(' '));
  for (const r of rows) console.log(r.map((c, i) => (i >= 2 ? c.padStart(w[i]) : c.slice(0, w[i]).padEnd(w[i]))).join(' '));

  const dash: number[] = [];
  const kpiReady: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await Promise.all(DASHBOARD.map(([tool, args], j) => runTool(tool, args, ctx).then(() => j === 0 && kpiReady.push(performance.now() - t))));
    dash.push(performance.now() - t);
  }
  const waits = log.entries.map((e) => e.waitMs);
  console.log(`\nWhole dashboard (${DASHBOARD.length} tool calls, queued together): p50 ${Math.round(pct(dash, 50))} ms · p95 ${Math.round(pct(dash, 95))} ms · KPIs ready after p50 ${Math.round(pct(kpiReady, 50))} ms`);
  console.log(`Queue wait per query: p50 ${Math.round(pct(waits, 50))} ms · p95 ${Math.round(pct(waits, 95))} ms · ${log.entries.length} queries logged`);
  await data.close();
}

// The typed query tools, and the one function that runs them: validate arguments, run, return rows or a friendly error.
import type { ToolContext, ToolDef, ToolResult } from './common.ts';
import { ToolError } from './common.ts';
import { orderDetails } from './order-details.ts';
import { returnsAnalysis } from './returns-analysis.ts';
import { salesBreakdown } from './sales-breakdown.ts';
import { salesMatrix } from './sales-matrix.ts';
import { salesOverview } from './sales-overview.ts';
import { salesTrend } from './sales-trend.ts';
import { targetsVsActuals } from './targets-vs-actuals.ts';
import { topCustomers } from './top-customers.ts';
import { topProducts } from './top-products.ts';

export const TOOLS = [salesOverview, salesTrend, salesBreakdown, topProducts, topCustomers, returnsAnalysis, targetsVsActuals, salesMatrix, orderDetails] as unknown as ToolDef[];
export const TOOL_NAMES = TOOLS.map((t) => t.name);
const byName = new Map(TOOLS.map((t) => [t.name, t]));

export async function runTool(name: string, rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const tool = byName.get(name);
  if (!tool) return { ok: false, tool: name, error: { code: 'unknown_tool', message: `There's no query called "${name}".`, details: [`Available: ${TOOL_NAMES.join(', ')}`] } };
  const parsed = tool.args.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      tool: name,
      error: { code: 'bad_args', message: `The arguments for ${name} aren't valid.`, details: parsed.error.issues.map((i) => `${i.path.join('.') || '(arguments)'}: ${i.message}`) }
    };
  }
  try {
    return await tool.run(parsed.data, ctx);
  } catch (e) {
    if (e instanceof ToolError) return { ok: false, tool: name, error: { code: e.code, message: e.message, details: e.details } };
    return { ok: false, tool: name, error: { code: 'internal', message: 'Something went wrong running this query.', details: [(e as Error).message] } };
  }
}

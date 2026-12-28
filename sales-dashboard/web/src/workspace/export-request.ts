// Download requests typed into the AI Builder ("export to Excel", "download as CSV", "get this in a spreadsheet").
// They act on the table already on screen, so the browser handles them without calling the AI. Which downloads an
// account may make is the server's decision: it gives a table's panel its Excel and CSV buttons only when the account
// is allowed them, and the AI Builder follows the same buttons.
import type { GridTool } from '../a2ui/grid-export';
import { exportFileName } from '../a2ui/grid-export';

/** A grid or pivot table on the dashboard, with the downloads its panel offers. */
export type TableOnScreen = { title: string; kind: 'grid' | 'pivot'; tools: GridTool[] };

const FORMAT = /(?:^|[^a-z]|to)(excel|xlsx?|spreadsheet|csv)(?![a-z])/i;
const VERB = /\b(export|download|save|get|send|give)\b/i;
const OBJECT = /\b(table|grid|pivot|data|rows|this|it|that|everything|all)\b/i;
const QUESTION_WORDS = /^(what|why|how|which|who|when|where|show|compare|add|split)\b/i;

/** The file format a message names: CSV when it says so, otherwise Excel when it names Excel or a spreadsheet. */
export function exportFormatIn(text: string): GridTool | null {
  const m = FORMAT.exec(text);
  if (!m) return null;
  return m[1].toLowerCase() === 'csv' ? 'csv' : 'excel';
}

/**
 * A plain download request, or null for anything else. It needs a download word and a format ("export toexcel",
 * "save as CSV"), a format alone in a very short message ("excel please"), or a download word with something to
 * download in a short message ("export the table", "download this", which default to Excel). Questions about the data
 * ("show export sales by region") are left to the AI.
 */
export function parseExportRequest(text: string): { format: GridTool } | null {
  const t = text.trim();
  if (!t || QUESTION_WORDS.test(t)) return null;
  const words = t.split(/\s+/).length;
  const format = exportFormatIn(t);
  const verb = VERB.test(t);
  if (format && (verb || words <= 3)) return { format };
  if (/\b(export|download)\b/i.test(t) && (OBJECT.test(t) || words === 1) && words <= 8) return { format: 'excel' };
  return null;
}

export type ExportPlan =
  | { kind: 'no_dashboard' }
  | { kind: 'no_table' }
  | { kind: 'not_allowed'; table: TableOnScreen; format: GridTool }
  | { kind: 'download'; table: TableOnScreen; index: number; format: GridTool; others: number };

const NOT_A_NAME = new Set(['export', 'download', 'excel', 'table', 'pivot', 'grid', 'please', 'spreadsheet', 'file', 'workbook', 'this', 'that', 'into', 'with', 'from', 'give', 'send', 'save']);

/** The table the message names by its title's words, or the first one. */
function pickTable(tables: TableOnScreen[], text: string): number {
  const words = text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !NOT_A_NAME.has(w));
  let best = 0;
  let bestScore = 0;
  tables.forEach((t, i) => {
    const title = t.title.toLowerCase();
    const score = words.filter((w) => title.includes(w)).length;
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

/** What a download request can do with the tables on screen. */
export function planExport(tables: TableOnScreen[], format: GridTool, text: string, hasDashboard: boolean): ExportPlan {
  if (!hasDashboard) return { kind: 'no_dashboard' };
  if (!tables.length) return { kind: 'no_table' };
  const index = pickTable(tables, text);
  const table = tables[index];
  if (!table.tools.includes(format)) return { kind: 'not_allowed', table, format };
  return { kind: 'download', table, index, format, others: tables.length - 1 };
}

const FORMAT_NAME: Record<GridTool, string> = { excel: 'an Excel workbook', csv: 'a CSV file' };

/** The AI Builder's answer for a plan, in the account's own terms. */
export function exportMessage(plan: ExportPlan, role: string): { text: string; suggestions: string[] } {
  switch (plan.kind) {
    case 'no_dashboard':
      return { text: 'There is no dashboard open yet. Build one with a table, then ask again.', suggestions: ["Show last month's largest orders"] };
    case 'no_table':
      return {
        text: 'This dashboard has no table to download. Downloads work on data grids and pivot tables.',
        suggestions: ['Add a table of the orders behind this dashboard', 'Add a pivot table of net sales by region and channel']
      };
    case 'not_allowed':
      return { text: `Downloads aren't turned on for the ${role} account. You can still sort and filter “${plan.table.title}” on screen.`, suggestions: [] };
    case 'download': {
      const holds = plan.table.kind === 'pivot' ? 'It has the table as shown, with its totals.' : 'It has the rows loaded in the table, after any filter.';
      const more = plan.others ? ` This dashboard has ${plan.others + 1} tables; name another to download it.` : '';
      return { text: `Downloaded “${plan.table.title}” as ${FORMAT_NAME[plan.format]} (${exportFileName(plan.table.title, plan.format)}). ${holds}${more}`, suggestions: [] };
    }
  }
}

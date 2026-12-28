// Downloads for the grid or pivot table inside a Panel. The server decides which buttons an account gets (Panel
// `tools`); the download itself runs in the browser through the Syncfusion component's own Excel and CSV export, on the
// rows it has loaded (for a pivot table, the table as shown).

export type GridTool = 'excel' | 'csv';

type GridInstance = {
  excelExport: (properties?: { fileName?: string }) => unknown;
  csvExport: (properties?: { fileName?: string }) => unknown;
};

export const GRID_TOOL_LABELS: Record<GridTool, { label: string; title: string }> = {
  excel: { label: 'Excel', title: 'Download the rows loaded in this grid as an Excel workbook' },
  csv: { label: 'CSV', title: 'Download the rows loaded in this grid as a CSV file' }
};

/**
 * What a panel shows around its child: download buttons only around a grid or a pivot table, and the row-count line
 * only under a grid. Whatever the panel's settings say, a chart never gets buttons that would download nothing.
 */
export function panelExtras(childType: string | undefined, tools: GridTool[] | undefined, footer: string | undefined): { tools: GridTool[]; footer?: string } {
  const isGrid = childType === 'SyncfusionDataGrid';
  return { tools: isGrid || childType === 'SyncfusionPivotView' ? tools ?? [] : [], footer: isGrid ? footer : undefined };
}

/** A file name from the panel title: "Largest orders, last month" becomes "largest-orders-last-month.xlsx". */
export function exportFileName(title: string, tool: GridTool): string {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'grid';
  return `${base}.${tool === 'excel' ? 'xlsx' : 'csv'}`;
}

/**
 * The pivot table or grid inside an element, through the instance EJ2 keeps on the component's root element. A pivot
 * table draws its cells with a grid of its own, so it is looked for first.
 */
function gridIn(container: HTMLElement | null): GridInstance | undefined {
  const el = container?.querySelector<HTMLElement & { ej2_instances?: unknown[] }>('.e-pivotview') ?? container?.querySelector<HTMLElement & { ej2_instances?: unknown[] }>('.e-grid');
  return el?.ej2_instances?.[0] as GridInstance | undefined;
}

/** Starts the download. Returns false when the grid hasn't rendered yet. */
export function exportGrid(container: HTMLElement | null, tool: GridTool, title: string): boolean {
  const grid = gridIn(container);
  if (!grid) return false;
  const fileName = exportFileName(title, tool);
  if (tool === 'excel') grid.excelExport({ fileName });
  else grid.csvExport({ fileName });
  return true;
}

/** A table panel on the dashboard: its title, whether it holds a grid or a pivot table, its download buttons and its body. */
export type TablePanel = { title: string; kind: 'grid' | 'pivot'; tools: GridTool[]; body: HTMLElement };

/** The grids and pivot tables in a dashboard, in the order they appear, as their panels show them. */
export function tablePanels(root: HTMLElement | null): TablePanel[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('.a2-panel')].flatMap((panel) => {
    const body = panel.querySelector<HTMLElement>('.a2-panel__body');
    const kind = panel.querySelector('.e-pivotview') ? 'pivot' : panel.querySelector('.e-grid') ? 'grid' : null;
    if (!body || !kind) return [];
    const tools = (panel.dataset.tools ?? '').split(' ').filter((t): t is GridTool => t === 'excel' || t === 'csv');
    return [{ title: panel.querySelector('.a2-panel__title')?.textContent?.trim() || 'Table', kind, tools, body }];
  });
}

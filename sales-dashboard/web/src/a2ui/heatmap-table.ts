// Turns sales_matrix rows (one row per cell) into the table a Syncfusion HeatMap draws: labels for each axis and
// values indexed [x][y]. Months run in time order; any other dimension runs largest first, by its total.

export type ValueFormat = 'currency' | 'number';
export type HeatMapTable = { xKeys: string[]; yKeys: string[]; xLabels: string[]; yLabels: string[]; data: (number | null)[][] };

const MONTH = /^(\d{4})-(\d{2})$/;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11" becomes "Nov 26"; anything else stays as it is. */
export function axisLabel(key: string): string {
  const m = MONTH.exec(key);
  return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1].slice(2)}` : key;
}

/** The distinct values of one dimension, in display order. */
function axisKeys(rows: Record<string, unknown>[], field: string, value: string): string[] {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const k = r[field];
    if (k === null || k === undefined) continue;
    totals.set(String(k), (totals.get(String(k)) ?? 0) + (Number(r[value]) || 0));
  }
  const keys = [...totals.keys()];
  return keys.every((k) => MONTH.test(k)) ? keys.sort() : keys.sort((a, b) => totals.get(b)! - totals.get(a)!);
}

export function toHeatMapTable(rows: Record<string, unknown>[], x: string, y: string, value: string): HeatMapTable {
  const xKeys = axisKeys(rows, x, value);
  const yKeys = axisKeys(rows, y, value);
  const xi = new Map(xKeys.map((k, i) => [k, i]));
  const yi = new Map(yKeys.map((k, i) => [k, i]));
  // A cell with no sales stays empty rather than showing as zero.
  const data: (number | null)[][] = xKeys.map(() => yKeys.map(() => null));
  for (const r of rows) {
    const i = xi.get(String(r[x]));
    const j = yi.get(String(r[y]));
    const v = r[value];
    if (i === undefined || j === undefined || v === null || v === undefined || !Number.isFinite(Number(v))) continue;
    data[i][j] = Number(v);
  }
  return { xKeys, yKeys, xLabels: xKeys.map(axisLabel), yLabels: yKeys.map(axisLabel), data };
}

const COMPACT = [
  { at: 1e9, suffix: 'B' },
  { at: 1e6, suffix: 'M' },
  { at: 1e3, suffix: 'K' }
];

/** A short number for a cell or a legend label: "$1.2M", "$312K", "48.3K". */
export function compactNumber(n: number, format: ValueFormat): string {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  const unit = COMPACT.find((u) => abs >= u.at);
  const scaled = unit ? abs / unit.at : abs;
  const digits = unit && scaled < 10 ? 1 : 0;
  const text = `${scaled.toFixed(digits).replace(/\.0$/, '')}${unit?.suffix ?? ''}`;
  return `${sign}${format === 'currency' ? '$' : ''}${text}`;
}

/** The full number for a tooltip: "$312,456" or "48,312". */
export function fullNumber(n: number, format: ValueFormat): string {
  return format === 'currency'
    ? n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
    : n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

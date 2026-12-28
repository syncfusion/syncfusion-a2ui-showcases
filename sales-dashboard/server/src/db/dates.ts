// Calendar helpers on 'YYYY-MM-DD' strings, all in UTC so results never depend on the machine's time zone.

const DAY = 86_400_000;

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => iso(new Date(toDate(s).getTime() + n * DAY));
export const daysBetween = (from: string, to: string) => Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY);
/** Whole calendar months from one date's month to another's (Apr 1 → Jul 1 is 3). */
export const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
/** True for a real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export const isRealDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toDate(s).getTime()) && iso(toDate(s)) === s;

export function addMonths(s: string, n: number): string {
  const d = toDate(s);
  const day = d.getUTCDate();
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return iso(out);
}

export const monthStart = (s: string) => `${s.slice(0, 7)}-01`;
export const monthEnd = (s: string) => addDays(addMonths(monthStart(s), 1), -1);
const daysInMonth = (s: string) => toDate(monthEnd(s)).getUTCDate();
const isMonthStart = (s: string) => s.endsWith('-01');
export const isMonthEnd = (s: string) => monthEnd(s) === s;

/** Whole months from `from` to `to` inclusive, when the range starts on a 1st and ends on a month end; otherwise null. */
export function wholeMonths(from: string, to: string): number | null {
  if (!isMonthStart(from) || !isMonthEnd(to)) return null;
  const a = toDate(from);
  const b = toDate(to);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (s: string) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
export const dayLabel = (s: string) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}`;
export const dayOfWeek = (s: string) => toDate(s).getUTCDay();

// Resolves named ranges such as "last_quarter" into dates. Everything is relative to the data's as-of date, not today.
import { addDays, addMonths, daysBetween, dayLabel, monthLabel, monthStart, wholeMonths } from '../db/dates.ts';

export const NAMED_RANGES = ['last_month', 'last_quarter', 'ytd', 'last_year', 'last_12_months', 'all_time'] as const;
export type NamedRange = (typeof NAMED_RANGES)[number];
export type RangeInput = NamedRange | { from: string; to: string };
export type CompareMode = 'prev_period' | 'last_year' | 'none';

export type Range = { from: string; to: string; label: string; days: number; /** Set when a custom range was cut back to the dates the data covers. */ clipped?: boolean };
export type CompareRange = Range & { mode: Exclude<CompareMode, 'none'> };

export class BadRangeError extends Error {}

function labelFor(from: string, to: string): string {
  const months = wholeMonths(from, to);
  if (months === 1) return monthLabel(from);
  if (months === 3 && [1, 4, 7, 10].includes(Number(from.slice(5, 7)))) return `Q${Math.ceil(Number(from.slice(5, 7)) / 3)} ${from.slice(0, 4)}`;
  if (months === 12 && from.endsWith('-01-01')) return from.slice(0, 4);
  if (months) return `${monthLabel(from)} – ${monthLabel(to)}`;
  return from.slice(0, 4) === to.slice(0, 4) ? `${dayLabel(from)} – ${dayLabel(to)}, ${to.slice(0, 4)}` : `${dayLabel(from)}, ${from.slice(0, 4)} – ${dayLabel(to)}, ${to.slice(0, 4)}`;
}

const make = (from: string, to: string, label = labelFor(from, to)): Range => ({ from, to, label, days: daysBetween(from, to) + 1 });

export function resolveRange(input: RangeInput, asOf: string, dataStart: string): Range {
  const last = addDays(asOf, -1);
  if (typeof input === 'object') {
    if (input.from > input.to) throw new BadRangeError(`The range starts (${input.from}) after it ends (${input.to}).`);
    if (input.to < dataStart || input.from > last) throw new BadRangeError(`The data covers ${dataStart} to ${last}; ${input.from} to ${input.to} is outside it.`);
    const from = input.from < dataStart ? dataStart : input.from;
    const to = input.to > last ? last : input.to;
    return from === input.from && to === input.to ? make(from, to) : { ...make(from, to), clipped: true };
  }
  const quarterStart = `${asOf.slice(0, 4)}-${String(Math.floor((Number(asOf.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  switch (input) {
    case 'last_month': return make(addMonths(monthStart(asOf), -1), addDays(monthStart(asOf), -1));
    case 'last_quarter': return make(addMonths(quarterStart, -3), addDays(quarterStart, -1));
    case 'ytd': return make(`${last.slice(0, 4)}-01-01`, last, `Year to date ${last.slice(0, 4)}`);
    case 'last_year': return make(`${Number(last.slice(0, 4)) - 1}-01-01`, `${Number(last.slice(0, 4)) - 1}-12-31`);
    case 'last_12_months': return make(addMonths(monthStart(asOf), -12), addDays(monthStart(asOf), -1), 'Last 12 months');
    case 'all_time': return make(dataStart, last, 'All time');
  }
}

/** Default comparison: year to date compares with the same dates last year; everything else with the period just before. */
export const defaultCompare = (input: RangeInput): CompareMode => (input === 'ytd' ? 'last_year' : input === 'all_time' ? 'none' : 'prev_period');

export function compareRange(r: Range, mode: CompareMode, dataStart: string): CompareRange | null {
  if (mode === 'none') return null;
  let from: string;
  let to: string;
  if (mode === 'last_year') {
    from = addMonths(r.from, -12);
    to = addMonths(r.to, -12);
  } else {
    const months = wholeMonths(r.from, r.to);
    from = months ? addMonths(r.from, -months) : addDays(r.from, -r.days);
    to = addDays(r.from, -1);
  }
  // A comparison period that starts before the data would be a fragment and give a meaningless change, so there's none.
  if (from < dataStart) return null;
  return { ...make(from, to), mode };
}

export type Grain = 'day' | 'week' | 'month';

/** Bucket start dates covering the range, matching Postgres date_trunc (weeks start on Monday). */
export function buckets(r: Range, grain: Grain): string[] {
  const out: string[] = [];
  let d = grain === 'month' ? monthStart(r.from) : grain === 'week' ? addDays(r.from, -((new Date(`${r.from}T00:00:00Z`).getUTCDay() + 6) % 7)) : r.from;
  while (d <= r.to) {
    out.push(d);
    d = grain === 'month' ? addMonths(d, 1) : addDays(d, grain === 'week' ? 7 : 1);
  }
  return out;
}

/** How many of a bucket's days fall inside the range, and how many days a whole bucket has. Part buckets sit at the edges. */
export function bucketDays(b: string, grain: Grain, r: Range): { days: number; full: number } {
  const end = grain === 'month' ? addDays(addMonths(b, 1), -1) : grain === 'week' ? addDays(b, 6) : b;
  const full = daysBetween(b, end) + 1;
  const from = b < r.from ? r.from : b;
  const to = end > r.to ? r.to : end;
  return { days: daysBetween(from, to) + 1, full };
}

export function bucketLabel(d: string, grain: Grain, sameYear: boolean): string {
  if (grain === 'month') return sameYear ? monthLabel(d).slice(0, 3) : `${monthLabel(d).slice(0, 3)} '${d.slice(2, 4)}`;
  return dayLabel(d);
}

export function autoGrain(r: Range): Grain {
  return r.days <= 45 ? 'day' : r.days <= 190 ? 'week' : 'month';
}

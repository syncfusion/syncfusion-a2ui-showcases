// Period, region and channel pickers for the dashboard on screen. Changing one re-runs the dashboard's queries on the
// server with the new value; the AI is not called and the layout stays as it is.
import type { DashboardDocument, DashboardFilters } from '../api/dashboard-stream';

export const RANGES = [
  { value: 'last_month', label: 'Last month' },
  { value: 'last_quarter', label: 'Last quarter' },
  { value: 'ytd', label: 'Year to date' },
  { value: 'last_12_months', label: 'Last 12 months' }
] as const;
export const REGIONS = ['North America', 'Europe', 'APAC', 'LATAM', 'MEA'];
export const CHANNELS = ['Online', 'Retail Store', 'Marketplace', 'Wholesale'];

/** The filters the dashboard shows now, read from its queries: the first query that sets each one. */
export function currentFilters(doc: DashboardDocument | null): { range: string; region: string; channel: string } {
  const out = { range: '', region: '', channel: '' };
  for (const q of doc?.queries ?? []) {
    const a = q.args as { range?: unknown; filters?: { region?: string[]; channel?: string[] } };
    if (!out.range && typeof a.range === 'string') out.range = a.range;
    if (!out.region && a.filters?.region?.length === 1) out.region = a.filters.region[0];
    if (!out.channel && a.filters?.channel?.length === 1) out.channel = a.filters.channel[0];
  }
  return out;
}

type Props = { doc: DashboardDocument | null; busy: boolean; regionScoped: boolean; onApply: (f: DashboardFilters) => void };

export function FilterBar({ doc, busy, regionScoped, onApply }: Props) {
  const cur = currentFilters(doc);
  const disabled = busy || !doc;
  return (
    <div className="filters" role="group" aria-label="Filters (no AI call)">
      <label className="flt">
        <span>Period</span>
        <select value={RANGES.some((r) => r.value === cur.range) ? cur.range : ''} disabled={disabled} onChange={(e) => onApply({ range: e.target.value as DashboardFilters['range'] })}>
          {!RANGES.some((r) => r.value === cur.range) ? <option value="">As built</option> : null}
          {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </label>
      {!regionScoped ? (
        <label className="flt">
          <span>Region</span>
          <select value={cur.region} disabled={disabled} onChange={(e) => onApply({ region: e.target.value || null })}>
            <option value="">All regions</option>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
      ) : null}
      <label className="flt">
        <span>Channel</span>
        <select value={cur.channel} disabled={disabled} onChange={(e) => onApply({ channel: e.target.value || null })}>
          <option value="">All channels</option>
          {CHANNELS.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <span className="flt-note">Filters re-run the queries. No AI call.</span>
    </div>
  );
}

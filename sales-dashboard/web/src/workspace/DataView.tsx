// Connected data: the sales tables the dashboards read, their columns, a few sample rows in the account's scope, the
// typed query tools the AI may name, and the limits every query runs under. Nothing on this screen goes to the AI.
import type { GridFeatures } from '@sales/a2ui/types';
import { useEffect, useMemo, useState } from 'react';
import { getDataCatalog, getSampleRows, type DataCatalog, type SampleRows } from '../api/data-catalog';
import { Icon } from '../shell/Icon';

const n = (v: number) => v.toLocaleString('en-US');
const month = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const months = (from: string, to: string) => {
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
};
const cell = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : String(v));

type Sort = { key: string; dir: 1 | -1 } | null;
const compare = (a: unknown, b: unknown) => {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  const x = Number(a);
  const y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && a !== '' && b !== '' ? x - y : String(a).localeCompare(String(b));
};
const sorted = <T extends Record<string, unknown>>(rows: T[], sort: Sort) =>
  sort ? [...rows].sort((a, b) => compare(a[sort.key], b[sort.key]) * sort.dir) : rows;

/** A column header that sorts the table: ascending, then descending, then back to the original order. */
function SortHeader({ label, field, sort, onSort, className }: { label: string; field: string; sort: Sort; onSort: (s: Sort) => void; className?: string }) {
  const dir = sort?.key === field ? sort.dir : 0;
  const next: Sort = dir === 0 ? { key: field, dir: 1 } : dir === 1 ? { key: field, dir: -1 } : null;
  return (
    <th scope="col" className={className} aria-sort={dir === 1 ? 'ascending' : dir === -1 ? 'descending' : 'none'}>
      <button type="button" className="dv-sort" onClick={() => onSort(next)}>
        {label}<span aria-hidden="true">{dir === 1 ? '▲' : dir === -1 ? '▼' : '↕'}</span>
      </button>
    </th>
  );
}

export function DataView({ scope, grid }: { scope: string; grid: GridFeatures }) {
  const [catalog, setCatalog] = useState<DataCatalog | null | undefined>(undefined);
  const [picked, setPicked] = useState('orders');
  const [mode, setMode] = useState<'columns' | 'rows'>('columns');
  const [search, setSearch] = useState('');
  const [sample, setSample] = useState<{ table: string; data: SampleRows | null } | null>(null);
  const [sort, setSort] = useState<Sort>(null);
  useEffect(() => setSort(null), [picked, mode]);

  useEffect(() => { void getDataCatalog().then(setCatalog); }, []);
  useEffect(() => {
    if (mode !== 'rows' || sample?.table === picked) return;
    let live = true;
    void getSampleRows(picked).then((data) => { if (live) setSample({ table: picked, data }); });
    return () => { live = false; };
  }, [mode, picked, sample?.table]);

  const tables = useMemo(() => (catalog?.tables ?? []).filter((t) => !search.trim() || t.name.includes(search.trim().toLowerCase())), [catalog, search]);
  if (catalog === undefined) return <p className="cs">Loading the data catalog…</p>;
  if (catalog === null) return <p className="notice">The data catalog could not be loaded. Check that the server is running.</p>;
  const cur = catalog.tables.find((t) => t.name === picked) ?? catalog.tables[0];
  const orders = catalog.tables.find((t) => t.name === 'orders')?.rows ?? 0;
  const rows = sample?.table === cur.name ? sample.data : undefined;

  return (
    <div className="dataview">
      <div className="dv-stats">
        <div className="card dv-stat"><span className="ki blue"><Icon name="grid" /></span><div><div className="kv">{catalog.tables.length}</div><div className="cs">Tables</div></div></div>
        <div className="card dv-stat"><span className="ki violet"><Icon name="bars" /></span><div><div className="kv">{n(orders)}</div><div className="cs">Orders</div></div></div>
        <div className="card dv-stat"><span className="ki teal"><Icon name="trend" /></span><div><div className="kv">{n(catalog.orderLines)}</div><div className="cs">Order lines</div></div></div>
        <div className="card dv-stat"><span className="ki amber"><Icon name="clock" /></span><div><div className="kv">{months(catalog.from, catalog.to)} months</div><div className="cs">{month(catalog.from)} – {month(new Date(new Date(`${catalog.to}T00:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10))}</div></div></div>
        <div className="card dv-stat"><span className="ki green"><Icon name="shield" /></span><div><div className="kv">Read only</div><div className="cs">Typed queries only</div></div></div>
      </div>

      <div className="dv-main">
        <section className="card dv-tables">
          <div className="ch"><h2 className="ct">Tables</h2><span className="cs">{catalog.tables.length}</span></div>
          <label className="sel search"><Icon name="search" /><span className="vh">Search tables</span><input placeholder="Search tables" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          <div className="dv-list">
            {tables.map((t) => (
              <button key={t.name} type="button" className={t.name === cur.name ? 'on' : undefined} aria-pressed={t.name === cur.name} onClick={() => setPicked(t.name)}>
                <span className="mono">{t.name}</span><span className="c">{n(t.rows)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card flush dv-detail">
          <div className="dv-head">
            <div className="ch">
              <div><h2 className="ct"><span className="mono">{cur.name}</span></h2><div className="cs">{cur.about}</div></div>
              <span className="pill n">{n(cur.rows)} rows</span>
            </div>
            <div className="st" role="group" aria-label="Show">
              <button type="button" className={mode === 'columns' ? 'on' : undefined} aria-pressed={mode === 'columns'} onClick={() => setMode('columns')}>Columns</button>
              <button type="button" className={mode === 'rows' ? 'on' : undefined} aria-pressed={mode === 'rows'} onClick={() => setMode('rows')}>Sample rows</button>
            </div>
          </div>
          <div className="tw">
            {mode === 'columns' ? (
              <table className="table">
                <thead><tr>
                  <SortHeader label="Column" field="name" sort={sort} onSort={setSort} />
                  <SortHeader label="Type" field="type" sort={sort} onSort={setSort} />
                  <SortHeader label="Notes" field="about" sort={sort} onSort={setSort} />
                </tr></thead>
                <tbody>{sorted(cur.columns, sort).map((c) => <tr key={c.name}><td className="mono strong">{c.name}</td><td className="mono muted">{c.type}</td><td className="muted">{c.about}</td></tr>)}</tbody>
              </table>
            ) : rows === undefined ? <p className="cs dv-pad">Loading sample rows…</p> : rows === null ? <p className="notice dv-pad">Sample rows could not be loaded.</p> : (
              <table className="table">
                <thead><tr>{rows.columns.map((c) => <SortHeader key={c} label={c} field={c} sort={sort} onSort={setSort} className="mono" />)}</tr></thead>
                <tbody>
                  {sorted(rows.rows, sort).map((r, i) => <tr key={i}>{rows.columns.map((c) => <td key={c} className="mono">{cell(r[c])}</td>)}</tr>)}
                  {!rows.rows.length ? <tr><td colSpan={rows.columns.length} className="cs">No rows in your scope.</td></tr> : null}
                </tbody>
              </table>
            )}
          </div>
          <div className="dv-foot"><Icon name="shield" />{mode === 'rows' ? `Newest ${rows?.rows.length ?? ''} rows from a fixed read-only query${cur.scoped ? `, in your scope (${scope})` : ''}. They are never sent to the AI.` : 'The AI sees table and column names like these, never the rows.'}</div>
        </section>

        <div className="dv-side">
          <section className="card">
            <div className="ch"><h2 className="ct">Query tools</h2><span className="cs">{catalog.tools.length} typed</span></div>
            <span className="cs">The AI can only name these. Each runs a fixed, tested SQL statement.</span>
            <ul className="dv-tools">
              {catalog.tools.map((t) => <li key={t.name} title={t.description}><span className="mono strong">{t.name}</span><span className="cs">{t.description.split(/[.:]/)[0]}</span></li>)}
            </ul>
          </section>
          <section className="card">
            <div className="ch"><h2 className="ct">Limits</h2><span className="pill ok">Enforced</span></div>
            <dl className="dv-limits">
              <div><dt>Access</dt><dd>Read only</dd></div>
              <div><dt>Query timeout</dt><dd className="mono">{catalog.limits.timeoutMs / 1000} s</dd></div>
              <div><dt>Row cap per query</dt><dd className="mono">{n(catalog.limits.maxRows)}</dd></div>
              <div><dt>Queries at once</dt><dd>{catalog.limits.concurrent}, queued</dd></div>
              <div><dt>Your scope</dt><dd>{scope}</dd></div>
              <div><dt>Grid filter row</dt><dd>{grid.filter ? 'On' : 'Off'}</dd></div>
              <div><dt>Grid download</dt><dd>{grid.export ? 'Excel and CSV' : 'Not for your account'}</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}

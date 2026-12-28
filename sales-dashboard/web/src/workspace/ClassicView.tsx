// The classic page: a sales page built the usual way, with Syncfusion components placed by hand in fixed code. It
// answers the one question it was written for. Beside it, questions it can't answer go to the AI instead, which is
// the comparison this screen exists to show.
import { useEffect, useState, type ReactNode } from 'react';
import {
  AreaSeries, BarSeries, Category, ChartComponent, DataLabel, Inject, SeriesCollectionDirective, SeriesDirective, Tooltip
} from '@syncfusion/ej2-react-charts';
import '@syncfusion/ej2-fluent2-theme/styles/grid/grid.css';
import { ColumnDirective, ColumnsDirective, GridComponent, Inject as GridInject, Sort, type QueryCellInfoEventArgs } from '@syncfusion/ej2-react-grids';
import { AXIS_TEXT, PALETTE } from '@sales/a2ui/component-presets';
import { Icon, type IconName } from '../shell/Icon';
import {
  breakdownFor, changeOf, dollars, kpiChange, money, showValue, sparkPoints, withShares,
  type Change, type ClassicData, type ClassicKpi
} from './classic-format';

/** Amounts in millions, for chart axes labelled like $2.4M. */
const inMillions = <T extends { value: number }>(rows: T[]) => rows.map((r) => ({ ...r, millions: Math.round(r.value / 1e4) / 100 }));
const AXIS_MILLIONS = { labelFormat: '$' + '{value}M', lineStyle: { width: 0 }, majorTickLines: { width: 0 }, majorGridLines: { color: '#eef1f6' }, labelStyle: AXIS_TEXT };
const AXIS_CATEGORY = { valueType: 'Category' as const, majorGridLines: { width: 0 }, majorTickLines: { width: 0 }, lineStyle: { color: '#e3e8f1' }, labelStyle: AXIS_TEXT };
// Twelve months label every other month (and drop any that would still overlap).
const AXIS_MONTHS = { ...AXIS_CATEGORY, interval: 2, labelIntersectAction: 'Hide' as const, edgeLabelPlacement: 'Shift' as const };
const AXIS_BARS = { ...AXIS_CATEGORY, isInversed: true, lineStyle: { width: 0 } };
const AXIS_BAR_VALUES = { ...AXIS_MILLIONS, visible: false, majorGridLines: { width: 0 }, rangePadding: 'Additional' as const, minimum: 0 };
const TOOLTIP_MILLIONS = { enable: true, format: '$' + '{point.x}: $' + '$' + '{point.y}M' };
const CHART_AREA = { border: { width: 0 } };
const KPI_METRICS = ['net_sales', 'orders', 'aov', 'margin'];

/** The queries this page runs, always the same ones. Shown on the page so the comparison is plain. */
const FIXED_QUERIES = [
  { tool: 'sales_overview', args: 'last quarter' },
  { tool: 'sales_breakdown', args: 'by region' },
  { tool: 'sales_breakdown', args: 'by channel' },
  { tool: 'sales_trend', args: '12 months, monthly' }
];

/** Questions a fixed page can't answer without a developer adding a new screen. */
const UNANSWERED: { q: string; icon: IconName }[] = [
  { q: 'Compare returns by channel against last year', icon: 'undo' },
  { q: 'Which brands are behind target this year?', icon: 'target' },
  { q: 'Show last month\'s largest orders, with the share by channel', icon: 'receipt' }
];

function ChangeChip({ change, title }: { change: Change; title?: string }) {
  const arrow = change.direction === 'up' ? '▲' : change.direction === 'down' ? '▼' : '■';
  return <span className={`cl-chg cl-chg-${change.direction}`} title={title}><span aria-hidden="true">{arrow}</span>{change.text}</span>;
}

function Sparkline({ values, up }: { values: ClassicKpi['spark']; up: boolean }) {
  const points = sparkPoints(values, 120, 34);
  if (!points) return null;
  const first = points.split(' ')[0].split(',')[0];
  const last = points.split(' ').at(-1)!.split(',')[0];
  return (
    <svg className={`cl-spark ${up ? 'is-up' : 'is-down'}`} viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`${first},34 ${points} ${last},34`} />
      <polyline points={points} />
    </svg>
  );
}

function KpiTile({ kpi, compare }: { kpi: ClassicKpi; compare: string | null }) {
  const change = compare ? kpiChange(kpi) : null;
  return (
    <div className="cl-kpi">
      <div className="cl-kpi-label">{kpi.label}</div>
      <div className="cl-kpi-value">{showValue(kpi.value, kpi.format)}</div>
      <div className="cl-kpi-foot">
        {change ? <ChangeChip change={change} /> : null}
        {change ? <span className="cl-kpi-vs">vs {compare}</span> : null}
      </div>
      <Sparkline values={kpi.spark} up={change?.direction !== 'down'} />
    </div>
  );
}

type GridRow = { key: string; name: string; value: number; share: number; change_pct: number | null; color: string; text: string };

/** Creates an element with a class and optional text, for the grid's cells. */
function el(tag: string, className: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * Draws the grid's cells: a colour key beside each name, whole dollars, a share bar and a change chip. Done as the
 * grid renders each cell, so sorting keeps working on the raw values.
 */
function decorateCell(args: QueryCellInfoEventArgs) {
  const row = args.data as GridRow;
  const cell = args.cell as HTMLElement | undefined;
  if (!cell || !row) return;
  const field = args.column?.field;
  let content: HTMLElement;
  if (field === 'name') {
    content = el('span', 'cl-name');
    const key = el('i', '');
    key.style.background = row.color;
    content.append(key, row.name);
  } else if (field === 'value') {
    // Whole dollars, or the short form where the column is narrow (the stylesheet shows one of the two).
    content = el('span', 'cl-num');
    content.append(el('span', 'cl-num-full', dollars(row.value)), el('span', 'cl-num-short', row.text));
  } else if (field === 'share') {
    content = el('span', 'cl-share');
    const bar = el('span', 'cl-share-bar');
    const fill = el('i', '');
    fill.style.width = `${Math.max(2, row.share * 100)}%`;
    fill.style.background = row.color;
    bar.append(fill);
    content.append(bar, el('span', 'cl-num', `${(row.share * 100).toFixed(1)}%`));
  } else if (field === 'change_pct') {
    if (row.change_pct === null) content = el('span', 'cl-muted', '–');
    else {
      const c = changeOf(row.change_pct);
      content = el('span', `cl-chg cl-chg-${c.direction}`);
      content.append(el('span', '', c.direction === 'up' ? '▲' : c.direction === 'down' ? '▼' : '■'), c.text);
      content.firstElementChild?.setAttribute('aria-hidden', 'true');
    }
  } else return;
  cell.replaceChildren(content);
}

function CardHead({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <div className="cl-card-head">
      <div className="cl-card-titles"><h2 className="cl-card-title">{title}</h2><span className="cl-card-sub">{sub}</span></div>
      {children}
    </div>
  );
}

function Loading() {
  return (
    <div className="cl-page" aria-busy="true">
      <p className="cl-sr">Loading the classic page…</p>
      <div className="cl-skel cl-skel-strip" />
      <div className="cl-kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="cl-skel cl-skel-kpi" />)}</div>
      <div className="cl-skel cl-skel-chart" />
    </div>
  );
}

export function ClassicView({ onAsk, busy }: { onAsk: (q: string) => void; busy: boolean }) {
  const [data, setData] = useState<ClassicData | null | undefined>(undefined);
  useEffect(() => {
    fetch('/api/classic/sales', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setData, () => setData(null));
  }, []);

  if (data === undefined) return <Loading />;
  if (data === null) return <p className="notice">The classic page could not load its data.</p>;
  const kpis = KPI_METRICS.map((m) => data.kpis.find((k) => k.metric === m)).filter((k): k is ClassicKpi => !!k);
  const breakdown = breakdownFor(data);
  const rows: GridRow[] = withShares(breakdown.rows).map((r, i) => ({ ...r, name: r.key, color: PALETTE[i % PALETTE.length], text: money(r.value) }));
  const trendTotal = data.trend.reduce((t, r) => t + r.value, 0);
  const best = data.trend.reduce<ClassicData['trend'][number] | null>((b, r) => (!b || r.value > b.value ? r : b), null);
  const singleRegion = breakdown.by === 'channel';

  return (
    <div className="cl-page">
      <div className="cl-strip">
        <span className="cl-strip-badge"><Icon name="code" />Built by hand</span>
        <span className="cl-chip">{FIXED_QUERIES.length} fixed queries</span>
        <span className="cl-chip">Fixed layout</span>
        <span className="cl-chip cl-chip-muted">No AI</span>
        <span className="cl-strip-meta">
          <span>{data.period}{data.compare ? ` vs ${data.compare}` : ''}</span>
          <span className="cl-strip-scope">{data.scope}</span>
        </span>
      </div>

      <div className="cl-body">
        <div className="cl-main">
          <div className="cl-kpis">{kpis.map((k) => <KpiTile key={k.metric} kpi={k} compare={data.compare} />)}</div>

          <div className="cl-row">
            <section className="cl-card cl-trend">
              <CardHead title="Net sales by month" sub={`Last 12 months · ${data.scope}`}>
                <dl className="cl-facts">
                  <div><dt>12-month total</dt><dd>{money(trendTotal)}</dd></div>
                  {best ? <div><dt>Best month</dt><dd>{best.label}</dd></div> : null}
                </dl>
              </CardHead>
              <ChartComponent theme="Fluent2" primaryXAxis={AXIS_MONTHS} primaryYAxis={AXIS_MILLIONS} chartArea={CHART_AREA}
                background="transparent" tooltip={TOOLTIP_MILLIONS} height="250px" width="100%" legendSettings={{ visible: false }}>
                <Inject services={[AreaSeries, Category, Tooltip]} />
                <SeriesCollectionDirective>
                  <SeriesDirective dataSource={inMillions(data.trend)} xName="label" yName="millions" type="Area" name="Net sales"
                    fill={PALETTE[0]} opacity={0.14} border={{ width: 2.5, color: PALETTE[0] }}
                    marker={{ visible: true, width: 6, height: 6, fill: '#ffffff', border: { width: 2, color: PALETTE[0] } }} />
                </SeriesCollectionDirective>
              </ChartComponent>
            </section>

            <section className="cl-card cl-breakdown">
              <CardHead title={`Net sales by ${breakdown.by}`} sub={`${data.period} · ${data.scope}`} />
              {singleRegion ? <p className="cl-hint">This account sees one region, so the page splits it by channel.</p> : null}
              <ChartComponent theme="Fluent2" primaryXAxis={AXIS_BARS} primaryYAxis={AXIS_BAR_VALUES} chartArea={CHART_AREA}
                background="transparent" tooltip={TOOLTIP_MILLIONS} height={singleRegion ? '214px' : '250px'} width="100%" legendSettings={{ visible: false }}>
                <Inject services={[BarSeries, Category, Tooltip, DataLabel]} />
                <SeriesCollectionDirective>
                  <SeriesDirective dataSource={inMillions(rows)} xName="key" yName="millions" type="Bar" name="Net sales" pointColorMapping="color"
                    columnWidth={0.6} cornerRadius={{ topRight: 5, bottomRight: 5 }}
                    marker={{ dataLabel: { visible: true, name: 'text', position: 'Outer', font: { ...AXIS_TEXT, fontWeight: '600', color: '#334155' } } }} />
                </SeriesCollectionDirective>
              </ChartComponent>
            </section>
          </div>

          <section className="cl-card cl-table-card">
            <CardHead title={singleRegion ? 'Channels' : 'Regions'} sub={`${data.period}${data.compare ? ` · change vs ${data.compare}` : ''}`}>
              <span className="cl-chip">{rows.length} {rows.length === 1 ? 'row' : 'rows'} · sortable</span>
            </CardHead>
            <div className="cl-grid">
              <GridComponent dataSource={rows} allowSorting gridLines="Horizontal" rowHeight={44} width="100%" queryCellInfo={decorateCell}>
                <ColumnsDirective>
                  <ColumnDirective field="name" headerText={breakdown.label} width="31%" clipMode="EllipsisWithTooltip" />
                  <ColumnDirective field="value" headerText="Net sales" textAlign="Right" width="23%" />
                  <ColumnDirective field="share" headerText="Share" textAlign="Right" width="20%" />
                  <ColumnDirective field="change_pct" headerText="Change" textAlign="Right" width="26%" />
                </ColumnsDirective>
                <GridInject services={[Sort]} />
              </GridComponent>
            </div>
          </section>
        </div>

        <aside className="cl-side">
          <section className="cl-card cl-ask">
            <div className="cl-ask-head">
              <span className="cl-ask-icon"><Icon name="chat" /></span>
              <h2 className="cl-card-title">When someone asks something else</h2>
            </div>
            <p className="cl-ask-lead">This page answers one question. Each of these would need a developer, new queries and a new screen. With A2UI the AI builds the screen from the same Syncfusion components, on request.</p>
            <ul className="cl-ask-list">
              {UNANSWERED.map(({ q, icon }) => (
                <li key={q}>
                  <button type="button" className="cl-q" onClick={() => onAsk(q)} disabled={busy}>
                    <span className="cl-q-icon"><Icon name={icon} /></span>
                    <span className="cl-q-body">
                      <span className="cl-q-text">{q}</span>
                      <span className="cl-q-foot"><span className="cl-q-missing">Not on this page</span><span className="cl-q-ask">Ask the AI <span aria-hidden="true">→</span></span></span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="cl-card cl-queries">
            <h3 className="cl-queries-title"><Icon name="database" />What this page runs</h3>
            <ol>{FIXED_QUERIES.map((f) => <li key={f.tool + f.args}><code>{f.tool}</code><span>{f.args}</span></li>)}</ol>
            <p className="cl-card-sub">The same every visit. A new question means new code.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

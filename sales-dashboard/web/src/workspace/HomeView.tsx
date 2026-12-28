// Home, from the design canvas: a sentence with clickable words that builds a dashboard, a free-text question, example
// questions with small previews, the dashboards built in this session, and the connected data.
import { useEffect, useState, type ReactNode } from 'react';
import { getDataSummary, type DataSummary } from '../api/data-summary';
import type { RecentDashboard } from '../shell/AppSidebar';
import { Icon } from '../shell/Icon';
import { HomeAsk } from './HomeAsk';
import { homeStarters, type StarterPreview } from './builder-suggestions';
import type { RoleId } from '../api/session';


/** Gridlines shared by the chart sketches: a light frame that reads as a real chart. */
const grid = (
  <g className="thumb-grid">{[14, 30, 46].map((y) => <line key={y} x1="0" x2="200" y1={y} y2={y} />)}<line className="thumb-axis" x1="0" x2="200" y1="62" y2="62" /></g>
);
const COLOURS = ['#2457e6', '#7c5cf6', '#10b39a', '#f59e0b', '#e5484d'];
/** A column chart sketch: gradient columns, value caps and a dashed target line. */
const bars = (heights: number[]) => (
  <div className="thumb">
    <svg viewBox="0 0 200 64" preserveAspectRatio="none" aria-hidden="true">
      <defs>{COLOURS.map((c, i) => (
        <linearGradient key={c} id={`thumb-g${i}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={c} /><stop offset="1" stopColor={c} stopOpacity=".55" /></linearGradient>
      ))}</defs>
      {grid}
      {heights.map((h, i) => {
        const x = 12 + i * 37, top = 62 - h * 0.56;
        return <g key={i}><rect x={x} y={top} width="26" height={62 - top} rx="4" fill={`url(#thumb-g${i % COLOURS.length})`} /><rect x={x} y={top} width="26" height="3" rx="1.5" fill={COLOURS[i % COLOURS.length]} /></g>;
      })}
      <line className="thumb-target" x1="4" x2="196" y1="24" y2="24" />
    </svg>
  </div>
);

/** Example questions the catalog answers well, each with a sketch of the kind of view it tends to produce. */

/** A small picture of what each kind of starter question tends to build. */
const PREVIEWS: Record<StarterPreview, ReactNode> = {
  growth: (
    <div className="thumb thumb-rank">
      {[['North America', 92, '+18%'], ['Europe', 74, '+12%'], ['Asia Pacific', 58, '+7%'], ['Latin America', 40, '+3%']].map(([n, w, d], i) => (
        <div key={i} className="rank-row"><span className="rank-n">{i + 1}</span><span className="rank-track"><i className={`w-${Math.round(Number(w) / 10) * 10}`} /></span><b className="rank-d">▲ {d}</b></div>
      ))}
    </div>
  ),
  target: (
    <div className="thumb thumb-bullet">
      {[[86, 70, true], [62, 75, false], [78, 72, true], [48, 68, false]].map(([v, t, ok], i) => (
        <div key={i} className="bullet-row">
          <span className="bullet-track"><i className={`bullet-fill ${ok ? 'ok' : 'bad'} w-${Math.round(Number(v) / 10) * 10}`} /><em className={`bullet-tick l-${Math.round(Number(t) / 10) * 10}`} /></span>
          <b className={ok ? 'ok' : 'bad'}>{ok ? '✓' : '−' + (Number(t) - Number(v)) + '%'}</b>
        </div>
      ))}
    </div>
  ),
  combo: (
    <div className="thumb">
      <svg viewBox="0 0 200 64" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="thumb-combo" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#f59e0b" /><stop offset="1" stopColor="#f59e0b" stopOpacity=".35" /></linearGradient></defs>
        {grid}
        {[30, 46, 22, 38, 26, 18].map((h, i) => <rect key={i} x={8 + i * 32} y={62 - h} width="20" height={h} rx="3" fill="url(#thumb-combo)" />)}
        <polyline points="18,40 50,22 82,46 114,30 146,38 178,48" fill="none" stroke="#e5484d" strokeWidth="2.2" strokeLinejoin="round" />
        {[[18, 40], [50, 22], [82, 46], [114, 30], [146, 38], [178, 48]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.6" fill="#fff" stroke="#e5484d" strokeWidth="1.6" />)}
      </svg>
    </div>
  ),
  line: (
    <div className="thumb">
      <svg viewBox="0 0 200 64" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="thumb-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2457e6" stopOpacity=".28" /><stop offset="1" stopColor="#2457e6" stopOpacity="0" /></linearGradient></defs>
        {grid}
        <polygon points="0,52 25,46 50,48 75,36 100,38 125,26 150,28 175,16 200,12 200,62 0,62" fill="url(#thumb-area)" />
        <polyline points="0,56 25,54 50,52 75,48 100,47 125,42 150,40 175,36 200,32" fill="none" stroke="#9aa6bf" strokeWidth="1.6" strokeDasharray="4 3" />
        <polyline points="0,52 25,46 50,48 75,36 100,38 125,26 150,28 175,16 200,12" fill="none" stroke="#2457e6" strokeWidth="2.4" strokeLinejoin="round" />
      </svg>
    </div>
  ),
  bars: bars([90, 72, 64, 50, 38]),
  heat: (
    <div className="thumb thumb-heat">
      {Array.from({ length: 24 }, (_, i) => <i key={i} style={{ background: ['#1d4ed8', '#4f78ec', '#7c9cf2', '#c4d3fa'][(i * 7 + (i >> 2)) % 4] }} />)}
    </div>
  ),
  pivot: <div className="thumb thumb-rows">{[96, 96, 80, 80, 64].map((w, i) => <span key={i} style={{ width: `${w}%` }} />)}</div>,
  doughnut: (
    <div className="thumb">
      <svg viewBox="0 0 200 64" aria-hidden="true">
        <circle cx="100" cy="32" r="22" fill="none" stroke="#e3e9f7" strokeWidth="10" />
        <circle cx="100" cy="32" r="22" fill="none" stroke="#2457e6" strokeWidth="10" strokeDasharray="70 200" transform="rotate(-90 100 32)" />
        <circle cx="100" cy="32" r="22" fill="none" stroke="#10b39a" strokeWidth="10" strokeDasharray="38 200" strokeDashoffset="-70" transform="rotate(-90 100 32)" />
      </svg>
    </div>
  ),
  rows: (
    <div className="thumb thumb-table">
      <div className="tt-head"><span>Order</span><span>Customer</span><span>Amount</span></div>
      {[['#10482', 'w-80', '$48.2K'], ['#10391', 'w-60', '$41.7K'], ['#10577', 'w-70', '$36.9K']].map(([id, w, amt]) => (
        <div key={id} className="tt-row"><span className="tt-id">{id}</span><span><i className={w} /></span><b>{amt}</b></div>
      ))}
    </div>
  )
};

const monthYear = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const ago = (at: number) => {
  const m = Math.floor((Date.now() - at) / 60000);
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
};

type Props = {
  busy: boolean;
  recent: RecentDashboard[];
  onAsk: (question: string) => void;
  onOpenCurrent: () => void;
  onOpenData: () => void;
  /** The dashboard this account had open before a reload, if any. */
  resume: { title: string; version: number; of: number } | null;
  onResume: () => void;
  currentSurfaceId: string | null;
  /** The signed-in role: the starter questions are picked for it (a one-region account isn't offered other regions). */
  role: RoleId;
  roleLabel: string;
  /** The account's data scope, such as "Europe region data" or "All regions". */
  scope: string;
};

export function HomeView({ busy, recent, onAsk, onOpenCurrent, onOpenData, resume, onResume, currentSurfaceId, role, roleLabel, scope }: Props) {
  const starters = homeStarters(role);
  const [data, setData] = useState<DataSummary | null>(null);
  useEffect(() => { void getDataSummary().then(setData); }, []);

  return (
    <div className="home">
      {resume ? (
        <div className="card resume" role="region" aria-label="Continue where you left off">
          <Icon name="history" />
          <div className="grow"><b>Continue where you left off</b><span className="cs">{resume.title} · version {resume.version} of {resume.of} · opens with fresh data</span></div>
          <button type="button" className="btn pri" onClick={onResume} disabled={busy}>Continue</button>
        </div>
      ) : null}
      <HomeAsk busy={busy} scope={scope} onAsk={onAsk} />

      <section className="home-sec" aria-labelledby="try-title">
        <div className="ch"><h2 className="ct" id="try-title">Try one of these</h2><span className="cs">Picked for the {roleLabel.toLowerCase()}</span></div>
        <div className="g4">
          {starters.map((x) => (
            <button key={x.id} type="button" className="q" onClick={() => onAsk(x.text)} disabled={busy}>
              {PREVIEWS[x.preview]}
              <b>{x.text}</b>
              <span className="tags">{x.tags.map((t) => <span key={t} className="tag">{t}</span>)}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="home-grid">
        <section className="card flush" aria-labelledby="recent-title">
          <div className="ch pad"><h2 className="ct" id="recent-title">Recent dashboards</h2><span className="cs">This session</span></div>
          {recent.length ? (
            <table className="table">
              <thead><tr><th scope="col">Dashboard</th><th scope="col">Asked as</th><th scope="col" className="num">Parts</th><th scope="col">Updated</th></tr></thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.surfaceId}>
                    <td>{r.surfaceId === currentSurfaceId ? <button type="button" className="lnk" onClick={onOpenCurrent}>{r.title}</button> : <b>{r.title}</b>}</td>
                    <td className="muted">“{r.question}”</td>
                    <td className="mono num">{r.parts}</td>
                    <td className="muted">{ago(r.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="empty">Dashboards you build appear here. Choose Save in a dashboard's header to keep it in Saved dashboards.</p>
          )}
        </section>
        <section className="card" aria-labelledby="data-title">
          <div className="ch"><h2 className="ct" id="data-title">Connected data</h2>{data ? <span className="pill ok">Healthy</span> : <span className="pill n">Checking…</span>}</div>
          <div className="g2 stats">
            <div><div className="lbl">Orders</div><div className="kv">{data ? data.orders.toLocaleString('en-US') : '–'}</div></div>
            <div><div className="lbl">Tables</div><div className="kv">{data ? data.tables : '–'}</div></div>
            <div><div className="lbl">Date range</div><div className="sv">{data ? `${monthYear(data.from)} – ${monthYear(data.to)}` : '–'}</div></div>
            <div><div className="lbl">Access</div><div className="sv">Read only</div></div>
          </div>
          <button type="button" className="btn link" onClick={onOpenData}>View tables and query tools →</button>
        </section>
      </div>
    </div>
  );
}

// Add A2UI to your app: why, the four setup steps, and an existing Syncfusion page before and after. The two example
// pages are real files that type-check against the installed packages; line counts and highlights come from them.
import { referenceDashboardComponents, referenceDashboardQueries } from '@sales/a2ui/reference-dashboard';
import before from '../adoption/examples/SalesPage.before.tsx?raw';
import after from '../adoption/examples/SalesPage.after.tsx?raw';
import { addedLines } from '../adoption/code-diff';
import { Icon } from '../shell/Icon';
import { dashboardOutline } from './dashboard-outline';
import { DashboardOutline } from './DashboardOutline';

const REASONS: [string, string][] = [
  ['Stop building every screen by hand.', 'Users ask for the view they need; the agent assembles it from your catalog.'],
  ['Real Syncfusion components, not pictures.', 'Grids sort and page, charts show tooltips, with no extra AI calls.'],
  ['Your numbers stay yours.', 'The AI plans the layout; your server runs the queries and fills in the data.'],
  ['Errors stay contained.', 'Each component is checked on its own, so one invalid part is left out and logged while the rest of the dashboard works.'],
  ['An open protocol.', 'A2UI v0.9 messages, so the agent side is yours to choose.']
];

const STEPS: { title: string; note: string; code: string }[] = [
  { title: 'Install the package', note: 'Pin the exact version and commit the lockfile.', code: 'npm install @syncfusion/ej2-react-a2ui' },
  { title: 'Add the theme styles', note: 'One stylesheet per component family the agent may use.', code: "import '@syncfusion/ej2-fluent2-theme/styles/grid/grid.css';\nimport '@syncfusion/ej2-fluent2-theme/styles/pager/pager.css';" },
  { title: 'Register the catalog', note: 'The processor builds only components in this catalog.', code: 'new MessageProcessor([syncfusionCatalog], onAction)' },
  { title: 'Render the surface', note: 'Put it wherever new screens should appear.', code: '<SyncfusionA2UIProvider surface={surface} />' }
];

const DOCS = 'https://ej2.syncfusion.com/react/documentation/syncfusion-a2ui/getting-started';

const previewDoc = { surfaceId: 'preview', revision: 1, title: '', summary: '', queries: referenceDashboardQueries, components: referenceDashboardComponents };

export function AdoptView() {
  const beforeLines = before.replace(/\r\n/g, '\n').trimEnd().split('\n');
  const diff = addedLines(before, after);
  const added = diff.filter((l) => l.added).length;
  return (
    <div className="adopt">
      <div className="adopt-top">
        <section className="card why">
          <h2 className="ct">Why add A2UI?</h2>
          {REASONS.map(([title, text]) => (
            <div key={title} className="chk">
              <span className="chk-mark" aria-hidden="true"><Icon name="check" /></span>
              <div><b>{title}</b><div className="cs">{text}</div></div>
            </div>
          ))}
          <a className="btn pri docs" href={DOCS} target="_blank" rel="noreferrer">View documentation</a>
        </section>
        <section className="card adopt-art" aria-label="An existing page with a generated dashboard beside it">
          <div className="art-ask"><Icon name="chat" />“Add a trend by region”</div>
          <div className="art-frame"><DashboardOutline rows={dashboardOutline(previewDoc as never)} /></div>
          <div className="art-badge" aria-hidden="true">A2UI</div>
          <span className="cs">Same Syncfusion components, assembled on request and filled by your server.</span>
        </section>
      </div>

      <section className="adopt-steps">
        <div className="ch"><h2 className="ct">Four steps to your first generated screen</h2><span className="cs">React 18 or later · npm</span></div>
        <div className="g4">
          {STEPS.map((s, i) => (
            <div key={s.title} className="card">
              <div className="step-head"><span className="num">{i + 1}</span><b>{s.title}</b></div>
              <span className="cs">{s.note}</span>
              <pre className="code">{s.code}</pre>
            </div>
          ))}
        </div>
      </section>

      <div className="adopt-code">
        <section className="card">
          <div className="ch"><h2 className="ct"><span className="pill n">Before</span>SalesPage.tsx</h2><span className="cs">{beforeLines.length} lines · fixed screen</span></div>
          <pre className="code big"><span className="lines">{beforeLines.map((l, i) => <span key={i} className="l">{l || ' '}</span>)}</span></pre>
        </section>
        <section className="card">
          <div className="ch"><h2 className="ct"><span className="pill ok">After</span>SalesPage.tsx</h2><span className="cs">{added} lines added · nothing removed</span></div>
          <pre className="code big"><span className="lines">{diff.map((l, i) => <span key={i} className={l.added ? 'l add' : 'l'}>{l.text || ' '}</span>)}</span></pre>
        </section>
      </div>
      <p className="cs">Both pages are real files in this project and type-check against the installed packages. The agent endpoint (<span className="mono">/api/agent</span>) is yours: this app's server is one example, with checks, presets and read-only queries.</p>
    </div>
  );
}

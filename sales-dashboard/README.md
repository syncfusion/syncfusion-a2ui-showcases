# Syncfusion A2UI sales dashboard

AI-generated sales dashboards rendered with Syncfusion components through the A2UI protocol.

Ask a question about sales and Azure OpenAI designs a dashboard for it. The server validates every component and data binding before it reaches the browser, applies the host app's styling, and fills each chart and KPI from typed, read-only queries over a sample retail database. The model decides what to show; it never sees the data and never writes numbers or styles.

How a question becomes a dashboard:
1. **Intent:** the first model call classifies the message. Questions the data can't answer, definitions, out-of-scope and unsafe requests get a short reply instead of a dashboard.
2. **Layout:** the second model call returns A2UI components and named queries. Its instructions are generated from the tool registry, the metric glossary and the component allow-list. Problems are sent back once for repair.
3. **Checks:** the server removes anything visual, drops components or series bound to queries or columns that don't exist, removes grid columns that aren't in the query's result, and removes containers left empty.
4. **Data:** the queries run in the signed-in account's data scope and each result is streamed as it finishes.

Follow-ups change the dashboard on screen instead of rebuilding it. "Split the weekly trend by channel" sends the changed chart and its panel, and re-runs only the query whose arguments changed; everything else stays as it is, with its data. Each change is a version: Undo and Redo send only the differences, with no model call.

## Structure

| Folder | Package | Contents |
| --- | --- | --- |
| `server/` | `@sales/server` | Sample database (PGlite), typed query tools, Azure OpenAI agents, dashboard stream and the HTTP server, which serves the API and the built web app |
| `shared/` | `@sales/a2ui` | Contract used by both sides: A2UI identifiers and types, layout component schemas, component guard, style presets, reference dashboard |
| `web/` | `@sales/web` | React web app: renders the streamed dashboard with the Syncfusion A2UI renderer and the layout components |

```
server/src/
  a2ui/          dashboard-stream, dashboard-patch, dashboard-filters, live-preview, data-model, query-shapes, kpi-model, trend-chart-data
  accounts/      roles, account store, passwords, sign-in limiter, saved dashboards
  agents/        model-client (Azure OpenAI), prompts, intent-agent, dashboard-agent, plan-stream-parser, generate-dashboard
  db/            schema, seed, query queue, database worker
  http/          server (API routes), web-app (serves web/dist), session cookie, AI usage limiter
  log/           query log
  tools/         one file per typed query tool (sales-overview, sales-trend, ...), data catalog and summary
shared/src/
  constants.ts, types.ts
  schemas/       layout-components (Panel, Section, KpiRow, KpiTile), accumulation-chart (doughnut), heatmap, pivot-view
  validation/    component-guard, layout-check
  styling/       component-presets
  dashboards/    reference-dashboard
web/src/
  a2ui/          catalog, components/ (Panel, Section, KpiRow, KpiTile, AccumulationChart, HeatMap, PivotTable), hooks/, grid export
  adoption/      code examples for adopting the generated dashboard
  api/           dashboard stream, saved dashboards, data catalog and summary, session (sign-in)
  auth/          SignInPage
  shell/         header, sidebar, footer, account chip
  workspace/     DashboardWorkspace, AI Builder panel, Home, Saved, History, Data and Classic views, share dialog
  diagnostics/   render-checks
  lib/           number-format
```

## Requirements
Node 24.7 or later (for the built-in argon2 password hashing). Node runs the TypeScript files directly, and `.npmrc` makes `npm install` refuse older versions.

## Configuration
Copy `.env.example` to `.env` in this folder and fill in the values. `.env` is ignored by git, so real keys and endpoints go there, not in `.env.example`.

- The server reads `.env` on start: `PORT`, `HOST`, the Azure OpenAI settings, the sign-in mode (`DEMO_SIGN_IN`), the three demo account passwords (`DEMO_PASSWORD_*`, at least 12 characters each) and the AI usage limits.
- AI usage limits: `AI_REQUESTS_PER_MINUTE` (default 6) and `AI_REQUESTS_PER_DAY` (default 120) per account and address, and `AI_REQUESTS_PER_DAY_TOTAL` (default 1000) for the whole server. Each visitor runs one AI request at a time. Past a limit the server answers 429 with `Retry-After`; saved dashboards, filters and refreshes don't count.
- `DEMO_SIGN_IN=role` (the default) signs in to a demo account with one click by role. `DEMO_SIGN_IN=password` asks for an email and password; use it on a server others can reach.
- It calls the Azure OpenAI v1 API, so no API version is needed. Without the Azure settings the reference dashboard still works and `POST /api/dashboards/generate` answers 503.
- The web app reads only `SYNCFUSION_LICENSE_KEY` from it. Without a key the Syncfusion trial banner shows.

## Run
One server runs the whole app: the API and the built web app, on one port. In this folder:

```powershell
npm install
npm --prefix web install
npm run seed
npm run serve
```

Copy `.env.example` to `.env` and fill it in before `npm run serve`. Then open http://127.0.0.1:8787 and pick an account. `npm run serve` builds the web app into `web/dist/` and starts the server; after that, `npm start` is enough until the web code changes. To work on the web app with live reload, run `npm --prefix web run dev` alongside the server and open http://localhost:5174.

## Commands
Run these in this folder:

| Command | What it does |
| --- | --- |
| `npm install` | Installs the server and shared packages |
| `npm --prefix web install` | Installs the web app's packages |
| `npm run seed` | Builds the sample database in `data/pgdata/` (about 12 s). Does nothing if it already exists; add `-- --force` to rebuild |
| `npm run accounts` | Creates or updates the three demo accounts in `data/app/` from the `DEMO_PASSWORD_*` values in `.env`. Never prints a password. A changed password signs that account out everywhere |
| `npm run serve` | Builds the web app and starts the server: the API and the web app as one service on http://127.0.0.1:8787 |
| `npm start` | Starts the server on http://127.0.0.1:8787. Serves the web app too once `npm run build` has built it |
| `npm --prefix web run dev` | Starts the web dev server with live reload on http://localhost:5174, for changing the app. Start the server first |
| `npm run typecheck` | Type-checks the shared package, the server and the web app |
| `npm run build` | Builds the web app into `web/dist/` |
| `npm run verify` | Type checks and the web build: the check to run before a commit |
| `npm run benchmark` | Times each query tool and a full dashboard against `data/pgdata/` |

From another folder, add `--prefix` and the path to this folder, for example `npm --prefix path/to/sales-dashboard start`.

## API

| Endpoint | Returns |
| --- | --- |
| `GET /api/health` | `{ ok, as_of, ai, accounts, sign_in }` (`ai` is `configured` or `not_configured`; `accounts` is `ready` or `none`; `sign_in` is `role` or `password`) |
| `POST /api/auth/sign-in` `{ email, password, remember? }` | `{ account }` and an httpOnly session cookie (8 hours; kept across browser restarts only with `remember`). A wrong password and an unknown email get the same 401. Repeated failures get 429 with `retry-after` |
| `POST /api/auth/role-sign-in` `{ role, remember? }` | `{ account }` and the session cookie for that role's demo account. Only when `DEMO_SIGN_IN=role`; otherwise 403 |
| `POST /api/auth/sign-out` | 204; ends the session |
| `GET /api/auth/session` | `{ account }` for the signed-in account, or 401 |
| `GET /api/data/summary` | `{ orders, tables, from, to, access }` for the Home screen's connected-data card. Signed-in accounts only |
| `GET /api/data/catalog` | The ten business tables with row counts, columns and descriptions; the typed query tools; the query limits. Signed-in accounts only |
| `GET /api/data/sample?table=` | The newest 8 rows of one business table, filtered by the account's region scope. Unknown or internal tables answer 404 |
| `POST /api/dashboards/open` `{ document, unsupportedPart? }` | Server-Sent Events: reopens a dashboard (saved, or built earlier this session) on a new surface with fresh data, in the caller's scope. The AI is not called. `unsupportedPart` (Developer only) adds one component outside the catalog, so the guard can be seen dropping it |
| `GET /api/saved` | `{ dashboards, shared, accounts }`: the signed-in account's saved dashboards, those other accounts shared with it (with the sharer's role), and the other accounts it can share with, by role. Layout and queries only, never numbers |
| `POST /api/saved` | `{ document, question, versions }`: saves a dashboard, or updates its earlier saved copy. At most 50 per account |
| `POST /api/saved/delete` | `{ id }`: deletes one of the account's own saved dashboards |
| `POST /api/saved/share` | `{ id, everyone, roles }`: shares one of the account's own dashboards with every other account, or with the chosen roles only; `everyone: false` with no roles stops sharing. The form `{ id, shared }` is also accepted. Each viewer still sees only their own scope's data |
| `POST /api/dashboards/filter` `{ current, filters }` | Server-Sent Events: re-runs the dashboard's queries for a new period, region or channel and streams only what changed. No model call |
| `GET /api/classic/sales` | The classic page's data: three fixed queries (headline numbers, net sales by region, monthly trend), in the account's scope |
| `GET /api/dashboards/reference/stream?part=all\|data` | Server-Sent Events: `plan` (the dashboard document), `a2ui` (one A2UI message), `log` (guard and query log), `done` (summary) |
| `POST /api/dashboards/generate` `{ question, history?, dashboard? }` | Server-Sent Events: `status`, `intent`, `plan`, `a2ui`, `log` (model calls with time and tokens, plan issues, guard, queries), `done`, or `error`. With `dashboard` (the document on screen), a follow-up that changes it streams only the changes to that surface |
| `POST /api/dashboards/refresh` `{ surfaceId, queries }` | Server-Sent Events: the data only for a dashboard on screen, in the account's scope |
| `POST /api/dashboards/restore` `{ current, target }` | Server-Sent Events: `plan`, then only the components and data that differ between two versions of the same dashboard (undo, redo). No model call |

A dashboard document (`plan` event) holds the validated components without presets and the named queries. The browser keeps one per version and sends it back with a follow-up or an undo; the server validates it again on the way in, so a changed document gains nothing.

Every dashboard endpoint needs a signed-in session, and POST requests from another origin are refused. There are three accounts, named by role: Sales leader (all regions), Regional manager (Europe only) and Developer (all regions, plus render diagnostics in the web app). The data scope comes from the session on the server; no request parameter can widen it.

Grid features also follow the account, set in `server/src/accounts/roles.ts`. Every account gets a filter row on data grids; Sales leader and Developer also get Excel and CSV download buttons on the grid's panel, and the Regional manager does not. The server adds these to each grid it streams, so a shared dashboard opens with the viewer's own features, and anything the model writes for them is removed. Filters and downloads work on the rows the grid has loaded.

Downloads can also be asked for in the AI Builder ("export to Excel", "download as CSV", "put this in a spreadsheet"). A plain request is recognised in the browser and runs without an AI call; other wordings go through the AI's message router, which classifies them as `export`. Either way the download uses the table's own Excel or CSV export and follows the panel's buttons, so an account without download buttons gets an explanation instead of a file. A dashboard without a table gets suggestions for adding one.

## Good to know
- The data is fixed as of Dec 1, 2026. "Last month" always means November 2026, so numbers are the same on every run.
- Only one process may open a database folder at a time. Stop the server before `npm run seed -- --force` or `npm run benchmark`.
- The server listens on 127.0.0.1 by default. Set `HOST=0.0.0.0` in `.env` to accept connections from other machines, and use `DEMO_SIGN_IN=password` when others can reach it.
- `data/` is not checked in. `npm run seed` always produces the same data.
- The data starts on Dec 1, 2024, so a period can only be compared with one inside the data. The model is told to compare "this year so far" with the same days of last year.
- A typical generated dashboard takes 8–18 s: about 2 s to classify the question, 7–14 s to design the layout, under 1 s for the queries. A follow-up takes 3–7 s.
- A chart whose definition changes in a follow-up gets a new id (`chart-…--r2`), so the browser draws it fresh: a Syncfusion chart loads the modules for its series types when it is first drawn.
- The model can use line, area, column and bar charts, doughnuts (`SyncfusionAccumulationChart`), heatmaps (`SyncfusionHeatMap`), and one data grid (`SyncfusionDataGrid`) or pivot table (`SyncfusionPivotView`). Grid rows are capped at 2,000, and sorting and paging happen in the browser on the loaded rows. The line under the grid says how many rows matched in total.
- Heatmaps and pivot tables read the `sales_matrix` tool: one row per combination of two or three dimensions (region, channel, segment, brand, category, month) with up to three of net sales, gross sales, discounts, returns value, units and orders. Ratios such as margin aren't offered, because a pivot table's totals add the cells up. A request for more than 2,000 cells is refused with a clear message.
- The data grid, heatmap and pivot table code loads the first time a dashboard uses one (about 52 kB, 49 kB and 197 kB compressed, plus the grid's shared base of about 310 kB), not with the rest of the app. The Classic page loads with the grid on its first visit.
- Every API response carries security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cross-Origin-Resource-Policy` and a Content Security Policy that blocks loading anything). The built web app has its own Content Security Policy that keeps scripts, styles, fonts and requests on its origin. It allows `'unsafe-eval'` and inline styles, which Syncfusion needs, and Azure Application Insights, where Syncfusion's base library sends component usage telemetry.
- The app registers its own adapter for `SyncfusionAccumulationChart`. The published adapter's schema doesn't declare `dataSource` as a data binding, so the chart would receive `{ "path": … }` instead of rows. The host adapter renders the same EJ2 component with a schema that declares the binding; the Syncfusion package itself is unchanged.
- The app also registers its own adapters for `SyncfusionHeatMap` and `SyncfusionPivotView`. The published heatmap draws rows of objects only for bubble tiles, so the host adapter turns the rows into the heatmap's table of cells. The published pivot table expects its rows inside `dataSourceSettings`, where an A2UI data binding isn't resolved, and loads every pivot module; the host adapter takes a top-level `dataSource` binding and loads only Excel export, and only for accounts allowed to download.

## Third-party assets
- Fonts in `web/public/fonts/` (Inter, Plus Jakarta Sans, Geist Mono) are distributed under the SIL Open Font License 1.1.
- Syncfusion Essential Studio components require a license key: a free community license or a commercial license. Set it as `SYNCFUSION_LICENSE_KEY` in `.env`.

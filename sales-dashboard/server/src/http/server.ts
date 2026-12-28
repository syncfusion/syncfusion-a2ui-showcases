// Sales server: the API, which streams A2UI dashboards over Server-Sent Events built from live queries, and the built web app.
// Built on node:http with no framework. Every dashboard route needs a signed-in session; the account's data scope comes
// from the session, so neither the browser nor the model can widen it.
//
//   GET  /api/health                                       → { ok, as_of, ai, accounts, sign_in }
//   POST /api/auth/sign-in      { email, password, remember? } → { account } and the session cookie
//   POST /api/auth/role-sign-in { role, remember? }         → { account } and the session cookie (DEMO_SIGN_IN=role only)
//   POST /api/auth/sign-out                                 → 204, cookie cleared
//   GET  /api/auth/session                                  → { account }, or 401 when signed out
//   GET  /api/data/summary                                  → { orders, tables, from, to, access }
//   GET  /api/data/catalog                                  → business tables, query tools and query limits
//   GET  /api/data/sample?table=                            → newest rows of one business table, in the account's scope
//   GET  /api/classic/sales                                 → the classic page's fixed queries, in the account's scope
//   GET  /api/dashboards/reference/stream?part=all|data     → SSE: plan, a2ui, log, done
//   POST /api/dashboards/generate  { question, history?, dashboard? }
//                                                           → SSE: status, intent, plan, a2ui, log, done, error
//   POST /api/dashboards/refresh   { surfaceId, queries }   → SSE: a2ui (data only), log, done
//   POST /api/dashboards/restore   { current, target }      → SSE: plan, a2ui (changes only), log, done
//   POST /api/dashboards/filter    { current, filters }     → SSE: plan, a2ui (changed data only), log, done; no AI call
//   POST /api/dashboards/open      { document, unsupportedPart? } → SSE: plan, a2ui, log, done; no AI call
//   GET  /api/saved                                         → { dashboards, shared, accounts }
//   POST /api/saved                { document, question?, versions?, id? } → { dashboard }; 409 at the limit
//   POST /api/saved/delete         { id }                   → { ok }
//   POST /api/saved/share          { id, everyone, roles } or { id, shared } → { dashboard }
//
// `dashboard`, `current` and `target` are dashboard documents the server streamed earlier. The browser keeps them for
// follow-ups and undo; they are validated again here, so a changed document gains nothing.
//
// Every other GET serves the built web app (web/dist) when it has been built, so one service runs the whole app.
//
// Start with `npm start`. Settings come from ../.env (see .env.example). Listens on HOST (default 127.0.0.1).
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { guardComponents } from '@sales/a2ui/component-guard';
import { CATALOG_ID, DASHBOARD_SURFACE_ID, QUERY_NAME_PATTERN } from '@sales/a2ui/constants';
import type { DashboardDocument } from '@sales/a2ui/types';
import { dataSummary } from '../tools/data-summary.ts';
import { dataCatalog, sampleRows } from '../tools/data-catalog.ts';
import { classicPageData } from '../tools/classic-page.ts';
import { nameComparisonSeries } from '../a2ui/period-series-names.ts';
import { referenceDashboardComponents, referenceDashboardQueries, referenceDashboardSummary, referenceDashboardTitle } from '@sales/a2ui/reference-dashboard';
import { openSalesData } from '../db/open.ts';
import type { Scope, ToolContext } from '../tools/common.ts';
import { AccountStore, type Account } from '../accounts/account-store.ts';
import { openAppDatabase } from '../accounts/app-database.ts';
import { SavedDashboardStore } from '../accounts/saved-dashboards.ts';
import { ROLE_IDS, ROLES } from '../accounts/roles.ts';
import { SignInLimiter } from '../accounts/sign-in-limiter.ts';
import { AiUsageLimiter, aiUsageLimitsFrom } from './ai-usage-limiter.ts';
import { createWebAppHandler, type WebAppHandler } from './web-app.ts';
import { clearedSessionCookie, isSameOrigin, readCookie, SESSION_COOKIE, sessionCookie } from './session-cookie.ts';
import { TOOL_NAMES } from '../tools/registry.ts';
import { dashboardStream } from '../a2ui/dashboard-stream.ts';
import { queryShapes } from '../a2ui/query-shapes.ts';
import { filterDashboard, generateDashboard, restoreDashboard, type GenerationEvent } from '../agents/generate-dashboard.ts';
import { DashboardFiltersSchema } from '../a2ui/dashboard-filters.ts';
import { AzureOpenAiClient, readAzureOpenAiConfig, type ModelClient } from '../agents/model-client.ts';

type Db = { asOf: string; context: (scope?: Scope) => ToolContext };
export type AppOptions = {
  accounts: AccountStore;
  /** Saved dashboards; without it the saved-dashboard routes answer 503. */
  saved?: SavedDashboardStore;
  model?: ModelClient | null;
  /** Failed sign-ins allowed per email, and per client address, before attempts are refused for a while. */
  limiters?: { email: SignInLimiter; address: SignInLimiter };
  /** Limits on AI requests per visitor and per server; read from the AI_REQUESTS_* settings when not given. */
  aiLimiter?: AiUsageLimiter;
  /**
   * How people sign in. `role` (the default): pick a demo account and sign in with one click. `password`: email and
   * password, for a server that should not be open to anyone who can reach it. Read from DEMO_SIGN_IN when not given.
   */
  signInMode?: SignInMode;
  /** Serves the built web app for every address outside /api; without it only the API is served. */
  webApp?: WebAppHandler | null;
};

export type SignInMode = 'role' | 'password';
const signInModeFrom = (value: string | undefined): SignInMode => (value?.trim().toLowerCase() === 'password' ? 'password' : 'role');

const MAX_BODY_BYTES = 256 * 1024;

const RoleSignInBody = z.object({
  role: z.enum(['sales_leader', 'regional_manager', 'developer']),
  remember: z.boolean().default(false)
}).strict();

const SignInBody = z.object({
  email: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
  remember: z.boolean().default(false)
}).strict();
const SurfaceIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
const QueriesSchema = z.array(z.object({
  path: z.string().regex(/^\/data\/[a-z][a-z0-9_]{0,31}$/).refine((p) => QUERY_NAME_PATTERN.test(p.slice(6))),
  tool: z.enum(TOOL_NAMES as [string, ...string[]]),
  args: z.record(z.unknown())
}).strict()).min(1).max(8);
const DocumentSchema = z.object({
  surfaceId: SurfaceIdSchema,
  revision: z.number().int().min(1).max(999),
  title: z.string().max(80),
  summary: z.string().max(400),
  queries: QueriesSchema,
  components: z.array(z.object({ id: z.string().min(1).max(80), component: z.string().min(1).max(60) }).passthrough()).min(1).max(80)
}).strict();
const GenerateBody = z.object({
  question: z.string().trim().min(2, 'Ask a question.').max(500, 'Keep the question under 500 characters.'),
  history: z.array(z.object({ question: z.string().max(500), intent: z.string().max(400).optional(), action: z.enum(['new', 'edit']).optional() }).strict()).max(5).default([]),
  dashboard: DocumentSchema.optional()
}).strict();
const RefreshBody = z.object({ surfaceId: SurfaceIdSchema, queries: QueriesSchema }).strict();
/** `unsupportedPart` (Developer only) adds one component the catalog doesn't allow, so the guard can be shown dropping it. */
const OpenBody = z.object({ document: DocumentSchema, unsupportedPart: z.boolean().optional() }).strict();

/** A component no catalog allows, added on request to show the guard working. */
const UNSUPPORTED_PART = { id: 'unsupported-code-editor', component: 'SyncfusionCodeEditor', value: 'SELECT * FROM sales.orders' };
// `id` names the saved copy to update: a saved dashboard opened again is on a new surface, so the surface can't find it.
const SaveBody = z.object({ id: z.string().uuid().optional(), question: z.string().max(500).default(''), versions: z.number().int().min(1).max(999).default(1), document: DocumentSchema }).strict();
const DeleteSavedBody = z.object({ id: z.string().uuid() }).strict();
// `{ id, shared }` is also accepted: true shares with every account, false stops sharing.
const ShareSavedBody = z.union([
  z.object({ id: z.string().uuid(), shared: z.boolean() }).strict(),
  z.object({ id: z.string().uuid(), everyone: z.boolean(), roles: z.array(z.enum(ROLE_IDS)).max(ROLE_IDS.length) }).strict()
]);
const FilterBody = z.object({ current: DocumentSchema, filters: DashboardFiltersSchema }).strict();
const RestoreBody = z.object({ current: DocumentSchema, target: DocumentSchema }).strict()
  .refine((b) => b.current.surfaceId === b.target.surfaceId, 'current and target must be versions of the same dashboard.');

/**
 * A document from the browser, validated again: components through the guard (against the document's own queries),
 * so whatever was changed on the way, only allowed components and props come back into play.
 */
function revalidate(doc: z.infer<typeof DocumentSchema>): DashboardDocument {
  const components = guardComponents(structuredClone(doc.components) as DashboardDocument['components'], { queries: queryShapes(doc.queries) }).components;
  return { ...doc, components };
}

/** The reference dashboard's components, with comparison series named by period like every generated dashboard. */
const referenceComponents = (ctx: Pick<ToolContext, 'asOf' | 'dataStart'>) => nameComparisonSeries(referenceDashboardComponents, referenceDashboardQueries, ctx);

/** The reference dashboard as a document, so a follow-up can change it like any generated dashboard. */
const referenceDocument = (ctx: Pick<ToolContext, 'asOf' | 'dataStart'>): DashboardDocument => ({
  surfaceId: DASHBOARD_SURFACE_ID,
  revision: 1,
  title: referenceDashboardTitle,
  summary: referenceDashboardSummary,
  queries: referenceDashboardQueries,
  components: guardComponents(structuredClone(referenceComponents(ctx)), { queries: queryShapes(referenceDashboardQueries) }).components
});

/**
 * Headers on every API response: no MIME sniffing, never framed, no referrer, and a policy that lets an API response
 * load nothing at all if it is ever opened as a page.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'"
};

/** How often a stream sends a keep-alive comment when it has nothing else to send. */
const HEARTBEAT_MS = 10_000;

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

/** The account as the browser sees it: role and scope label, no ids or region lists. */
const publicAccount = (a: Account) => ({ email: a.email, role: a.role, label: a.label, initials: a.initials, scope: a.scope.label, grid: a.grid });

/** One SSE frame. Each event is one JSON line, so a message is never split across frames. */
function sseFrame(e: GenerationEvent): string {
  const data = e.type === 'a2ui' ? e.message
    : e.type === 'log' ? e.entry
    : e.type === 'done' ? e.summary
    : e.type === 'intent' ? e.result
    : e.type === 'plan' ? e.plan
    : e.type === 'status' ? { stage: e.stage, message: e.message }
    : e.type === 'draft' ? { title: e.title, components: e.components, queries: e.queries }
    : { code: e.code, message: e.message };
  return `event: ${e.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new Error('too_large');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function body<T>(req: IncomingMessage, res: ServerResponse, schema: z.ZodType<T>): Promise<T | null> {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) { json(res, 415, { error: 'Send JSON (content-type: application/json).' }); return null; }
  let raw: unknown;
  try {
    raw = await readJson(req);
  } catch (e) {
    json(res, (e as Error).message === 'too_large' ? 413 : 400, { error: (e as Error).message === 'too_large' ? 'The request is too large.' : 'The request body is not valid JSON.' });
    return null;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) { json(res, 400, { error: parsed.error.issues.map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`).join('; ') }); return null; }
  return parsed.data;
}

/** Streams events as SSE until done or the client disconnects. A disconnect cancels the model calls in flight. */
async function sse(req: IncomingMessage, res: ServerResponse, label: string, run: (signal: AbortSignal) => AsyncGenerator<GenerationEvent>) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.write(`: ${label}\n\n`);
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  // A comment line while the model is thinking, so proxies and tunnels don't close a quiet connection.
  const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), HEARTBEAT_MS);
  const events = run(abort.signal);
  try {
    for await (const e of events) {
      if (abort.signal.aborted) break;
      res.write(sseFrame(e));
    }
  } catch (err) {
    console.error('Stream failed:', err);
    if (!abort.signal.aborted) res.write(sseFrame({ type: 'error', code: 'internal', message: 'The dashboard could not be built.' }));
  } finally {
    clearInterval(heartbeat);
    await events.return(undefined);
    res.end();
  }
}

const KNOWN_ROUTES = ['/api/health', '/api/auth/sign-in', '/api/auth/role-sign-in', '/api/auth/sign-out', '/api/auth/session', '/api/data/summary', '/api/dashboards/reference/stream', '/api/dashboards/generate', '/api/dashboards/refresh', '/api/dashboards/restore', '/api/dashboards/filter', '/api/dashboards/open', '/api/saved', '/api/saved/delete', '/api/saved/share', '/api/data/catalog', '/api/data/sample', '/api/classic/sales'];

export function createApp(db: Db, options: AppOptions): Server {
  const config = readAzureOpenAiConfig();
  const model = options.model !== undefined ? options.model : config ? new AzureOpenAiClient(config) : null;
  const { accounts, saved } = options;
  const signInMode = options.signInMode ?? signInModeFrom(process.env.DEMO_SIGN_IN);
  const limiters = options.limiters ?? { email: new SignInLimiter(), address: new SignInLimiter({ maxFailures: 20, windowMs: 15 * 60_000 }) };
  const aiLimiter = options.aiLimiter ?? new AiUsageLimiter(aiUsageLimitsFrom(process.env));

  /** The request context for an account: its data scope for every query and its grid features for every grid. */
  const contextFor = (account: Account): ToolContext => ({ ...db.context(account.scope), grid: account.grid });

  /** The signed-in account, or null after answering 401. */
  async function signedIn(req: IncomingMessage, res: ServerResponse): Promise<Account | null> {
    const account = await accounts.accountForSession(readCookie(req, SESSION_COOKIE));
    if (!account) json(res, 401, { error: 'Sign in to continue.' });
    return account;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = `${req.method} ${url.pathname}`;
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);

    if (req.method === 'POST' && !isSameOrigin(req)) return json(res, 403, { error: 'Requests must come from this app.' });

    if (route === 'GET /api/health') return json(res, 200, { ok: true, as_of: db.asOf, ai: model ? 'configured' : 'not_configured', accounts: (await accounts.count()) > 0 ? 'ready' : 'none', sign_in: signInMode });

    if (route === 'POST /api/auth/sign-in') {
      const input = await body(req, res, SignInBody);
      if (!input) return;
      const keys = { email: [input.email.toLowerCase()], address: [req.socket.remoteAddress ?? 'unknown'] };
      const wait = Math.max(limiters.email.retryAfter(keys.email), limiters.address.retryAfter(keys.address));
      if (wait > 0) return json(res, 429, { error: `Too many attempts. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? 's' : ''}.` }, { 'retry-after': String(wait) });
      const account = await accounts.verify(input.email, input.password);
      if (!account) {
        limiters.email.fail(keys.email);
        limiters.address.fail(keys.address);
        return json(res, 401, { error: 'That email and password don\'t match an account.' });
      }
      limiters.email.succeed(keys.email);
      const session = await accounts.createSession(account.id);
      return json(res, 200, { account: publicAccount(account) }, { 'set-cookie': sessionCookie(session.token, session.expiresAt, input.remember === true) });
    }

    if (route === 'POST /api/auth/role-sign-in') {
      if (signInMode !== 'role') return json(res, 403, { error: 'This server asks for an email and password.' });
      const input = await body(req, res, RoleSignInBody);
      if (!input) return;
      const account = await accounts.accountForRole(input.role);
      const session = await accounts.createSession(account.id);
      return json(res, 200, { account: publicAccount(account) }, { 'set-cookie': sessionCookie(session.token, session.expiresAt, input.remember === true) });
    }

    if (route === 'POST /api/auth/sign-out') {
      await accounts.endSession(readCookie(req, SESSION_COOKIE));
      res.writeHead(204, { 'set-cookie': clearedSessionCookie(), 'cache-control': 'no-store' });
      return void res.end();
    }

    if (route === 'GET /api/auth/session') {
      const account = await signedIn(req, res);
      if (account) json(res, 200, { account: publicAccount(account) });
      return;
    }

    if (route === 'GET /api/classic/sales') {
      const account = await signedIn(req, res);
      if (!account) return;
      try {
        return json(res, 200, await classicPageData(contextFor(account)));
      } catch {
        return json(res, 503, { error: 'The sales database is unavailable right now.' });
      }
    }

    if (route === 'GET /api/data/summary') {
      const account = await signedIn(req, res);
      if (!account) return;
      try {
        return json(res, 200, await dataSummary(contextFor(account)));
      } catch {
        return json(res, 503, { error: 'The sales database is unavailable right now.' });
      }
    }

    if (route === 'GET /api/dashboards/reference/stream') {
      const account = await signedIn(req, res);
      if (!account) return;
      const part = url.searchParams.get('part') === 'data' ? 'data' : 'all';
      const ctx = contextFor(account);
      return void sse(req, res, `${account.label} · ${account.scope.label}`, async function* () {
        if (part === 'all') yield { type: 'plan', plan: { mode: 'create', document: referenceDocument(ctx) } } satisfies GenerationEvent;
        yield* dashboardStream(ctx, { surfaceId: DASHBOARD_SURFACE_ID, catalogId: CATALOG_ID, components: referenceComponents(ctx), queries: referenceDashboardQueries, part });
      });
    }

    if (route === 'POST /api/dashboards/generate') {
      const account = await signedIn(req, res);
      if (!account) return;
      if (!model) return json(res, 503, { error: 'AI generation is not configured. Set the Azure OpenAI values in .env and restart the server.' });
      const input = await body(req, res, GenerateBody);
      if (!input) return;
      // A visitor is an account seen from one address: one shared sample account used by many people is limited per person.
      const usage = aiLimiter.begin(`${account.id}|${req.socket.remoteAddress ?? 'unknown'}`);
      if ('reason' in usage) return json(res, 429, { error: usage.message, reason: usage.reason }, { 'retry-after': String(usage.retryAfter) });
      try {
        return await sse(req, res, `${account.label} · ${account.scope.label}`, (signal) =>
          generateDashboard(model, contextFor(account), { question: input.question, history: input.history, dashboard: input.dashboard && revalidate(input.dashboard) }, signal));
      } finally {
        usage.release();
      }
    }

    if (route === 'POST /api/dashboards/refresh') {
      const account = await signedIn(req, res);
      if (!account) return;
      const input = await body(req, res, RefreshBody);
      if (!input) return;
      return sse(req, res, `${account.label} · ${account.scope.label}`, () =>
        dashboardStream(contextFor(account), { surfaceId: input.surfaceId, catalogId: CATALOG_ID, components: [], queries: input.queries, part: 'data' }));
    }

    if (route === 'POST /api/dashboards/filter') {
      const account = await signedIn(req, res);
      if (!account) return;
      const input = await body(req, res, FilterBody);
      if (!input) return;
      return sse(req, res, `${account.label} · ${account.scope.label}`, () => filterDashboard(contextFor(account), revalidate(input.current), input.filters));
    }

    if (route === 'POST /api/dashboards/restore') {
      const account = await signedIn(req, res);
      if (!account) return;
      const input = await body(req, res, RestoreBody);
      if (!input) return;
      return sse(req, res, `${account.label} · ${account.scope.label}`, () =>
        restoreDashboard(contextFor(account), revalidate(input.current), revalidate(input.target)));
    }

    if (route === 'GET /api/data/catalog' || route === 'GET /api/data/sample') {
      const account = await signedIn(req, res);
      if (!account) return;
      const ctx = contextFor(account);
      try {
        if (route === 'GET /api/data/catalog') return json(res, 200, await dataCatalog(ctx));
        const sample = await sampleRows(ctx, url.searchParams.get('table') ?? '');
        return sample ? json(res, 200, { ...sample, scope: account.scope.label }) : json(res, 404, { error: 'There is no business table with that name.' });
      } catch {
        return json(res, 503, { error: 'The sales database is unavailable right now.' });
      }
    }

    if (route === 'POST /api/dashboards/open') {
      const account = await signedIn(req, res);
      if (!account) return;
      const input = await body(req, res, OpenBody);
      if (!input) return;
      // A dashboard opened again (a saved one, or an earlier one from this session) is checked again and gets a new
      // surface; its queries run in the scope of the account opening it.
      const ctx = contextFor(account);
      const addUnsupported = input.unsupportedPart === true && account.role === 'developer';
      const source = structuredClone(input.document.components) as DashboardDocument['components'];
      if (addUnsupported) {
        source.push(UNSUPPORTED_PART as DashboardDocument['components'][number]);
        const root = source.find((c) => c.id === 'root') as { children?: string[] } | undefined;
        root?.children?.push(UNSUPPORTED_PART.id);
      }
      // The stream checks `source` again and logs what it removes; the plan carries the checked version.
      const guarded = guardComponents(structuredClone(source), { queries: queryShapes(input.document.queries) });
      const doc = { ...input.document, components: guarded.components, surfaceId: `dashboard-${randomUUID().slice(0, 8)}` };
      return void sse(req, res, `${account.label} · ${account.scope.label}`, async function* () {
        yield { type: 'plan', plan: { mode: 'create', document: doc } } satisfies GenerationEvent;
        yield* dashboardStream(ctx, { surfaceId: doc.surfaceId, catalogId: CATALOG_ID, components: source, queries: doc.queries });
      });
    }

    if (route === 'GET /api/saved' || route === 'POST /api/saved' || route === 'POST /api/saved/delete' || route === 'POST /api/saved/share') {
      const account = await signedIn(req, res);
      if (!account) return;
      if (!saved) return json(res, 503, { error: 'Saved dashboards are not available on this server.' });
      if (route === 'GET /api/saved') {
        // The other accounts this one can share with, by role.
        const others = ROLE_IDS.filter((r) => r !== account.role).map((r) => ({ id: r, label: ROLES[r].label, initials: ROLES[r].initials, scope: ROLES[r].regions ? `${ROLES[r].regions.join(', ')} region data` : 'All regions' }));
        return json(res, 200, { dashboards: await saved.list(account.id), shared: await saved.listShared(account.id, account.role), accounts: others });
      }
      if (route === 'POST /api/saved/share') {
        const input = await body(req, res, ShareSavedBody);
        if (!input) return;
        const target = 'shared' in input ? { everyone: input.shared, roles: [] } : { everyone: input.everyone, roles: input.roles };
        const updated = await saved.setShared(account.id, account.role, input.id, target);
        return updated ? json(res, 200, { dashboard: updated }) : json(res, 404, { error: 'That dashboard is not one of yours.' });
      }
      if (route === 'POST /api/saved/delete') {
        const input = await body(req, res, DeleteSavedBody);
        if (!input) return;
        return (await saved.remove(account.id, input.id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'That dashboard is not saved.' });
      }
      const input = await body(req, res, SaveBody);
      if (!input) return;
      const stored = await saved.save(account.id, { id: input.id, question: input.question ?? '', versions: input.versions ?? 1, document: revalidate(input.document) });
      return stored ? json(res, 200, { dashboard: stored }) : json(res, 409, { error: 'You have saved the most dashboards you can keep. Delete one first.' });
    }

    if (url.pathname.startsWith('/api/')) {
      const known = KNOWN_ROUTES.includes(url.pathname);
      return json(res, known ? 405 : 404, { error: known ? `${req.method} is not supported here.` : `Nothing at ${url.pathname}.` });
    }
    if (options.webApp?.(req, res, url.pathname)) return;
    return json(res, 404, { error: `Nothing at ${url.pathname}.` });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      console.error('Request failed:', err);
      if (!res.headersSent) json(res, 500, { error: 'Something went wrong on the server.' });
      else res.end();
    });
  });
  // Keep idle connections open longer than proxies and tunnels do (they commonly reuse a connection for 60 s), so a
  // proxy never sends a request on a connection the server has just closed.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  return server;
}

if (import.meta.main) {
  const db = await openSalesData();
  const appDb = await openAppDatabase();
  const accounts = new AccountStore(appDb);
  await accounts.purgeExpired();
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST?.trim() || '127.0.0.1';
  const webApp = createWebAppHandler(join(import.meta.dirname, '..', '..', '..', 'web', 'dist'));
  const server = createApp(db, { accounts, saved: new SavedDashboardStore(appDb), webApp });
  const accountCount = await accounts.count();
  server.listen(port, host, () => {
    const ai = readAzureOpenAiConfig() ? 'AI generation on' : 'AI generation off (set Azure OpenAI values in .env)';
    const address = `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
    console.log(`Sales server on ${address} (data as of ${db.asOf}; ${ai})`);
    console.log(webApp ? `Web app: ${address}` : 'Web app not built: run npm run build to serve it here, or npm run dev in web.');
    if (!accountCount) console.warn('No accounts yet: set the DEMO_PASSWORD_* values in .env, stop the server and run npm run accounts.');
  });
  const stop = async () => {
    server.close();
    server.closeAllConnections();
    await db.close();
    await appDb.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

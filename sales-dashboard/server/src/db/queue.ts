// The single way the app reaches the database. PGlite has one connection, so queries run one at a time,
// lowest priority number first (KPIs before charts before grids), each with a timeout.
//
// A job is only handed to a worker that has the database open. While a worker is starting, restarting or
// unavailable, jobs wait in the queue (or fail straight away when the database is unavailable), so a crash
// can never strand a job or finish it twice.
import { Worker } from 'node:worker_threads';
import type { WorkerMessage, WorkerRequest } from './worker.ts';
import { QueryLog } from '../log/query-log.ts';

export type QueryRequest = {
  sql: string;
  params?: unknown[];
  /** 0 = KPIs, 1 = charts (default), 2 = detail grids. */
  priority?: number;
  timeoutMs?: number;
  tool?: string;
  label?: string;
  scope?: string;
};

export type QueryFailureCode = 'timeout' | 'query_error' | 'rejected' | 'db_unavailable' | 'closed';
export type QueryOutcome<T = Record<string, unknown>> =
  | { ok: true; rows: T[]; fields: string[]; waitMs: number; runMs: number; dbMs: number }
  | { ok: false; code: QueryFailureCode; message: string; sqlState?: string; waitMs: number; runMs: number };

/** The parts of a worker thread the queue uses. */
export type WorkerLike = {
  on(event: 'message' | 'error' | 'exit', listener: (arg: any) => void): unknown;
  postMessage(m: WorkerRequest): void;
  terminate(): Promise<unknown>;
};

export type DbQueueOptions = {
  dataDir: string;
  timeoutMs?: number;
  log?: QueryLog;
  /** After the database fails to open, or keeps crashing, wait this long before trying again. Default 10 s. */
  retryAfterMs?: number;
  /** A waiting job moves up one priority level per this many ms, so grids can't be starved. Default 2 s. */
  ageStepMs?: number;
  createWorker?: (dataDir: string) => WorkerLike;
};

type Job = {
  id: number;
  req: QueryRequest;
  queuedAt: number;
  startedAt?: number;
  timer?: NodeJS.Timeout;
  done?: boolean;
  resolve: (o: QueryOutcome<any>) => void;
};

type State = 'idle' | 'starting' | 'ready' | 'unavailable' | 'closed';
const MAX_CRASHES_PER_MINUTE = 5;

const defaultWorker = (dataDir: string): WorkerLike => new Worker(new URL('./worker.ts', import.meta.url), { workerData: { dataDir } });

// Query tools only send one fixed SELECT with bind parameters. This check catches programming errors (a stray
// semicolon, a write, a function that reaches outside the sales schema). It is not a defence against hostile
// SQL: PGlite's session user is always a superuser, so the real boundary is that no model-written SQL gets here.
const FORBIDDEN = /;|\b(set_config|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|lo_import|lo_export|lo_from_bytea|dblink\w*|pg_terminate_backend|pg_cancel_backend|pg_reload_conf)\b|\bcopy\s|\bset\s+(local\s+|session\s+)?(role|session)\b|\bU&/i;
export function checkSql(sql: string): string | null {
  const s = sql.replace(/--[^\n]*/g, ' ').trim();
  if (!/^(select|with)\b/i.test(s)) return 'Only a single SELECT can run.';
  const bad = s.match(FORBIDDEN);
  return bad ? `Not allowed in a query: "${bad[0].trim()}".` : null;
}

export class DbQueue {
  readonly opts: DbQueueOptions;
  readonly log: QueryLog;
  meta: Record<string, string> = {};
  openMs = 0;
  restarts = 0;
  #state: State = 'idle';
  #closing = false;
  #worker?: WorkerLike;
  #generation = 0;
  #stopping: Promise<unknown> = Promise.resolve();
  #pending: Job[] = [];
  #busy?: Job;
  #seq = 0;
  #crashes: number[] = [];
  #unavailableUntil = 0;
  #lastError = '';
  #firstOpen?: { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void; settled: boolean };

  constructor(opts: DbQueueOptions) {
    this.opts = opts;
    this.log = opts.log ?? new QueryLog();
  }

  /** Opens the database. Resolves once a worker has it open; rejects if the first attempt fails. */
  start(): Promise<void> {
    if (!this.#firstOpen) {
      let resolve!: () => void;
      let reject!: (e: Error) => void;
      const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
      promise.catch(() => {});
      this.#firstOpen = { promise, resolve, reject, settled: false };
      if (this.#state === 'idle') this.#spawn();
    }
    return this.#firstOpen.promise;
  }

  get depth() {
    return this.#pending.length + (this.#busy ? 1 : 0);
  }

  get state(): State {
    return this.#state;
  }

  run<T = Record<string, unknown>>(req: QueryRequest): Promise<QueryOutcome<T>> {
    return new Promise((resolve) => {
      const job: Job = { id: ++this.#seq, req, queuedAt: performance.now(), resolve };
      if (this.#closing) return this.#finish(job, { ok: false, code: 'closed', message: 'The database is closed.' });
      const rejected = checkSql(req.sql);
      if (rejected) return this.#finish(job, { ok: false, code: 'rejected', message: rejected });
      if (this.#state === 'unavailable') {
        if (performance.now() < this.#unavailableUntil) return this.#finish(job, { ok: false, code: 'db_unavailable', message: this.#lastError });
        this.#spawn();
      } else if (this.#state === 'idle') this.#spawn();
      this.#pending.push(job);
      this.#pump();
    });
  }

  async close() {
    if (this.#closing) return;
    this.#closing = true;
    const failPending = () => {
      for (const j of this.#pending.splice(0)) this.#finish(j, { ok: false, code: 'closed', message: 'The database closed before this query ran.' });
    };
    failPending();
    // Let a running query finish (or time out, which stops its worker), and a starting worker finish opening.
    const until = Date.now() + 10_000;
    while ((this.#busy || this.#state === 'starting') && Date.now() < until) await sleep(10);
    const w = this.#worker;
    this.#state = 'closed';
    this.#generation++;
    this.#worker = undefined;
    failPending();
    if (w) {
      // Close PGlite cleanly so the data directory is left consistent; stop the thread regardless after 5 s.
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(fallback);
          resolve();
        };
        const fallback = setTimeout(() => void w.terminate().then(finish, finish), 5000);
        w.on('exit', finish);
        w.on('message', (m: WorkerMessage) => m.type === 'closed' && void w.terminate().then(finish, finish));
        w.postMessage({ type: 'close' });
      });
    }
    await this.#stopping;
  }

  #spawn() {
    this.#state = 'starting';
    const gen = ++this.#generation;
    // Never open the data directory while the previous worker might still have it open.
    void this.#stopping.then(() => {
      if (gen !== this.#generation || this.#state !== 'starting') return;
      if (this.#closing) return void (this.#state = 'idle');
      const w = (this.opts.createWorker ?? defaultWorker)(this.opts.dataDir);
      this.#worker = w;
      w.on('message', (m: WorkerMessage) => this.#onMessage(w, m));
      w.on('error', (e: Error) => this.#onCrash(w, e));
      w.on('exit', (code: number) => this.#onCrash(w, new Error(`The database worker stopped (exit code ${code}).`)));
    });
  }

  /** Stops a worker the queue no longer uses; later events from it are ignored. */
  #retire(w: WorkerLike) {
    if (this.#worker === w) this.#worker = undefined;
    const stopped = w.terminate().then(
      () => {},
      () => {}
    );
    this.#stopping = Promise.race([stopped, sleep(5000)]);
  }

  #onMessage(w: WorkerLike, m: WorkerMessage) {
    if (w !== this.#worker) return;
    switch (m.type) {
      case 'ready':
        this.#state = 'ready';
        this.meta = m.meta;
        this.openMs = m.openMs;
        this.#settleFirstOpen();
        return this.#pump();
      case 'fatal':
        this.#retire(w);
        this.#settleFirstOpen(new Error(`Couldn't open the database at ${this.opts.dataDir}: ${m.message}`));
        return this.#markUnavailable(`The database couldn't be opened: ${m.message}`);
      case 'result':
      case 'error': {
        const job = this.#busy;
        if (!job || job.id !== m.id) return;
        this.#busy = undefined;
        if (m.type === 'result') this.#finish(job, { ok: true, rows: m.rows, fields: m.fields, dbMs: m.dbMs });
        else this.#finish(job, { ok: false, code: 'query_error', message: m.message, sqlState: m.code, dbMs: m.dbMs });
        return this.#pump();
      }
    }
  }

  #onTimeout(job: Job) {
    if (this.#busy !== job) return;
    const ms = job.req.timeoutMs ?? this.opts.timeoutMs ?? 8000;
    this.#busy = undefined;
    // The worker is stuck inside the query, so stop it; a new one opens unless the queue is closing.
    if (this.#worker) this.#retire(this.#worker);
    this.#finish(job, { ok: false, code: 'timeout', message: `The query took longer than ${ms / 1000} s and was stopped.` });
    if (this.#closing) return;
    this.restarts++;
    this.#spawn();
  }

  #onCrash(w: WorkerLike, e: Error) {
    if (w !== this.#worker) return; // an old worker, or the 'exit' that follows an 'error' we already handled
    const wasStarting = this.#state === 'starting';
    this.#retire(w);
    if (wasStarting) this.#settleFirstOpen(new Error(`Couldn't open the database at ${this.opts.dataDir}: ${e.message}`));
    const job = this.#busy;
    if (job) {
      this.#busy = undefined;
      this.#finish(job, { ok: false, code: 'db_unavailable', message: e.message });
    }
    if (this.#closing) return;
    const now = Date.now();
    this.#crashes = [...this.#crashes.filter((t) => now - t < 60_000), now];
    if (this.#crashes.length > MAX_CRASHES_PER_MINUTE) return this.#markUnavailable('The database keeps stopping, so queries are paused for a moment.');
    this.restarts++;
    this.#spawn();
  }

  #markUnavailable(message: string) {
    this.#state = 'unavailable';
    this.#lastError = message;
    this.#unavailableUntil = performance.now() + (this.opts.retryAfterMs ?? 10_000);
    for (const j of this.#pending.splice(0)) this.#finish(j, { ok: false, code: 'db_unavailable', message });
  }

  #settleFirstOpen(error?: Error) {
    const f = this.#firstOpen;
    if (!f || f.settled) return;
    f.settled = true;
    if (error) f.reject(error);
    else f.resolve();
  }

  #pump() {
    if (this.#busy || this.#state !== 'ready' || !this.#worker) return;
    const job = this.#takeNext();
    if (!job) return;
    this.#busy = job;
    job.startedAt = performance.now();
    job.timer = setTimeout(() => this.#onTimeout(job), job.req.timeoutMs ?? this.opts.timeoutMs ?? 8000);
    this.#worker.postMessage({ type: 'query', id: job.id, sql: job.req.sql, params: job.req.params ?? [] });
  }

  /** Lowest priority number first, earliest first among equals; waiting moves a job up one level per ageStepMs. */
  #takeNext(): Job | undefined {
    const now = performance.now();
    const step = this.opts.ageStepMs ?? 2000;
    let best = -1;
    let bestScore = Infinity;
    this.#pending.forEach((j, i) => {
      const score = (j.req.priority ?? 1) - Math.floor((now - j.queuedAt) / step);
      if (score < bestScore) {
        best = i;
        bestScore = score;
      }
    });
    return best < 0 ? undefined : this.#pending.splice(best, 1)[0];
  }

  #finish(job: Job, outcome: { ok: true; rows: any[]; fields: string[]; dbMs: number } | { ok: false; code: QueryFailureCode; message: string; sqlState?: string; dbMs?: number }) {
    if (job.done) return;
    job.done = true;
    clearTimeout(job.timer);
    const now = performance.now();
    const waitMs = Math.round((job.startedAt ?? now) - job.queuedAt);
    const runMs = job.startedAt ? Math.round(now - job.startedAt) : 0;
    this.log.add({
      at: new Date().toISOString(),
      tool: job.req.tool,
      label: job.req.label,
      scope: job.req.scope,
      sql: job.req.sql,
      params: job.req.params ?? [],
      ok: outcome.ok,
      code: outcome.ok ? undefined : outcome.code,
      message: outcome.ok ? undefined : outcome.message,
      rows: outcome.ok ? outcome.rows.length : 0,
      waitMs,
      runMs,
      dbMs: outcome.dbMs
    });
    job.resolve({ ...outcome, waitMs, runMs } as QueryOutcome);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

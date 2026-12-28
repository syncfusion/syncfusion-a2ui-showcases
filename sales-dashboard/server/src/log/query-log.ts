// Every query the tools run: what ran, for whom, how long it waited and ran, and how it ended.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type QueryLogEntry = {
  at: string;
  tool?: string;
  label?: string;
  scope?: string;
  sql: string;
  params: unknown[];
  ok: boolean;
  code?: string;
  message?: string;
  rows: number;
  waitMs: number;
  runMs: number;
  dbMs?: number;
};

export class QueryLog {
  readonly entries: QueryLogEntry[] = [];
  readonly #max: number;
  readonly #file?: string;
  constructor(max = 1000, file?: string) {
    this.#max = max;
    this.#file = file;
    if (file) mkdirSync(dirname(file), { recursive: true });
  }
  add(entry: QueryLogEntry) {
    this.entries.push(entry);
    if (this.entries.length > this.#max) this.entries.splice(0, this.entries.length - this.#max);
    if (this.#file) appendFileSync(this.#file, JSON.stringify(entry) + '\n');
  }
  recent(n = 50) {
    return this.entries.slice(-n);
  }
}

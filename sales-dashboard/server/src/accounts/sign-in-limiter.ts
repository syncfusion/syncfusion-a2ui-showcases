// Slows down password guessing: after too many failed sign-ins for one email, or from one address, further attempts
// are refused for a while. Kept in memory, so it resets when the server restarts.
export type LimiterOptions = { maxFailures: number; windowMs: number };

export class SignInLimiter {
  private failures = new Map<string, number[]>();

  private readonly opts: LimiterOptions;

  constructor(opts: LimiterOptions = { maxFailures: 5, windowMs: 15 * 60_000 }) {
    this.opts = opts;
  }

  /** Seconds until the next attempt is allowed for any of these keys, or 0 when it is allowed now. */
  retryAfter(keys: string[], now = Date.now()): number {
    let wait = 0;
    for (const key of keys) {
      const recent = this.recent(key, now);
      if (recent.length >= this.opts.maxFailures) wait = Math.max(wait, Math.ceil((recent[0] + this.opts.windowMs - now) / 1000));
    }
    return wait;
  }

  fail(keys: string[], now = Date.now()) {
    for (const key of keys) this.failures.set(key, [...this.recent(key, now), now]);
  }

  succeed(keys: string[]) {
    for (const key of keys) this.failures.delete(key);
  }

  private recent(key: string, now: number): number[] {
    return (this.failures.get(key) ?? []).filter((t) => now - t < this.opts.windowMs);
  }
}

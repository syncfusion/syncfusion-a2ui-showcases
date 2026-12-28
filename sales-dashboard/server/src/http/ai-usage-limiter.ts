// Limits how often the AI is called, so a server open to visitors cannot run up the Azure OpenAI bill. Three checks,
// all kept in memory (they reset when the server restarts):
//   - one AI request at a time for each visitor (an account seen from one client address);
//   - a per-minute and a per-day allowance for each visitor;
//   - a daily allowance for the whole server.
// Settings come from AI_REQUESTS_PER_MINUTE, AI_REQUESTS_PER_DAY and AI_REQUESTS_PER_DAY_TOTAL in .env.

export type AiUsageLimits = { perMinute: number; perDay: number; perDayTotal: number };

export const DEFAULT_AI_USAGE_LIMITS: AiUsageLimits = { perMinute: 6, perDay: 120, perDayTotal: 1000 };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Limits from the environment, falling back to the defaults for any value that is missing or not a positive number. */
export function aiUsageLimitsFrom(env: Record<string, string | undefined>): AiUsageLimits {
  const read = (name: string, fallback: number) => {
    const value = Number(env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
  return {
    perMinute: read('AI_REQUESTS_PER_MINUTE', DEFAULT_AI_USAGE_LIMITS.perMinute),
    perDay: read('AI_REQUESTS_PER_DAY', DEFAULT_AI_USAGE_LIMITS.perDay),
    perDayTotal: read('AI_REQUESTS_PER_DAY_TOTAL', DEFAULT_AI_USAGE_LIMITS.perDayTotal)
  };
}

/** Why a request was refused, with the seconds to wait before trying again. */
export type AiUsageRefusal = { reason: 'busy' | 'minute' | 'day' | 'total'; retryAfter: number; message: string };

export class AiUsageLimiter {
  private readonly limits: AiUsageLimits;
  private readonly calls = new Map<string, number[]>();
  private readonly active = new Set<string>();
  private total: number[] = [];

  constructor(limits: AiUsageLimits = DEFAULT_AI_USAGE_LIMITS) {
    this.limits = limits;
  }

  /**
   * Starts an AI request for a visitor, or says why it can't start. On success, call the returned function when the
   * request ends, however it ends.
   */
  begin(visitor: string, now = Date.now()): { release: () => void } | AiUsageRefusal {
    if (this.active.has(visitor)) {
      return { reason: 'busy', retryAfter: 5, message: 'A dashboard is already being built for you. Wait for it to finish, then ask again.' };
    }
    const mine = (this.calls.get(visitor) ?? []).filter((t) => now - t < DAY);
    this.total = this.total.filter((t) => now - t < DAY);
    const lastMinute = mine.filter((t) => now - t < MINUTE);
    if (this.total.length >= this.limits.perDayTotal) {
      return { reason: 'total', retryAfter: Math.ceil((this.total[0] + DAY - now) / 1000), message: 'The AI has reached its daily limit for this server. Saved dashboards and filters still work.' };
    }
    if (mine.length >= this.limits.perDay) {
      return { reason: 'day', retryAfter: Math.ceil((mine[0] + DAY - now) / 1000), message: 'You have reached today\'s limit of AI requests. Saved dashboards and filters still work.' };
    }
    if (lastMinute.length >= this.limits.perMinute) {
      const wait = Math.ceil((lastMinute[0] + MINUTE - now) / 1000);
      return { reason: 'minute', retryAfter: wait, message: `Too many requests in a short time. Try again in ${wait} second${wait === 1 ? '' : 's'}.` };
    }
    this.calls.set(visitor, [...mine, now]);
    this.total.push(now);
    this.active.add(visitor);
    let released = false;
    return { release: () => { if (!released) { released = true; this.active.delete(visitor); } } };
  }
}

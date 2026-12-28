// The session cookie and the same-origin check that guard the API.
// The cookie is httpOnly (no script can read it), SameSite=Lax (not sent on cross-site POSTs) and Secure (browsers
// accept Secure cookies on http://localhost, and require HTTPS anywhere else).
import type { IncomingMessage } from 'node:http';

export const SESSION_COOKIE = 'sales_session';

export function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/**
 * Set-Cookie for a new session. "Keep me signed in" keeps the cookie until the session expires; otherwise it ends when
 * the browser closes. The server ends the session after 8 hours either way.
 */
export function sessionCookie(token: string, expiresAt: Date, remember: boolean): string {
  const lifetime = remember ? `; Max-Age=${Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000))}` : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax${lifetime}`;
}

export const clearedSessionCookie = () => `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

/**
 * Whether a state-changing request comes from this app's own pages. Browsers send Origin on cross-site requests; when it
 * is present it must name the host the request was sent to. (The development proxy forwards the browser's Host.)
 */
export function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

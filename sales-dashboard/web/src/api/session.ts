// Client for sign-in, sign-out and the current session. The session itself is an httpOnly cookie the browser sends
// with every request; this code never sees it.
import type { GridFeatures } from '@sales/a2ui/types';

export type RoleId = 'sales_leader' | 'regional_manager' | 'developer';

/** The signed-in account as the server describes it: role, scope label and grid features, no ids or region lists. */
export type SignedInAccount = { email: string; role: RoleId; label: string; initials: string; scope: string; grid: GridFeatures };

export type SessionState = { status: 'signed_in'; account: SignedInAccount } | { status: 'signed_out' } | { status: 'unreachable' };

const UNREACHABLE = 'Couldn\'t reach the sales server. Check your connection and try again. If you run the app yourself, start the server with "npm start".';

export async function getSession(): Promise<SessionState> {
  try {
    const res = await fetch('/api/auth/session', { cache: 'no-store' });
    if (res.status === 401) return { status: 'signed_out' };
    if (!res.ok) return { status: 'unreachable' };
    return { status: 'signed_in', account: (await res.json()).account };
  } catch {
    return { status: 'unreachable' };
  }
}

export async function signIn(email: string, password: string, remember: boolean): Promise<{ account: SignedInAccount } | { error: string }> {
  let res: Response;
  try {
    res = await fetch('/api/auth/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, remember }) });
  } catch {
    return { error: UNREACHABLE };
  }
  const body = await res.json().catch(() => null) as { account?: SignedInAccount; error?: string } | null;
  if (res.ok && body?.account) return { account: body.account };
  return { error: body?.error ?? (res.status >= 500 ? UNREACHABLE : `The server answered ${res.status}.`) };
}

/** How this server signs people in: one click per role, or email and password. */
export type SignInMode = 'role' | 'password';

export async function getSignInMode(): Promise<SignInMode> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const body = await res.json() as { sign_in?: string };
    return body.sign_in === 'password' ? 'password' : 'role';
  } catch {
    return 'role';
  }
}

/** One-click sign-in as a sample account, when the server allows it. */
export async function roleSignIn(role: RoleId, remember: boolean): Promise<{ account: SignedInAccount } | { error: string }> {
  let res: Response;
  try {
    res = await fetch('/api/auth/role-sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role, remember }) });
  } catch {
    return { error: UNREACHABLE };
  }
  const body = await res.json().catch(() => null) as { account?: SignedInAccount; error?: string } | null;
  if (res.ok && body?.account) return { account: body.account };
  return { error: body?.error ?? (res.status >= 500 ? UNREACHABLE : `The server answered ${res.status}.`) };
}

export async function signOut(): Promise<void> {
  await fetch('/api/auth/sign-out', { method: 'POST' }).catch(() => undefined);
}

// Sign-in page: pick one of the three sample accounts and sign in. By default one click is enough; a server set to
// DEMO_SIGN_IN=password also asks for the account's password. Accounts are named by role; passwords never show here.
import { useEffect, useState, type FormEvent } from 'react';
import { roleSignIn, getSignInMode, signIn, type RoleId, type SignedInAccount, type SignInMode } from '../api/session';
import { SiteFooter } from '../shell/SiteFooter';
import { SiteHeader } from '../shell/SiteHeader';

const ACCOUNTS: { role: RoleId; label: string; initials: string; email: string; detail: string }[] = [
  { role: 'sales_leader', label: 'Sales leader', initials: 'SL', email: 'sales.leader@northwind.example', detail: 'Builds and shares dashboards for the whole business.' },
  { role: 'regional_manager', label: 'Regional manager', initials: 'RM', email: 'regional.manager@northwind.example', detail: 'Same questions, answered from Europe region data only. The server applies the limit.' },
  { role: 'developer', label: 'Developer', initials: 'DV', email: 'developer@northwind.example', detail: 'Sees how each dashboard was built, with render diagnostics.' }
];

type Props = { notice?: string | null; onSignedIn: (account: SignedInAccount) => void };

export function SignInPage({ notice, onSignedIn }: Props) {
  const [email, setEmail] = useState(ACCOUNTS[0].email);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<SignInMode>('role');
  useEffect(() => { void getSignInMode().then(setMode); }, []);
  const needsPassword = mode === 'password';
  const selected = ACCOUNTS.find((a) => a.email === email.trim().toLowerCase());

  const choose = (a: (typeof ACCOUNTS)[number]) => {
    setEmail(a.email);
    setError(null);
    if (needsPassword) document.getElementById('sign-in-password')?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || (needsPassword && (!email.trim() || !password)) || (!needsPassword && !selected)) return;
    setBusy(true);
    setError(null);
    const result = needsPassword ? await signIn(email.trim(), password, remember) : await roleSignIn(selected!.role, remember);
    setBusy(false);
    if ('account' in result) onSignedIn(result.account);
    else {
      setError(result.error);
      setPassword('');
    }
  };

  return (
    <div className="frame signin-page">
    <SiteHeader />
    <div className="signin">
      <section className="signin-hero" aria-label="About this app">
        <h1>Ask a question.<br />Get a dashboard.</h1>
        <p>Describe what you want to see. The AI designs the layout with Syncfusion components; the server checks it, runs the queries and streams the dashboard.</p>
        <div className="hero-preview" aria-hidden="true">
          <div className="hero-q">Net sales by region for last quarter</div>
          <div className="hero-board">
            <div className="hero-kpis"><span /><span /><span /></div>
            <div className="hero-charts">
              <div className="hero-bars">{[52, 70, 44, 86, 62, 74].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</div>
              <div className="hero-ring" />
            </div>
          </div>
        </div>
        <ul className="hero-points">
          <li><b>Your data never goes to the AI.</b> It writes the layout; the server fills in the numbers.</li>
          <li><b>Each account sees only its own data.</b> The scope is applied on the server, to every query.</li>
        </ul>
      </section>

      <main className="signin-panel">
        <form className="signin-form" onSubmit={submit} aria-labelledby="sign-in-title">
          <h2 id="sign-in-title">Sign in</h2>
          <p className="muted">{needsPassword ? 'Choose an account, then enter its password.' : 'Choose an account and sign in. No password needed.'}</p>
          {notice ? <div className="signin-notice" role="status">{notice}</div> : null}

          <div className="account-cards" role="radiogroup" aria-label="Account">
            {ACCOUNTS.map((a) => (
              <button
                key={a.role}
                type="button"
                role="radio"
                aria-checked={selected?.role === a.role}
                className="account-card"
                onClick={() => choose(a)}
              >
                <span className={`avatar avatar-${a.role}`} aria-hidden="true">{a.initials}</span>
                <span className="account-text">
                  <span className="account-name">{a.label}</span>
                  <span className="account-detail">{a.detail}</span>
                </span>
              </button>
            ))}
          </div>

          {needsPassword ? (<>
          <label className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required maxLength={200} />
          </label>
          <label className="field">
            <span>Password</span>
            <input id="sign-in-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required maxLength={200} />
          </label>
          </>) : null}
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Keep me signed in on this device</span>
          </label>
          {error ? <div className="banner-error" role="alert">{error}</div> : null}
          <button type="submit" className="btn pri wide" disabled={busy || (needsPassword ? !email.trim() || !password : !selected)}>
            {busy ? 'Signing in…' : `Sign in${selected ? ` as ${selected.label.toLowerCase()}` : ''}`}
          </button>
          <p className="fine">{needsPassword ? <>Account passwords are set by whoever runs the server, in its <code>.env</code> file. </> : 'Each account sees only its own data. '}Sessions end after 8 hours.</p>
        </form>
      </main>
    </div>
    <SiteFooter className="sf-foot-app" />
    </div>
  );
}

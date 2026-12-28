// The app shell: checks the session, then shows the sign-in page or the dashboard workspace for the signed-in account.
import { Suspense, useEffect, useState } from 'react';
import { lazyPart } from './a2ui/components/lazy-part';
import { getSession, signOut, type SignedInAccount } from './api/session';
import { SignInPage } from './auth/SignInPage';
import { AppLoading } from './shell/AppLoading';
// The workspace (A2UI runtime, Syncfusion charts and grid) loads only after sign-in, so the sign-in page stays small.
const DashboardWorkspace = lazyPart(() => import('./workspace/DashboardWorkspace').then((m) => ({ default: m.DashboardWorkspace })));

type View = { kind: 'loading' } | { kind: 'unreachable' } | { kind: 'signed_out'; notice?: string } | { kind: 'signed_in'; account: SignedInAccount };

export default function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    void getSession().then((s) => {
      if (!live) return;
      setView(s.status === 'signed_in' ? { kind: 'signed_in', account: s.account } : s.status === 'signed_out' ? { kind: 'signed_out' } : { kind: 'unreachable' });
    });
    return () => { live = false; };
  }, []);

  if (view.kind === 'loading') return <AppLoading title="Checking your session" detail="Connecting to the sales server…" />;
  if (view.kind === 'unreachable') {
    return (
      <div className="app-loading" role="alert">
        Can't reach the sales server. Start it with <code>npm start</code> in the project folder, then reload this page.
      </div>
    );
  }
  if (view.kind === 'signed_out') return <SignInPage notice={view.notice} onSignedIn={(account) => setView({ kind: 'signed_in', account })} />;
  return (
    <Suspense fallback={<AppLoading />}>
    <DashboardWorkspace
      // A different account gets a fresh workspace: nothing from the previous account's dashboard carries over.
      key={view.account.email}
      account={view.account}
      onSignOut={async () => { await signOut(); setView({ kind: 'signed_out' }); }}
      onSessionEnded={() => setView({ kind: 'signed_out', notice: 'Your session ended. Sign in again to continue.' })}
    />
    </Suspense>
  );
}

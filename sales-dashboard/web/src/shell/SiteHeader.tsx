// The Syncfusion header across the top of every page: the Syncfusion logo, the app's name and, once signed in, what
// the app runs on and the signed-in account.
import { A2UI_VERSION } from '@sales/a2ui/constants';
import { AccountChip } from './AccountChip';
import { Icon } from './Icon';
import { SyncfusionLogo } from './SyncfusionLogo';

type Account = { initials: string; label: string; role: string; scope: string };
type Props = { account?: Account; onSignOut?: () => void };

export function SiteHeader({ account, onSignOut }: Props) {
  return (
    <header className="sf-top">
      <SyncfusionLogo />
      <div className="sf-app">
        {/* Sales dashboard mark: three rising bars under a trend line. */}
        <span className="sf-app-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20">
            <rect x="4" y="13" width="3.6" height="7" rx="1" fill="#fff" opacity=".7" />
            <rect x="10.2" y="10" width="3.6" height="10" rx="1" fill="#fff" opacity=".85" />
            <rect x="16.4" y="6.5" width="3.6" height="13.5" rx="1" fill="#fff" />
            <path d="M3.5 10.5 9 6.5l4 2.5 7-5" fill="none" stroke="#ffb15c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="20" cy="4" r="1.6" fill="#ffb15c" />
          </svg>
        </span>
        <div className="sf-app-text">
          <div className="sf-app-title">Sales dashboard</div>
          <div className="sf-app-sub">Northwind Retail · dashboards built on request with Syncfusion A2UI</div>
        </div>
      </div>
      <span className="sp" />
      {account ? (
        <ul className="sf-status" aria-label="How this app works">
          <li>
            <span className="ico" aria-hidden="true"><Icon name="layers" /></span>
            <span><b>A2UI {A2UI_VERSION}</b><small>Syncfusion catalog</small></span>
          </li>
          <li>
            <span className="ico" aria-hidden="true"><Icon name="lock" /></span>
            <span><b>Read-only data</b><small>Rows never go to the AI</small></span>
          </li>
        </ul>
      ) : null}
      {account && onSignOut ? <AccountChip initials={account.initials} label={account.label} role={account.role} scope={account.scope} onSignOut={onSignOut} /> : null}
    </header>
  );
}

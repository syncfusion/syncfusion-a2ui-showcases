// The Syncfusion footer at the end of every page: the logo, the copyright and Syncfusion's channels.
import { SyncfusionLogo } from './SyncfusionLogo';

const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** Syncfusion's channels. Paths are drawn on a 24 × 24 grid. */
const CHANNELS: { label: string; href: string; d: string; stroke?: boolean }[] = [
  { label: 'Syncfusion on Facebook', href: 'https://www.facebook.com/Syncfusion',
    d: 'M10 21v-8H7.5v-3H10V8.2C10 5.6 11.5 4 14 4c1 0 2 .1 2.3.2v2.7h-1.5c-1.2 0-1.3.6-1.3 1.4V10h2.8l-.4 3h-2.4v8z' },
  { label: 'Syncfusion on X', href: 'https://x.com/Syncfusion',
    d: 'M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z' },
  { label: 'Syncfusion on LinkedIn', href: 'https://www.linkedin.com/company/syncfusion',
    d: 'M5 3a2.1 2.1 0 1 1 0 4.2A2.1 2.1 0 0 1 5 3zM3 8.5h4V21H3zm6.5 0h3.8v1.7c.6-1.1 2-2 3.9-2 3.4 0 4.3 2.2 4.3 5.3V21h-4v-6.6c0-1.6-.3-2.8-1.9-2.8s-2.1 1.2-2.1 2.8V21h-4z' },
  { label: 'Email Syncfusion support', href: 'mailto:support@syncfusion.com', stroke: true,
    d: 'M3.5 5.5h17a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1z M3 6.5l9 6.5 9-6.5' }
];

export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer className={className ? `sf-foot ${className}` : 'sf-foot'}>
      <div className="sf-foot-left">
        <SyncfusionLogo />
        <a className="sf-copy" href="https://www.syncfusion.com/copyright" {...NEW_TAB}>
          Copyright © 2001 - {new Date().getFullYear()} Syncfusion Inc. All Rights Reserved
        </a>
      </div>
      <nav className="sf-social" aria-label="Syncfusion channels">
        {CHANNELS.map((c) => (
          <a key={c.label} href={c.href} title={c.label} aria-label={c.label} {...(c.href.startsWith('mailto:') ? {} : NEW_TAB)}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"
              {...(c.stroke ? { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinejoin: 'round' as const } : { fill: 'currentColor', fillRule: 'evenodd' as const })}>
              <path d={c.d} />
            </svg>
          </a>
        ))}
      </nav>
    </footer>
  );
}

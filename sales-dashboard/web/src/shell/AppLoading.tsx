// The loading screen shown while the session is checked and while the workspace code downloads: a skeleton of the
// app frame (header, sidebar, cards) with a branded loader card, so the page never looks empty.
type Props = {
  /** The main line, such as "Loading your workspace". */
  title?: string;
  /** What is happening, shown under the title. */
  detail?: string;
};

export function AppLoading({ title = 'Loading your workspace', detail = 'Preparing the Syncfusion components and your sales data…' }: Props) {
  return (
    <div className="app-boot" role="status" aria-live="polite" aria-busy="true">
      <div className="boot-head" aria-hidden="true"><span className="boot-logo" /><span className="boot-line w-20" /></div>
      <div className="boot-body" aria-hidden="true">
        <div className="boot-side">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="boot-nav" />)}</div>
        <div className="boot-main">
          <span className="boot-line boot-title" />
          <span className="boot-line w-40" />
          <div className="boot-cards">{[0, 1, 2, 3].map((i) => <span key={i} className="boot-card" />)}</div>
          <div className="boot-wide" />
        </div>
      </div>
      <div className="boot-card-center">
        <div className="boot-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24"><rect className="b1" x="4" y="13" width="3.6" height="7" rx="1" /><rect className="b2" x="10.2" y="9" width="3.6" height="11" rx="1" /><rect className="b3" x="16.4" y="5" width="3.6" height="15" rx="1" /></svg>
          <span className="boot-ring" />
        </div>
        <b>{title}</b>
        <small>{detail}</small>
        <span className="boot-progress" aria-hidden="true"><i /></span>
      </div>
    </div>
  );
}

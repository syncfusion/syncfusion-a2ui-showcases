// Loads a dashboard part's code on first use. If the download fails (a dropped connection, or a new version of the app
// deployed while the page was open), the part shows how to recover instead of an error message.
import { lazy, type ComponentType } from 'react';

function PartUnavailable() {
  return (
    <div role="alert" className="a2-part-unavailable">
      <span>This part couldn't load. The connection may have dropped, or the app was updated.</span>
      <button type="button" onClick={() => window.location.reload()}>Reload the page</button>
    </div>
  );
}

// The same constraint as React.lazy.
export function lazyPart<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async (): Promise<{ default: T }> => {
    try {
      return await load();
    } catch (error) {
      console.error('A dashboard part failed to load:', error);
      return { default: PartUnavailable as unknown as T };
    }
  });
}

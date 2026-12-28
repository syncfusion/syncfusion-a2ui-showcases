import { createRoot } from 'react-dom/client';
import './styles/app.css';
import './styles/suggestions.css';
import './styles/build-details.css';
import './styles/thumbnail.css';
import './styles/classic.css';
import App from './App';

// A new version deployed while the page was open: its old code files are gone, so load the page again, once.
window.addEventListener('vite:preloadError', (event) => {
  if (sessionStorage.getItem('app-reloaded-for-update')) return;
  sessionStorage.setItem('app-reloaded-for-update', '1');
  event.preventDefault();
  window.location.reload();
});
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('app-reloaded-for-update'), 10_000));

// Syncfusion's license and theme are set up by the workspace (src/a2ui/syncfusion-setup.ts), which loads after sign-in.
createRoot(document.getElementById('root')!).render(<App />);

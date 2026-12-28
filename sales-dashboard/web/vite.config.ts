import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

type ModuleInfo = { isEntry: boolean; importers: readonly string[]; dynamicImporters: readonly string[] } | null;
type ChunkMeta = { getModuleInfo: (id: string) => ModuleInfo };

/**
 * The components and screens whose Syncfusion code loads on first use (the grid, heatmap and pivot table, and the
 * Classic page), and the Syncfusion packages only they use. The published A2UI package also imports these packages,
 * from adapters the app doesn't register; those imports are removed from the build as unused, so they don't make the
 * packages load up front.
 */
const ON_FIRST_USE = /[\\/]src[\\/](a2ui[\\/]components[\\/](HeatMapView|PivotTableView|GridView)|workspace[\\/]ClassicView)\.tsx$|[\\/]node_modules[\\/]@syncfusion[\\/](ej2-(react-)?(heatmap|pivotview|grids)[\\/]|ej2-react-a2ui[\\/]src[\\/]components[\\/]SyncfusionGrid\.js$)/;

/**
 * Whether a module loads up front: the app, or a screen loaded after sign-in, imports it directly or through other
 * modules. A module only the components that load on first use import does not. Walks back through the importers.
 */
const upFront = new Map<string, boolean>();
function loadsUpFront(id: string, meta: ChunkMeta): boolean {
  const known = upFront.get(id);
  if (known !== undefined) return known;
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const next = queue.pop()!;
    if (seen.has(next) || ON_FIRST_USE.test(next)) continue;
    seen.add(next);
    const info = meta.getModuleInfo(next);
    if (!info) continue;
    if (info.isEntry || info.dynamicImporters.length > 0 || upFront.get(next) === true) {
      upFront.set(id, true);
      return true;
    }
    queue.push(...info.importers);
  }
  // Nothing reached from here loads up front, so none of it does.
  for (const m of seen) upFront.set(m, false);
  return false;
}

/**
 * Content Security Policy for the built app, as a meta tag (the dev server needs inline scripts, so it is added to
 * builds only). Scripts, styles, fonts and requests stay on this origin. Syncfusion sets inline styles and compiles
 * its templates at run time, so styles allow 'unsafe-inline' and scripts allow 'unsafe-eval'. Requests may also go to
 * Azure Application Insights, where Syncfusion's base library (ej2-base) sends its component usage telemetry.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.in.applicationinsights.azure.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

const contentSecurityPolicy = {
  name: 'content-security-policy',
  apply: 'build' as const,
  transformIndexHtml: (html: string) =>
    html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />\n    <meta name="referrer" content="no-referrer" />`)
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicy],
  // Settings live in the project's .env (one level up). Only SYNCFUSION_* values reach the browser;
  // the Azure OpenAI settings stay on the server.
  envDir: '..',
  envPrefix: 'SYNCFUSION_',
  resolve: {
    // @sales/a2ui is linked from ../shared; its imports must use this app's single copy of each package.
    dedupe: ['zod', '@a2ui/web_core', '@a2ui/react', 'react', 'react-dom']
  },
  build: {
    // Large, rarely changing libraries get chunks of their own, so a change to the app doesn't re-download them.
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks: (id, meta) => {
          // Syncfusion code that only the heatmap or pivot table uses stays out of the shared chunk, so it loads with
          // those components on first use.
          if (/[\\/]node_modules[\\/]@syncfusion[\\/]/.test(id)) return loadsUpFront(id, meta as unknown as ChunkMeta) ? 'syncfusion' : undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
          return undefined;
        }
      }
    }
  },
  server: {
    // API requests go to the server (`npm start` in the project folder).
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } }
  }
});

// Serves the built web app (web/dist) from the API server, so one service on one port runs the whole app.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
};

export type WebAppHandler = (req: IncomingMessage, res: ServerResponse, pathname: string) => boolean;

/**
 * A handler for the built web app in `distDir`, or null when the app has not been built. Files under /assets have
 * hashed names and are cached for a year; other files are revalidated on every load. A path that is not a file gets
 * index.html, so the app can be opened at any address.
 */
export function createWebAppHandler(distDir: string): WebAppHandler | null {
  const root = normalize(distDir);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) return null;

  const fileAt = (pathname: string): string | null => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return null;
    }
    const file = normalize(join(root, decoded));
    if (file !== root && !file.startsWith(root + sep)) return null;
    try {
      return statSync(file).isFile() ? file : null;
    } catch {
      return null;
    }
  };

  return (req, res, pathname) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const file = fileAt(pathname) ?? (extname(pathname) ? null : indexFile);
    if (!file) return false;
    const hashed = pathname.startsWith('/assets/');
    // The page carries its own Content Security Policy in a meta tag; the API's policy would block it.
    res.removeHeader('content-security-policy');
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': statSync(file).size,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache'
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
    return true;
  };
}

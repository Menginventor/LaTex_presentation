import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const CONTENT_DIR = path.resolve(__dirname, '../content');
const DECK_FILE = path.join(CONTENT_DIR, 'presentation.tex');
const ASSETS_DIR = path.join(CONTENT_DIR, 'assets');

function copyDirRecursive(src: string, dest: string) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.tex': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.json': 'application/json',
  };
  return map[ext] || 'application/octet-stream';
}

/**
 * Serves ../content at /content in dev mode, provides local disk save/upload APIs,
 * and copies ../content into dist/content on build so the static site works on GitHub Pages.
 */
function contentBridgePlugin(): Plugin {
  return {
    name: 'latex-presentation-content-bridge',
    configureServer(server) {
      server.middlewares.use('/api/status', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ mode: 'local-server', canSaveToDisk: true }));
      });

      server.middlewares.use('/api/save-deck', (req, res, next) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { tex?: string };
            if (typeof parsed.tex !== 'string') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing tex string' }));
              return;
            }
            fs.mkdirSync(CONTENT_DIR, { recursive: true });
            fs.writeFileSync(DECK_FILE, parsed.tex, 'utf-8');
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
        });
      });

      server.middlewares.use('/api/upload-asset', (req, res, next) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { filename?: string; dataUrl?: string };
            if (!parsed.filename || !parsed.dataUrl) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing filename or dataUrl' }));
              return;
            }
            const safeName = parsed.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
            const match = parsed.dataUrl.match(/^data:[^;]+;base64,(.+)$/);
            if (!match) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid dataUrl' }));
              return;
            }
            fs.mkdirSync(ASSETS_DIR, { recursive: true });
            const buffer = Buffer.from(match[1], 'base64');
            fs.writeFileSync(path.join(ASSETS_DIR, safeName), buffer);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, path: `assets/${safeName}` }));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
        });
      });

      server.middlewares.use('/content', (req, res, next) => {
        const relUrl = decodeURIComponent((req.url || '/').split('?')[0]);
        const normalized = path.normalize(relUrl).replace(/^(\.\.[/\\])+/, '');
        const target = path.join(CONTENT_DIR, normalized);
        if (!target.startsWith(CONTENT_DIR) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          return next();
        }
        res.setHeader('Content-Type', getMimeType(target));
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(target).pipe(res);
      });
    },
    closeBundle() {
      const distContent = path.resolve(__dirname, 'dist/content');
      copyDirRecursive(CONTENT_DIR, distContent);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), contentBridgePlugin()],
  server: {
    port: 5173,
    strictPort: false,
  },
});

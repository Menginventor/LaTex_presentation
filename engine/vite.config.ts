import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CONTENT_DIR = path.resolve(__dirname, '../content');

interface DeckMeta {
  id: string;
  title: string;
  theme: 'light' | 'dark';
  slideCount: number;
  updatedAt: string;
}

function sanitizeDeckId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getLastModifiedIso(filePath: string): string {
  const statMtime = fs.statSync(filePath).mtime.toISOString();
  try {
    const repoRoot = path.resolve(CONTENT_DIR, '..');
    const relPath = path.relative(repoRoot, filePath);
    // If file has uncommitted local changes, use filesystem mtime (reflects latest local save)
    const status = execFileSync('git', ['status', '--porcelain', '--', relPath], {
      cwd: repoRoot,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (status.length > 0) {
      return statMtime;
    }
    // Otherwise use the last git commit timestamp for this file (accurate on CI/GitHub Pages too)
    const gitDate = execFileSync('git', ['log', '-1', '--format=%cI', '--', relPath], {
      cwd: repoRoot,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (gitDate) {
      return gitDate;
    }
  } catch {
    // Fallback to filesystem mtime if git is unavailable
  }
  return statMtime;
}

function parseDeckMetaFromTex(id: string, tex: string, updatedAt: string): DeckMeta {
  // Strip unescaped % comments line-by-line (matching parseTex.ts)
  const clean = tex
    .split(/\r?\n/)
    .map((line) => line.replace(/(?<!\\)%.*$/, ''))
    .join('\n');

  const titleMatch = clean.match(/\\title\{([^}]*)\}/);
  const themeMatch = clean.match(/\\theme\{(light|dark)\}/);

  let slideCount = 0;
  const tokenRe = /\\(begin\{slide\}(?:\s*\[([^\]]*)\])?|tableofcontents\b|section\*|section\b(?:\s*\{))/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(clean)) !== null) {
    const tok = m[1];
    if (tok === 'section*') continue;
    if (tok.startsWith('begin{slide}')) {
      const opts = m[2] || '';
      if (/\bdisabled\s*=\s*true\b/i.test(opts)) continue;
      slideCount++;
    } else if (tok === 'tableofcontents' || tok.startsWith('section')) {
      slideCount++;
    }
  }

  return {
    id,
    title: titleMatch?.[1]?.trim() || id,
    theme: themeMatch?.[1] === 'dark' ? 'dark' : 'light',
    slideCount,
    updatedAt,
  };
}

function discoverDecks(): DeckMeta[] {
  if (!fs.existsSync(CONTENT_DIR)) return [];
  const decks: DeckMeta[] = [];
  for (const entry of fs.readdirSync(CONTENT_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const deckFile = path.join(CONTENT_DIR, entry.name, 'presentation.tex');
    if (!fs.existsSync(deckFile)) continue;
    try {
      const tex = fs.readFileSync(deckFile, 'utf-8');
      const updatedAt = getLastModifiedIso(deckFile);
      decks.push(parseDeckMetaFromTex(entry.name, tex, updatedAt));
    } catch {
      // Skip unreadable deck folders
    }
  }
  decks.sort((a, b) => a.title.localeCompare(b.title));
  return decks;
}

function resolveDeckDir(deckId: string): string | null {
  const safe = sanitizeDeckId(deckId);
  if (!safe) return null;
  const dir = path.join(CONTENT_DIR, safe);
  if (!dir.startsWith(CONTENT_DIR + path.sep)) return null;
  return dir;
}

function buildStarterTex(title: string, theme: 'light' | 'dark'): string {
  const bg = theme === 'dark' ? '#0f172a' : '#ffffff';
  const textColor = theme === 'dark' ? '#f8fafc' : '#0f172a';
  const accentColor = theme === 'dark' ? '#38bdf8' : '#1d4ed8';
  return `% LaTeX Presentation Deck (TeXPres Format v1.0)
\\texpres{1.0}
\\title{${title}}
\\theme{${theme}}

\\begin{slide}[id=s1, title={${title}}, bg=${bg}]
  \\text[id=s1-title, x=8, y=28, w=84, h=18, size=42, color=${textColor}, align=center, bold=true]{${title}}
  \\eq[id=s1-eq, x=20, y=54, w=60, h=18, size=32, color=${accentColor}]{E = mc^2}

  \\begin{animations}
    \\anim[id=a1, target=s1-eq, effect=fade-in-up, trigger=on-click, duration=500]
  \\end{animations}
\\end{slide}
`;
}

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
 * Serves ../content at /content in dev mode, provides local disk multi-deck APIs,
 * and copies ../content + generated decks.json into dist/content on build for GitHub Pages.
 */
function contentBridgePlugin(): Plugin {
  return {
    name: 'latex-presentation-content-bridge',
    configureServer(server) {
      server.middlewares.use('/api/status', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ mode: 'local-server', canSaveToDisk: true }));
      });

      server.middlewares.use('/api/decks', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ decks: discoverDecks() }));
      });

      server.middlewares.use('/api/create-deck', (req, res, next) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as {
              id?: string;
              title?: string;
              theme?: 'light' | 'dark';
            };
            const title = (parsed.title || '').trim() || 'Untitled Presentation';
            const theme = parsed.theme === 'dark' ? 'dark' : 'light';
            const baseSlug = sanitizeDeckId(parsed.id || title) || 'presentation';
            let slug = baseSlug;
            let suffix = 2;
            while (fs.existsSync(path.join(CONTENT_DIR, slug, 'presentation.tex'))) {
              slug = `${baseSlug}-${suffix++}`;
            }
            const deckDir = resolveDeckDir(slug);
            if (!deckDir) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid deck id' }));
              return;
            }
            fs.mkdirSync(path.join(deckDir, 'assets'), { recursive: true });
            const tex = buildStarterTex(title, theme);
            const deckFile = path.join(deckDir, 'presentation.tex');
            fs.writeFileSync(deckFile, tex, 'utf-8');
            const deck = parseDeckMetaFromTex(slug, tex, new Date().toISOString());
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, deck }));
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(err) }));
          }
        });
      });

      server.middlewares.use('/api/save-deck', (req, res, next) => {
        if (req.method !== 'POST') return next();
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { deckId?: string; tex?: string };
            if (typeof parsed.tex !== 'string') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing tex string' }));
              return;
            }
            const deckId = parsed.deckId || discoverDecks()[0]?.id || 'default';
            const deckDir = resolveDeckDir(deckId);
            if (!deckDir) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid deckId' }));
              return;
            }
            fs.mkdirSync(deckDir, { recursive: true });
            fs.writeFileSync(path.join(deckDir, 'presentation.tex'), parsed.tex, 'utf-8');
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, deckId, savedAt: new Date().toISOString() }));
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
            const parsed = JSON.parse(body) as {
              deckId?: string;
              filename?: string;
              dataUrl?: string;
            };
            if (!parsed.filename || !parsed.dataUrl) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing filename or dataUrl' }));
              return;
            }
            const deckId = parsed.deckId || discoverDecks()[0]?.id || 'default';
            const deckDir = resolveDeckDir(deckId);
            if (!deckDir) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid deckId' }));
              return;
            }
            const safeName = parsed.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
            const match = parsed.dataUrl.match(/^data:[^;]+;base64,(.+)$/);
            if (!match) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid dataUrl' }));
              return;
            }
            const assetsDir = path.join(deckDir, 'assets');
            fs.mkdirSync(assetsDir, { recursive: true });
            const buffer = Buffer.from(match[1], 'base64');
            fs.writeFileSync(path.join(assetsDir, safeName), buffer);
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
        if (relUrl === '/decks.json') {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ decks: discoverDecks() }, null, 2));
          return;
        }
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
      fs.mkdirSync(distContent, { recursive: true });
      fs.writeFileSync(
        path.join(distContent, 'decks.json'),
        JSON.stringify({ decks: discoverDecks() }, null, 2),
        'utf-8'
      );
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

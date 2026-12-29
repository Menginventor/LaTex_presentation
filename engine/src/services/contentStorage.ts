const LOCAL_STORAGE_KEY = 'latex_presentation_draft_tex';

export interface ServerStatus {
  mode: 'local-server' | 'static-web';
  canSaveToDisk: boolean;
}

export async function detectServerStatus(): Promise<ServerStatus> {
  try {
    const res = await fetch('./api/status', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && data.canSaveToDisk) {
        return { mode: 'local-server', canSaveToDisk: true };
      }
    }
  } catch {
    // Running as static site (e.g. GitHub Pages)
  }
  return { mode: 'static-web', canSaveToDisk: false };
}

export async function loadInitialDeckTex(status: ServerStatus): Promise<{
  tex: string;
  source: 'disk' | 'local-storage' | 'fallback';
}> {
  // In static mode, check if user has local edits saved in browser
  if (!status.canSaveToDisk) {
    const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (cached && cached.trim().length > 0) {
      return { tex: cached, source: 'local-storage' };
    }
  }

  try {
    const res = await fetch('./content/presentation.tex', { cache: 'no-store' });
    if (res.ok) {
      const tex = await res.text();
      return { tex, source: 'disk' };
    }
  } catch {
    // Fall through to default starter deck
  }

  return {
    tex: `% LaTeX Presentation Deck
\\title{New LaTeX Presentation}
\\theme{dark}

\\begin{slide}[id=s1, title={Welcome}, bg=#0f172a]
  \\text[id=el1, x=10, y=30, w=80, h=18, size=44, bold=true, align=center, color=#f8fafc]{
    Welcome to \\LaTeX Presentation Studio
  }
  \\eq[id=el2, x=20, y=55, w=60, h=18, size=32, color=#38bdf8]{
    E = mc^2
  }
  \\begin{animations}
    \\anim[id=a1, target=el2, effect=fade-in, trigger=on-click, duration=500]
  \\end{animations}
\\end{slide}
`,
    source: 'fallback',
  };
}

export async function saveDeckTex(
  tex: string,
  status: ServerStatus
): Promise<{ ok: boolean; target: 'disk' | 'local-storage'; error?: string }> {
  if (status.canSaveToDisk) {
    try {
      const res = await fetch('./api/save-deck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tex }),
      });
      if (res.ok) {
        return { ok: true, target: 'disk' };
      }
      const errData = await res.json().catch(() => ({}));
      return { ok: false, target: 'disk', error: errData.error || 'Failed to save to disk' };
    } catch (err) {
      return { ok: false, target: 'disk', error: String(err) };
    }
  }

  // Static web mode: persist in localStorage
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, tex);
    return { ok: true, target: 'local-storage' };
  } catch (err) {
    return { ok: false, target: 'local-storage', error: String(err) };
  }
}

export function clearLocalDraft(): void {
  localStorage.removeItem(LOCAL_STORAGE_KEY);
}

export async function uploadImageAsset(
  file: File,
  status: ServerStatus
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  if (status.canSaveToDisk) {
    try {
      const res = await fetch('./api/upload-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, dataUrl }),
      });
      if (res.ok) {
        const data = (await res.json()) as { path: string };
        return data.path;
      }
    } catch {
      // Fallback to inline dataUrl
    }
  }

  return dataUrl;
}

export function resolveAssetUrl(src: string): string {
  const trimmed = src.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./')
  ) {
    return trimmed;
  }
  return `./content/${trimmed}`;
}

export function downloadTexFile(tex: string, filename = 'presentation.tex'): void {
  const blob = new Blob([tex], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

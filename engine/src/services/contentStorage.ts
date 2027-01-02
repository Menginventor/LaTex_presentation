const LOCAL_STORAGE_PREFIX = 'latex_presentation_draft_tex:';

export interface ServerStatus {
  mode: 'local-server' | 'static-web';
  canSaveToDisk: boolean;
}

export interface DeckMeta {
  id: string;
  title: string;
  theme: 'light' | 'dark';
  slideCount: number;
  updatedAt: string;
}

let currentActiveDeckId: string | null = null;

export function setActiveDeckId(deckId: string | null): void {
  currentActiveDeckId = deckId;
}

export function getActiveDeckId(): string | null {
  return currentActiveDeckId;
}

function getDraftKey(deckId: string): string {
  return `${LOCAL_STORAGE_PREFIX}${deckId}`;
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

export async function listDecks(status: ServerStatus): Promise<DeckMeta[]> {
  const url = status.canSaveToDisk ? './api/decks' : './content/decks.json';
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { decks?: DeckMeta[] };
      if (Array.isArray(data.decks)) {
        return data.decks;
      }
    }
  } catch {
    // Fallback below
  }
  return [];
}

export async function createNewDeck(
  title: string,
  theme: 'light' | 'dark',
  status: ServerStatus
): Promise<{ ok: boolean; deck?: DeckMeta; error?: string }> {
  if (!status.canSaveToDisk) {
    return { ok: false, error: 'Creating new presentation folders requires the local dev server.' };
  }
  try {
    const res = await fetch('./api/create-deck', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, theme }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      deck?: DeckMeta;
      error?: string;
    };
    if (res.ok && data.ok && data.deck) {
      return { ok: true, deck: data.deck };
    }
    return { ok: false, error: data.error || 'Failed to create presentation' };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export async function loadDeckTex(
  deckId: string,
  status: ServerStatus
): Promise<{
  tex: string;
  source: 'disk' | 'local-storage' | 'fallback';
}> {
  // In static mode, check if user has local edits saved in browser for this deck
  if (!status.canSaveToDisk) {
    const cached = localStorage.getItem(getDraftKey(deckId));
    if (cached && cached.trim().length > 0) {
      return { tex: cached, source: 'local-storage' };
    }
  }

  try {
    const res = await fetch(`./content/${encodeURIComponent(deckId)}/presentation.tex`, {
      cache: 'no-store',
    });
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
  deckId: string,
  tex: string,
  status: ServerStatus
): Promise<{ ok: boolean; target: 'disk' | 'local-storage'; error?: string }> {
  if (status.canSaveToDisk) {
    try {
      const res = await fetch('./api/save-deck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deckId, tex }),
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

  // Static web mode: persist per-deck in localStorage
  try {
    localStorage.setItem(getDraftKey(deckId), tex);
    return { ok: true, target: 'local-storage' };
  } catch (err) {
    return { ok: false, target: 'local-storage', error: String(err) };
  }
}

export function clearLocalDraft(deckId: string): void {
  localStorage.removeItem(getDraftKey(deckId));
}

export async function uploadImageAsset(
  file: File,
  status: ServerStatus,
  deckId?: string
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const targetDeckId = deckId ?? currentActiveDeckId;
  if (status.canSaveToDisk && targetDeckId) {
    try {
      const res = await fetch('./api/upload-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deckId: targetDeckId, filename: file.name, dataUrl }),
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

export function resolveAssetUrl(src: string, deckId?: string): string {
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
  const activeId = deckId ?? currentActiveDeckId;
  if (activeId) {
    return `./content/${encodeURIComponent(activeId)}/${trimmed}`;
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

import React, { useEffect, useRef, useState } from 'react';
import { Clock, FolderOpen, Layers, Play, Plus, Sparkles, X } from 'lucide-react';
import type { Slide } from '../parser/types';
import { parseTexDeck } from '../parser/parseTex';
import { loadDeckTex, type DeckMeta, type ServerStatus } from '../services/contentStorage';
import { SlideStageContent } from './SlideStageContent';

interface DeckGalleryProps {
  decks: DeckMeta[];
  loading: boolean;
  serverStatus: ServerStatus;
  onOpenDeck: (deckId: string, presentImmediately?: boolean) => void;
  onCreateDeck: (title: string, theme: 'light' | 'dark') => Promise<void>;
}

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function scopeSlideAssets(slide: Slide, deckId: string): Slide {
  const prefix = `./content/${encodeURIComponent(deckId)}/`;
  return {
    ...slide,
    elements: slide.elements.map((el) => {
      if (el.type !== 'image') return el;
      const trimmed = el.content.trim();
      if (
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('data:') ||
        trimmed.startsWith('/') ||
        trimmed.startsWith('./')
      ) {
        return el;
      }
      return { ...el, content: `${prefix}${trimmed}` };
    }),
  };
}

interface DeckFirstSlidePreviewProps {
  deckMeta: DeckMeta;
  serverStatus: ServerStatus;
}

const DeckFirstSlidePreview: React.FC<DeckFirstSlidePreviewProps> = React.memo(
  ({ deckMeta, serverStatus }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [firstSlide, setFirstSlide] = useState<Slide | null>(null);
    const [scale, setScale] = useState<number>(0.34);

    useEffect(() => {
      let cancelled = false;
      (async () => {
        try {
          const loaded = await loadDeckTex(deckMeta.id, serverStatus);
          if (cancelled) return;
          const parsed = parseTexDeck(loaded.tex);
          const candidate =
            parsed.deck.slides.find((s) => !s.disabled) || parsed.deck.slides[0] || null;
          if (candidate) {
            setFirstSlide(scopeSlideAssets(candidate, deckMeta.id));
          }
        } catch {
          // Keep fallback preview on error
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [deckMeta.id, deckMeta.updatedAt, serverStatus]);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const updateScale = () => {
        const w = el.clientWidth;
        if (w > 0) setScale(w / 960);
      };
      updateScale();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(updateScale);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    return (
      <div
        ref={containerRef}
        className="deck-card-banner deck-card-preview-stage"
        style={{ backgroundColor: firstSlide?.bg || (deckMeta.theme === 'dark' ? '#0f172a' : '#ffffff') }}
      >
        {firstSlide ? (
          <div className="deck-card-slide-layer" aria-hidden="true">
            <SlideStageContent slide={firstSlide} scale={scale} />
          </div>
        ) : (
          <div className="deck-card-preview-fallback">{deckMeta.title}</div>
        )}

        <div className="deck-card-badges deck-card-badges-overlay">
          <span className="deck-theme-chip">{deckMeta.theme}</span>
          <span className="deck-slides-chip">
            <Layers size={12} /> {deckMeta.slideCount}{' '}
            {deckMeta.slideCount === 1 ? 'slide' : 'slides'}
          </span>
        </div>
      </div>
    );
  }
);

export const DeckGallery: React.FC<DeckGalleryProps> = ({
  decks,
  loading,
  serverStatus,
  onOpenDeck,
  onCreateDeck,
}) => {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTheme, setNewTheme] = useState<'light' | 'dark'>('light');
  const [creating, setCreating] = useState(false);

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    try {
      await onCreateDeck(trimmed, newTheme);
      setNewTitle('');
      setShowCreateModal(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="gallery-shell">
      <header className="gallery-header">
        <div className="gallery-brand">
          <span className="brand-badge">TeX</span>
          <div className="gallery-brand-text">
            <h1>LaTeX Presentation Studio</h1>
            <p>Interactive KaTeX slide decks &amp; action equations</p>
          </div>
        </div>

        <div className="gallery-header-actions">
          <span className={`mode-pill ${serverStatus.canSaveToDisk ? 'local' : 'static'}`}>
            {serverStatus.canSaveToDisk ? 'Local Server' : 'Static Web'}
          </span>

          {serverStatus.canSaveToDisk && (
            <button
              className="btn-primary"
              onClick={() => setShowCreateModal(true)}
              title="Create a new presentation folder under content/"
            >
              <Plus size={15} /> New Presentation
            </button>
          )}
        </div>
      </header>

      <main className="gallery-main">
        <div className="gallery-section-head">
          <h2>Presentations ({decks.length})</h2>
          <span className="gallery-hint">
            Each deck lives in <code>content/&lt;slug&gt;/presentation.tex</code>
          </span>
        </div>

        {loading ? (
          <div className="gallery-empty">Loading presentations…</div>
        ) : decks.length === 0 ? (
          <div className="gallery-empty">
            <p>
              No presentations found under <code>content/</code>.
            </p>
            {serverStatus.canSaveToDisk && (
              <button className="btn-primary" onClick={() => setShowCreateModal(true)}>
                <Plus size={15} /> Create Your First Presentation
              </button>
            )}
          </div>
        ) : (
          <div className="gallery-grid">
            {decks.map((d) => (
              <article
                key={d.id}
                className={`deck-card theme-${d.theme}`}
                onClick={() => onOpenDeck(d.id, false)}
              >
                <DeckFirstSlidePreview deckMeta={d} serverStatus={serverStatus} />

                <div className="deck-card-body">
                  <h3 className="deck-card-title">{d.title}</h3>
                  <div className="deck-card-meta">
                    <span className="deck-card-path">
                      <FolderOpen size={12} /> content/{d.id}/
                    </span>
                    {d.updatedAt && (
                      <span
                        className="deck-card-modified"
                        title={`Last modified: ${new Date(d.updatedAt).toLocaleString()}`}
                      >
                        <Clock size={12} /> Modified {formatDateTime(d.updatedAt)}
                      </span>
                    )}
                  </div>

                  <div className="deck-card-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn-secondary"
                      onClick={() => onOpenDeck(d.id, false)}
                      title="Open in Studio Editor"
                    >
                      Open Studio
                    </button>
                    <button
                      className="btn-primary"
                      onClick={() => onOpenDeck(d.id, true)}
                      title="Launch Fullscreen Presentation"
                    >
                      <Play size={13} /> Present
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card gallery-create-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span className="modal-title">
                <Sparkles size={16} /> New Presentation
              </span>
              <button
                className="btn-tiny"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSubmitCreate} className="gallery-create-form">
              <label className="field-label">
                Presentation Title
                <input
                  type="text"
                  autoFocus
                  required
                  placeholder="e.g., Fourier Transform Intuition"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </label>

              <div className="field-label">
                Default Theme
                <div className="theme-choice-row">
                  <button
                    type="button"
                    className={`theme-choice-btn ${newTheme === 'light' ? 'active' : ''}`}
                    onClick={() => setNewTheme('light')}
                  >
                    Light
                  </button>
                  <button
                    type="button"
                    className={`theme-choice-btn ${newTheme === 'dark' ? 'active' : ''}`}
                    onClick={() => setNewTheme('dark')}
                  >
                    Dark
                  </button>
                </div>
              </div>

              <div className="gallery-create-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={!newTitle.trim() || creating}>
                  {creating ? 'Creating…' : 'Create & Open'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

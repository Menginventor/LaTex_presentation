import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Code2,
  Columns2,
  Download,
  Image as ImageIcon,
  Layers,
  MoveVertical,
  Play,
  PlayCircle,
  Save,
  Sigma,
  Type,
  Upload,
} from 'lucide-react';
import type {
  AnimationEffect,
  AnimationStep,
  ElementType,
  PresentationDeck,
  Slide,
  SlideElement,
} from './parser/types';
import { parseTexDeck } from './parser/parseTex';
import { serializeTexDeck } from './parser/serializeTex';
import {
  detectServerStatus,
  downloadTexFile,
  loadInitialDeckTex,
  saveDeckTex,
  type ServerStatus,
} from './services/contentStorage';
import { SlideSidebar } from './components/SlideSidebar';
import { SlideCanvas } from './components/SlideCanvas';
import { PropertiesPanel } from './components/PropertiesPanel';
import { AnimationPanel } from './components/AnimationPanel';
import { CodeEditorPanel } from './components/CodeEditorPanel';
import { PresenterMode } from './components/PresenterMode';
import { EquationEditorModal } from './components/EquationEditorModal';

type ViewMode = 'visual' | 'split' | 'code';

function getSlideIndexFromUrl(totalSlides: number): number {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('slide');
    if (!raw) return 0;
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return 0;
    return Math.min(totalSlides - 1, parsed - 1);
  } catch {
    return 0;
  }
}

function nextId(prefix: string, existingIds: string[]): string {
  const set = new Set(existingIds);
  let n = 1;
  while (set.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export const App: React.FC = () => {
  const [serverStatus, setServerStatus] = useState<ServerStatus>({
    mode: 'static-web',
    canSaveToDisk: false,
  });
  const [deck, setDeck] = useState<PresentationDeck | null>(null);
  const [texSource, setTexSource] = useState<string>('');
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);

  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('visual');
  const [isPresenting, setIsPresenting] = useState(false);
  const [presentStartIndex, setPresentStartIndex] = useState(0);
  const [equationModalId, setEquationModalId] = useState<string | null>(null);

  const [previewStep, setPreviewStep] = useState<number | null>(null);
  const [playTransition, setPlayTransition] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string>('');

  const importInputRef = useRef<HTMLInputElement>(null);

  // Load initial deck from content/presentation.tex
  useEffect(() => {
    let mounted = true;
    (async () => {
      const status = await detectServerStatus();
      const loaded = await loadInitialDeckTex(status);
      if (!mounted) return;
      setServerStatus(status);
      const parsed = parseTexDeck(loaded.tex);
      setDeck(parsed.deck);
      setTexSource(loaded.tex);
      setParseWarnings(parsed.warnings);
      setActiveSlideIndex(getSlideIndexFromUrl(parsed.deck.slides.length));
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Keep ?slide=<1-based> synced in the URL so refresh stays on the current slide
  useEffect(() => {
    if (!deck) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('slide', String(activeSlideIndex + 1));
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore if history API is unavailable
    }
  }, [activeSlideIndex, deck]);

  const commitDeck = useCallback((nextDeck: PresentationDeck) => {
    setDeck(nextDeck);
    const serialized = serializeTexDeck(nextDeck);
    setTexSource(serialized);
    setParseWarnings([]);
  }, []);

  const handleApplyTex = useCallback((newTex: string) => {
    setTexSource(newTex);
    const parsed = parseTexDeck(newTex);
    setDeck(parsed.deck);
    setParseWarnings(parsed.warnings);
    setActiveSlideIndex((idx) => Math.min(idx, parsed.deck.slides.length - 1));
  }, []);

  const handleSave = useCallback(async () => {
    if (!texSource) return;
    const res = await saveDeckTex(texSource, serverStatus);
    if (res.ok) {
      setSaveMessage(
        res.target === 'disk' ? 'Saved to content/presentation.tex' : 'Saved draft in browser'
      );
    } else {
      setSaveMessage(`Save error: ${res.error}`);
    }
    setTimeout(() => setSaveMessage(''), 2600);
  }, [texSource, serverStatus]);

  // Ctrl+S shortcut & Delete key for selected element
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
        return;
      }

      if (isPresenting) return;
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (!isEditingText && (e.key === 'Delete' || e.key === 'Backspace') && selectedElementId && deck) {
        e.preventDefault();
        const slides = deck.slides.map((s, idx) => {
          if (idx !== activeSlideIndex) return s;
          return {
            ...s,
            elements: s.elements.filter((el) => el.id !== selectedElementId),
            animations: s.animations.filter((a) => a.targetId !== selectedElementId),
          };
        });
        commitDeck({ ...deck, slides });
        setSelectedElementId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, isPresenting, selectedElementId, deck, activeSlideIndex, commitDeck]);

  if (!deck) {
    return <div className="loading-screen">Loading LaTeX Presentation Studio…</div>;
  }

  const activeSlide = deck.slides[activeSlideIndex] || deck.slides[0];
  const selectedElement =
    activeSlide.elements.find((e) => e.id === selectedElementId) || null;

  const updateActiveSlide = (updater: (slide: Slide) => Slide) => {
    const slides = deck.slides.map((s, idx) => (idx === activeSlideIndex ? updater(s) : s));
    commitDeck({ ...deck, slides });
  };

  const handleAddElement = (type: ElementType) => {
    const id = nextId(
      type === 'equation' ? 'eq' : type === 'image' ? 'img' : type === 'vspace' ? 'vs' : 'txt',
      activeSlide.elements.map((e) => e.id)
    );
    const offset = (activeSlide.elements.length % 5) * 3;
    const isLight = deck.theme === 'light' || activeSlide.bg.toLowerCase() === '#ffffff' || activeSlide.bg.toLowerCase() === '#f8fafc';
    const isFlow = activeSlide.layout === 'flow';
    const newEl: SlideElement =
      type === 'vspace'
        ? {
            id,
            type: 'vspace',
            x: 0,
            y: 0,
            w: 100,
            h: 4,
            content: '',
          }
        : type === 'equation'
        ? {
            id,
            type: 'equation',
            x: 20 + offset,
            y: 40 + offset,
            w: isFlow ? 100 : 60,
            h: 18,
            content: '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}',
            fontSize: 30,
            color: isLight ? '#1d4ed8' : '#38bdf8',
            align: 'center',
          }
        : type === 'image'
        ? {
            id,
            type: 'image',
            x: 25 + offset,
            y: 25 + offset,
            w: isFlow ? 60 : 46,
            h: 44,
            content: 'assets/clt-convergence.svg',
            fit: 'contain',
            align: 'center',
          }
        : {
            id,
            type: 'text',
            x: 12 + offset,
            y: 18 + offset,
            w: isFlow ? 100 : 64,
            h: 16,
            content: 'New text block with inline $E = mc^2$',
            fontSize: 22,
            color: isLight ? '#0f172a' : '#f8fafc',
            align: 'left',
          };

    updateActiveSlide((s) => ({ ...s, elements: [...s.elements, newEl] }));
    setSelectedElementId(id);
    setPreviewStep(null);
  };

  const handleAddTwoColumns = () => {
    const existingIds = activeSlide.elements.map((e) => e.id);
    const leftId = nextId('colL', existingIds);
    const rightId = nextId('colR', [...existingIds, leftId]);
    const groupId = nextId(
      'cols',
      activeSlide.elements.map((e) => e.colGroup || '').filter(Boolean)
    );
    const isLight = deck.theme === 'light' || activeSlide.bg.toLowerCase() === '#ffffff';
    const leftEl: SlideElement = {
      id: leftId,
      type: 'text',
      x: 6,
      y: 35,
      w: 100,
      h: 24,
      content: '\\textbf{Left Column:} Add text, equations, or images here.',
      fontSize: 20,
      color: isLight ? '#1e293b' : '#f8fafc',
      bg: isLight ? '#f8fafc' : undefined,
      align: 'left',
      colGroup: groupId,
      colIndex: 0,
      colWidth: 48,
      colGap: 4,
    };
    const rightEl: SlideElement = {
      id: rightId,
      type: 'equation',
      x: 52,
      y: 35,
      w: 100,
      h: 24,
      content: '\\varphi_Z(t) = e^{-t^2/2}',
      fontSize: 26,
      color: isLight ? '#1d4ed8' : '#38bdf8',
      bg: isLight ? '#eff6ff' : undefined,
      align: 'center',
      colGroup: groupId,
      colIndex: 1,
      colWidth: 48,
      colGap: 4,
    };
    updateActiveSlide((s) => ({
      ...s,
      layout: 'flow',
      margin: s.margin ?? 6,
      elements: [...s.elements, leftEl, rightEl],
    }));
    setSelectedElementId(leftId);
    setPreviewStep(null);
  };

  const handleMoveElement = (id: string, direction: -1 | 1) => {
    updateActiveSlide((s) => {
      const idx = s.elements.findIndex((e) => e.id === id);
      const target = idx + direction;
      if (idx === -1 || target < 0 || target >= s.elements.length) return s;
      const next = [...s.elements];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return { ...s, elements: next };
    });
  };

  const handleUpdateElement = (id: string, patch: Partial<SlideElement>) => {
    updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }));
  };

  const handleDeleteElement = (id: string) => {
    updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.filter((el) => el.id !== id),
      animations: s.animations.filter((a) => a.targetId !== id),
    }));
    if (selectedElementId === id) setSelectedElementId(null);
  };

  const handleDuplicateElement = (id: string) => {
    const orig = activeSlide.elements.find((e) => e.id === id);
    if (!orig) return;
    const newId = nextId('el', activeSlide.elements.map((e) => e.id));
    const copy: SlideElement = {
      ...orig,
      id: newId,
      x: Math.min(88, orig.x + 3),
      y: Math.min(88, orig.y + 3),
    };
    updateActiveSlide((s) => ({ ...s, elements: [...s.elements, copy] }));
    setSelectedElementId(newId);
  };

  const handleAddAnimation = (targetId: string, effect: AnimationEffect) => {
    const animId = nextId('a', activeSlide.animations.map((a) => a.id));
    const newAnim: AnimationStep = {
      id: animId,
      targetId,
      effect,
      trigger: 'on-click',
      duration: 500,
      delay: 0,
    };
    updateActiveSlide((s) => ({ ...s, animations: [...s.animations, newAnim] }));
  };

  const handleUpdateAnimation = (animId: string, patch: Partial<AnimationStep>) => {
    updateActiveSlide((s) => ({
      ...s,
      animations: s.animations.map((a) => (a.id === animId ? { ...a, ...patch } : a)),
    }));
  };

  const handleDeleteAnimation = (animId: string) => {
    updateActiveSlide((s) => ({
      ...s,
      animations: s.animations.filter((a) => a.id !== animId),
    }));
  };

  const handleMoveAnimation = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= activeSlide.animations.length) return;
    updateActiveSlide((s) => {
      const next = [...s.animations];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return { ...s, animations: next };
    });
  };

  const handleAddSlide = () => {
    const id = nextId('s', deck.slides.map((s) => s.id));
    const insertIndex = activeSlideIndex + 1;
    const newSlide: Slide = {
      id,
      title: `Slide ${insertIndex + 1}`,
      bg: deck.theme === 'dark' ? '#0f172a' : '#ffffff',
      layout: 'flow',
      margin: 6,
      elements: [
        {
          id: 'title1',
          type: 'text',
          x: 6,
          y: 6,
          w: 100,
          h: 12,
          content: `Slide ${insertIndex + 1} Title`,
          fontSize: 34,
          bold: true,
          align: 'left',
          color: deck.theme === 'dark' ? '#f8fafc' : '#0f172a',
        },
      ],
      animations: [],
    };
    const slides = [...deck.slides];
    slides.splice(insertIndex, 0, newSlide);
    commitDeck({ ...deck, slides });
    setActiveSlideIndex(insertIndex);
    setSelectedElementId(null);
    setPreviewStep(null);
  };

  const handleDuplicateSlide = (idx: number) => {
    const orig = deck.slides[idx];
    const id = nextId('s', deck.slides.map((s) => s.id));
    const copy: Slide = {
      ...orig,
      id,
      title: `${orig.title} (Copy)`,
      elements: orig.elements.map((e) => ({ ...e })),
      animations: orig.animations.map((a) => ({ ...a })),
    };
    const slides = [...deck.slides];
    slides.splice(idx + 1, 0, copy);
    commitDeck({ ...deck, slides });
    setActiveSlideIndex(idx + 1);
    setSelectedElementId(null);
    setPreviewStep(null);
  };

  const handleDeleteSlide = (idx: number) => {
    if (deck.slides.length <= 1) return;
    const slides = deck.slides.filter((_, i) => i !== idx);
    commitDeck({ ...deck, slides });
    setActiveSlideIndex(Math.max(0, Math.min(idx, slides.length - 1)));
    setSelectedElementId(null);
    setPreviewStep(null);
  };

  const handleMoveSlide = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= deck.slides.length) return;
    const slides = [...deck.slides];
    const [moved] = slides.splice(idx, 1);
    slides.splice(targetIdx, 0, moved);
    commitDeck({ ...deck, slides });
    setActiveSlideIndex(targetIdx);
  };

  const handleImportTex = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleApplyTex(text);
    setActiveSlideIndex(0);
    setSelectedElementId(null);
    e.target.value = '';
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <span className="brand-badge">TeX</span>
            <input
              className="deck-title-input"
              value={deck.title}
              onChange={(e) => commitDeck({ ...deck, title: e.target.value })}
              aria-label="Presentation title"
            />
          </div>
          <span
            className={`mode-pill ${serverStatus.canSaveToDisk ? 'local' : 'static'}`}
            title={
              serverStatus.canSaveToDisk
                ? 'Connected to local dev server: Save writes directly to content/presentation.tex'
                : 'Static web mode (GitHub Pages compatible): Save stores draft locally or Export .tex'
            }
          >
            {serverStatus.canSaveToDisk ? 'Local Server' : 'Static Web'}
          </span>
        </div>

        <div className="topbar-center">
          <button
            className="btn-tool"
            onClick={() => handleAddElement('text')}
            title="Add unified LaTeX block (text, inline $...$, and block \\[...\\] equations)"
          >
            <Sigma size={15} /> LaTeX
          </button>
          <button className="btn-tool" onClick={() => handleAddElement('image')} title="Add Image">
            <ImageIcon size={15} /> Image
          </button>
          <button
            className="btn-tool"
            onClick={() => {
              if (activeSlide.layout !== 'flow') {
                updateActiveSlide((s) => ({ ...s, layout: 'flow', margin: s.margin ?? 6 }));
              }
              handleAddElement('vspace');
            }}
            title="Add Vertical Space (\vspace)"
          >
            <MoveVertical size={15} /> VSpace
          </button>
          <button
            className="btn-tool"
            onClick={handleAddTwoColumns}
            title="Add 2-Column LaTeX Block (\begin{columns})"
          >
            <Columns2 size={15} /> 2 Cols
          </button>

          <div className="toolbar-sep" />

          <div className="view-switcher">
            <button
              className={viewMode === 'visual' ? 'active' : ''}
              onClick={() => setViewMode('visual')}
              title="Visual Canvas"
            >
              <Layers size={14} /> Visual
            </button>
            <button
              className={viewMode === 'split' ? 'active' : ''}
              onClick={() => setViewMode('split')}
              title="Split .tex + Canvas"
            >
              <Columns2 size={14} /> Split
            </button>
            <button
              className={viewMode === 'code' ? 'active' : ''}
              onClick={() => setViewMode('code')}
              title="Raw .tex Source"
            >
              <Code2 size={14} /> .tex
            </button>
          </div>
        </div>

        <div className="topbar-right">
          {saveMessage && <span className="save-toast">{saveMessage}</span>}

          <button className="btn-secondary" onClick={handleSave} title="Save (Ctrl+S)">
            <Save size={14} /> Save
          </button>

          <button
            className="btn-secondary"
            onClick={() => downloadTexFile(texSource, 'presentation.tex')}
            title="Download presentation.tex"
          >
            <Download size={14} /> .tex
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".tex,.txt"
            style={{ display: 'none' }}
            onChange={handleImportTex}
          />
          <button
            className="btn-secondary"
            onClick={() => importInputRef.current?.click()}
            title="Import a .tex deck file"
          >
            <Upload size={14} />
          </button>

          <button
            className="btn-secondary"
            onClick={() => {
              setPreviewStep(null);
              setPresentStartIndex(0);
              setIsPresenting(true);
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
              }
            }}
            title="Present from Slide 1"
          >
            <PlayCircle size={14} /> From Start
          </button>

          <button
            className="btn-primary"
            onClick={() => {
              setPreviewStep(null);
              setPresentStartIndex(activeSlideIndex);
              setIsPresenting(true);
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
              }
            }}
            title="Present from Current Slide"
          >
            <Play size={14} /> Present
          </button>
        </div>
      </header>

      <div className="workspace">
        <SlideSidebar
          slides={deck.slides}
          activeSlideIndex={activeSlideIndex}
          onSelectSlide={(idx) => {
            setActiveSlideIndex(idx);
            setSelectedElementId(null);
            setPreviewStep(null);
          }}
          onAddSlide={handleAddSlide}
          onDuplicateSlide={handleDuplicateSlide}
          onDeleteSlide={handleDeleteSlide}
          onMoveSlide={handleMoveSlide}
        />

        <main className={`main-stage mode-${viewMode}`}>
          {viewMode !== 'code' && (
            <SlideCanvas
              slide={activeSlide}
              slideNumber={activeSlideIndex + 1}
              totalSlides={deck.slides.length}
              selectedElementId={selectedElementId}
              onSelectElement={setSelectedElementId}
              onUpdateElement={handleUpdateElement}
              onOpenEquationModal={(id) => setEquationModalId(id)}
              previewStep={previewStep}
              playTransition={playTransition}
            />
          )}

          {viewMode !== 'visual' && (
            <CodeEditorPanel
              texSource={texSource}
              warnings={parseWarnings}
              onApplyTex={handleApplyTex}
            />
          )}
        </main>

        <aside className="inspector-sidebar">
          <PropertiesPanel
            slide={activeSlide}
            element={selectedElement}
            serverStatus={serverStatus}
            onUpdateSlide={(patch) => updateActiveSlide((s) => ({ ...s, ...patch }))}
            onUpdateElement={handleUpdateElement}
            onDeleteElement={handleDeleteElement}
            onDuplicateElement={handleDuplicateElement}
            onMoveElement={handleMoveElement}
            onOpenLatexModal={(id) => setEquationModalId(id)}
          />

          <div className="inspector-divider" />

          <AnimationPanel
            slide={activeSlide}
            selectedElementId={selectedElementId}
            previewStep={previewStep}
            onAddAnimation={handleAddAnimation}
            onUpdateAnimation={handleUpdateAnimation}
            onDeleteAnimation={handleDeleteAnimation}
            onMoveAnimation={handleMoveAnimation}
            onSelectElement={setSelectedElementId}
            onSetPreviewStep={(step, play) => {
              setPreviewStep(step);
              setPlayTransition(play);
            }}
          />
        </aside>
      </div>

      {equationModalId &&
        (() => {
          const latexEl = activeSlide.elements.find(
            (e) =>
              e.id === equationModalId &&
              (e.type === 'equation' || e.type === 'text')
          );
          if (!latexEl) return null;
          return (
            <EquationEditorModal
              element={latexEl}
              onSave={(newLatex) => handleUpdateElement(latexEl.id, { content: newLatex })}
              onClose={() => setEquationModalId(null)}
            />
          );
        })()}

      {isPresenting && (
        <PresenterMode
          deck={deck}
          initialSlideIndex={presentStartIndex}
          onExit={(lastSlideIndex) => {
            setActiveSlideIndex(lastSlideIndex);
            setSelectedElementId(null);
            setIsPresenting(false);
          }}
        />
      )}
    </div>
  );
};

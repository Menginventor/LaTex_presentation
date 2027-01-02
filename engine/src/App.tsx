import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardPaste,
  Cloud,
  Code2,
  Columns2,
  Copy,
  CopyPlus,
  Download,
  FileText,
  FolderOpen,
  Home,
  Image as ImageIcon,
  Layers,
  MoveVertical,
  PanelLeft,
  PanelRight,
  Play,
  PlayCircle,
  Plus,
  Redo2,
  Save,
  Scissors,
  Sigma,
  TextSelect,
  Trash2,
  Undo2,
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
import { deriveSlideTitle, extractPlainTitle, findSlideTitleElement } from './parser/slideTitle';
import { resolveDeckStructure } from './parser/structure';
import {
  buildAnimationSchedule,
  getAutoContinueDelay,
  getSlideLineCounts,
} from './engine/animationEngine';
import {
  createNewDeck,
  detectServerStatus,
  downloadTexFile,
  listDecks,
  loadDeckTex,
  saveDeckTex,
  setActiveDeckId,
  type DeckMeta,
  type ServerStatus,
} from './services/contentStorage';
import { DeckGallery } from './components/DeckGallery';
import { SlideSidebar } from './components/SlideSidebar';
import { SlideCanvas } from './components/SlideCanvas';
import { PropertiesPanel } from './components/PropertiesPanel';
import { AnimationPanel } from './components/AnimationPanel';
import { ContextMenu, type ContextMenuEntry, type ContextMenuState } from './components/ContextMenu';
import { CodeEditorPanel } from './components/CodeEditorPanel';
import { PresenterMode } from './components/PresenterMode';
import { EquationEditorModal } from './components/EquationEditorModal';
import { GoogleDriveModal } from './components/GoogleDriveModal';

type ViewMode = 'visual' | 'split' | 'code';

function getDeckIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('deck');
    return raw && raw.trim().length > 0 ? raw.trim() : null;
  } catch {
    return null;
  }
}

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
  const [decks, setDecks] = useState<DeckMeta[]>([]);
  const [decksLoading, setDecksLoading] = useState<boolean>(true);
  const [activeDeckId, setActiveDeckIdState] = useState<string | null>(() => getDeckIdFromUrl());
  const [deckLoading, setDeckLoading] = useState<boolean>(false);
  const [deck, setDeck] = useState<PresentationDeck | null>(null);
  const [texSource, setTexSource] = useState<string>('');
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);

  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('visual');
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showRightSidebar, setShowRightSidebar] = useState(true);
  const [isPresenting, setIsPresenting] = useState(false);
  const [presentStartIndex, setPresentStartIndex] = useState(0);
  const [equationModalId, setEquationModalId] = useState<string | null>(null);
  const [showDriveModal, setShowDriveModal] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);
  const [deckMenuOpen, setDeckMenuOpen] = useState(false);
  const deckMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!fileMenuOpen && !deckMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (fileMenuOpen && fileMenuRef.current && !fileMenuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
      if (deckMenuOpen && deckMenuRef.current && !deckMenuRef.current.contains(e.target as Node)) {
        setDeckMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFileMenuOpen(false);
        setDeckMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fileMenuOpen, deckMenuOpen]);

  const [previewStep, setPreviewStep] = useState<number | null>(null);
  const [playTransition, setPlayTransition] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string>('');

  // Auto-continue \morphauto stages in studio preview mode too
  useEffect(() => {
    if (!deck || !playTransition || previewStep === null || previewStep <= 0) return;
    const curSlide = deck.slides[activeSlideIndex];
    if (!curSlide) return;
    const counts = getSlideLineCounts(curSlide.elements);
    const autoDelay = getAutoContinueDelay(curSlide.animations, previewStep, counts);
    if (autoDelay === null) return;
    const { totalSteps } = buildAnimationSchedule(curSlide.animations, counts);
    const timer = window.setTimeout(() => {
      setPreviewStep((s) => (s !== null && s < totalSteps ? s + 1 : s));
      setPlayTransition(true);
    }, autoDelay);
    return () => window.clearTimeout(timer);
  }, [deck, activeSlideIndex, previewStep, playTransition]);

  // File-level Undo / Redo history storing full .tex file snapshots (max 80 steps)
  interface HistoryEntry {
    tex: string;
    slideIndex: number;
  }
  const [past, setPast] = useState<HistoryEntry[]>([]);
  const [future, setFuture] = useState<HistoryEntry[]>([]);
  const texSourceRef = useRef<string>('');
  texSourceRef.current = texSource;
  const activeSlideIndexRef = useRef<number>(0);
  activeSlideIndexRef.current = activeSlideIndex;
  const lastHistoryPushRef = useRef<number>(0);
  const lastHistoryKindRef = useRef<string>('');

  const importInputRef = useRef<HTMLInputElement>(null);

  interface ElementClipboardData {
    element: SlideElement;
    animations: AnimationStep[];
    sourceSlideId: string;
  }
  const [elementClipboard, setElementClipboard] = useState<ElementClipboardData | null>(null);
  const elementClipboardRef = useRef<ElementClipboardData | null>(null);
  elementClipboardRef.current = elementClipboard;
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const deckRef = useRef<PresentationDeck | null>(null);
  deckRef.current = deck;
  const isPresentingRef = useRef<boolean>(false);
  isPresentingRef.current = isPresenting;

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setSaveMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setSaveMessage('');
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const isTextInputElement = (
    el: HTMLElement | null
  ): el is HTMLInputElement | HTMLTextAreaElement => {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName === 'INPUT') {
      const t = ((el as HTMLInputElement).type || 'text').toLowerCase();
      return ['text', 'search', 'url', 'tel', 'password', 'email', 'number'].includes(t);
    }
    return false;
  };

  const replaceInputText = (
    el: HTMLInputElement | HTMLTextAreaElement,
    replacement: string,
    start: number,
    end: number
  ) => {
    el.focus();
    const nextVal = el.value.slice(0, start) + replacement + el.value.slice(end);
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) {
      nativeSetter.call(el, nextVal);
    } else {
      el.value = nextVal;
    }
    const cursor = start + replacement.length;
    try {
      el.setSelectionRange(cursor, cursor);
    } catch {
      // number inputs do not support setSelectionRange
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const writeClipboardText = useCallback(async (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }, []);

  const readClipboardText = useCallback(async (): Promise<string | null> => {
    try {
      if (navigator.clipboard?.readText) {
        return await navigator.clipboard.readText();
      }
    } catch {
      showToast('Clipboard access blocked — use Ctrl+V to paste');
      return null;
    }
    showToast('Use Ctrl+V to paste');
    return null;
  }, [showToast]);

  const copyElementById = useCallback(
    (id: string) => {
      const curDeck = deckRef.current;
      if (!curDeck) return false;
      const slide = curDeck.slides[activeSlideIndexRef.current] || curDeck.slides[0];
      if (!slide) return false;
      const orig = slide.elements.find((e) => e.id === id);
      if (!orig) return false;
      const relAnims = slide.animations
        .filter((a) => a.targetId === id)
        .map((a) => ({ ...a }));
      setElementClipboard({
        element: { ...orig },
        animations: relAnims,
        sourceSlideId: slide.id,
      });
      return true;
    },
    []
  );

  const openDeckById = useCallback(
    async (
      deckId: string,
      statusOverride?: ServerStatus,
      opts?: { presentImmediately?: boolean; preserveSlideFromUrl?: boolean }
    ) => {
      const effectiveStatus = statusOverride ?? serverStatus;
      setDeckLoading(true);
      setActiveDeckId(deckId);
      setActiveDeckIdState(deckId);
      setSelectedElementId(null);
      setPreviewStep(null);
      setPast([]);
      setFuture([]);

      const loaded = await loadDeckTex(deckId, effectiveStatus);
      const parsed = parseTexDeck(loaded.tex);
      setDeck(parsed.deck);
      setTexSource(loaded.tex);
      setParseWarnings(parsed.warnings);
      const startIdx = opts?.preserveSlideFromUrl
        ? getSlideIndexFromUrl(parsed.deck.slides.length)
        : 0;
      setActiveSlideIndex(startIdx);
      setDeckLoading(false);

      try {
        const url = new URL(window.location.href);
        url.searchParams.set('deck', deckId);
        url.searchParams.set('slide', String(startIdx + 1));
        window.history.replaceState(null, '', url.toString());
      } catch {
        // ignore if history API is unavailable
      }

      if (opts?.presentImmediately) {
        setPresentStartIndex(startIdx);
        setIsPresenting(true);
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        }
      }
    },
    [serverStatus]
  );

  const handleGoHome = useCallback(async () => {
    setActiveDeckId(null);
    setActiveDeckIdState(null);
    setDeck(null);
    setTexSource('');
    setSelectedElementId(null);
    setPreviewStep(null);
    setIsPresenting(false);
    setDeckMenuOpen(false);
    setFileMenuOpen(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('deck');
      url.searchParams.delete('slide');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore
    }
    const refreshed = await listDecks(serverStatus);
    setDecks(refreshed);
  }, [serverStatus]);

  const handleCreateNewDeck = useCallback(
    async (title: string, theme: 'light' | 'dark') => {
      const res = await createNewDeck(title, theme, serverStatus);
      if (!res.ok || !res.deck) {
        showToast(`Create error: ${res.error || 'Unknown error'}`);
        return;
      }
      const refreshed = await listDecks(serverStatus);
      setDecks(refreshed);
      await openDeckById(res.deck.id, serverStatus, { presentImmediately: false });
      showToast(`Created content/${res.deck.id}/`);
    },
    [serverStatus, openDeckById, showToast]
  );

  // Initial startup: detect server status, load deck catalog, and open ?deck=<id> if specified
  useEffect(() => {
    let mounted = true;
    (async () => {
      const status = await detectServerStatus();
      const catalog = await listDecks(status);
      if (!mounted) return;
      setServerStatus(status);
      setDecks(catalog);
      setDecksLoading(false);

      const urlDeckId = getDeckIdFromUrl();
      if (urlDeckId) {
        await openDeckById(urlDeckId, status, { preserveSlideFromUrl: true });
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep ?deck=<id>&slide=<1-based> synced in the URL while a deck is open
  useEffect(() => {
    if (!deck || !activeDeckId) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('deck', activeDeckId);
      url.searchParams.set('slide', String(activeSlideIndex + 1));
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore if history API is unavailable
    }
  }, [activeSlideIndex, activeDeckId, deck]);

  const commitTex = useCallback(
    (
      nextTex: string,
      opts?: { parsedDeck?: PresentationDeck; warnings?: string[]; coalesceKind?: string }
    ) => {
      const prevTex = texSourceRef.current;
      if (prevTex && prevTex !== nextTex) {
        const now = Date.now();
        const kind = opts?.coalesceKind || '';
        const shouldCoalesce =
          Boolean(kind) &&
          kind === lastHistoryKindRef.current &&
          now - lastHistoryPushRef.current < 500;

        if (!shouldCoalesce) {
          const snapshot: HistoryEntry = {
            tex: prevTex,
            slideIndex: activeSlideIndexRef.current,
          };
          setPast((p) => [...p.slice(-79), snapshot]);
        }
        lastHistoryPushRef.current = now;
        lastHistoryKindRef.current = kind;
        setFuture([]);
      }

      setTexSource(nextTex);
      if (opts?.parsedDeck) {
        setDeck(resolveDeckStructure(opts.parsedDeck));
        setParseWarnings(opts.warnings ?? []);
      } else {
        const parsed = parseTexDeck(nextTex);
        setDeck(parsed.deck);
        setParseWarnings(parsed.warnings);
        setActiveSlideIndex((idx) => Math.min(idx, parsed.deck.slides.length - 1));
      }
    },
    []
  );

  const commitDeck = useCallback(
    (nextDeck: PresentationDeck, opts?: { coalesceKind?: string }) => {
      const serialized = serializeTexDeck(nextDeck);
      commitTex(serialized, {
        parsedDeck: nextDeck,
        warnings: [],
        coalesceKind: opts?.coalesceKind,
      });
    },
    [commitTex]
  );

  const handleUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0 || !texSourceRef.current) return prevPast;
      const entry = prevPast[prevPast.length - 1];
      const currentEntry: HistoryEntry = {
        tex: texSourceRef.current,
        slideIndex: activeSlideIndexRef.current,
      };
      setFuture((f) => [currentEntry, ...f.slice(0, 79)]);

      const parsed = parseTexDeck(entry.tex);
      setTexSource(entry.tex);
      setDeck(parsed.deck);
      setParseWarnings(parsed.warnings);
      setActiveSlideIndex(Math.min(entry.slideIndex, parsed.deck.slides.length - 1));
      lastHistoryPushRef.current = 0;
      lastHistoryKindRef.current = '';
      showToast('Undo');
      return prevPast.slice(0, -1);
    });
  }, [showToast]);

  const handleRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0 || !texSourceRef.current) return prevFuture;
      const entry = prevFuture[0];
      const currentEntry: HistoryEntry = {
        tex: texSourceRef.current,
        slideIndex: activeSlideIndexRef.current,
      };
      setPast((p) => [...p.slice(-79), currentEntry]);

      const parsed = parseTexDeck(entry.tex);
      setTexSource(entry.tex);
      setDeck(parsed.deck);
      setParseWarnings(parsed.warnings);
      setActiveSlideIndex(Math.min(entry.slideIndex, parsed.deck.slides.length - 1));
      lastHistoryPushRef.current = 0;
      lastHistoryKindRef.current = '';
      showToast('Redo');
      return prevFuture.slice(1);
    });
  }, [showToast]);

  const handleApplyTex = useCallback(
    (newTex: string, coalesceKind = 'code-edit') => {
      commitTex(newTex, { coalesceKind });
    },
    [commitTex]
  );

  const handleSave = useCallback(async () => {
    if (!texSource || !activeDeckId) return;
    const res = await saveDeckTex(activeDeckId, texSource, serverStatus);
    if (res.ok) {
      showToast(
        res.target === 'disk'
          ? `Saved to content/${activeDeckId}/presentation.tex`
          : 'Saved draft in browser'
      );
      if (res.target === 'disk') {
        listDecks(serverStatus).then(setDecks).catch(() => {});
      }
    } else {
      showToast(`Save error: ${res.error}`);
    }
  }, [activeDeckId, texSource, serverStatus, showToast]);

  // Global Ctrl+S, file-level Ctrl+Z / Ctrl+Y (Undo/Redo), & Delete key for selected element
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
        return;
      }

      if (isPresenting) return;

      // File-level Undo / Redo works everywhere (canvas, moving, typing, properties, .tex code)
      // except inside modal dialogs where native input undo applies.
      if (!equationModalId && !showDriveModal && (e.ctrlKey || e.metaKey)) {
        const k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if (k === 'y' || (k === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (!isEditingText && !equationModalId && !showDriveModal && deck && (e.ctrlKey || e.metaKey)) {
        const k = e.key.toLowerCase();
        const hasTextSel = Boolean(window.getSelection()?.toString());
        if (k === 'c' && !hasTextSel && selectedElementId) {
          e.preventDefault();
          if (copyElementById(selectedElementId)) showToast('Copied element');
          return;
        }
        if (k === 'x' && !hasTextSel && selectedElementId) {
          e.preventDefault();
          if (copyElementById(selectedElementId)) {
            const slides = deck.slides.map((s, idx) => {
              if (idx !== activeSlideIndex) return s;
              const nextElements = s.elements.filter((el) => el.id !== selectedElementId);
              return {
                ...s,
                title: deriveSlideTitle(nextElements),
                elements: nextElements,
                animations: s.animations.filter((a) => a.targetId !== selectedElementId),
              };
            });
            commitDeck({ ...deck, slides });
            setSelectedElementId(null);
            showToast('Cut element');
          }
          return;
        }
        if (k === 'v' && elementClipboardRef.current) {
          e.preventDefault();
          const clip = elementClipboardRef.current;
          const slide = deck.slides[activeSlideIndex];
          if (slide) {
            const newId = nextId('el', slide.elements.map((el) => el.id));
            const offset = clip.sourceSlideId === slide.id ? 3 : 0;
            const pastedEl: SlideElement = {
              ...clip.element,
              id: newId,
              x: Math.min(88, clip.element.x + offset),
              y: Math.min(88, clip.element.y + offset),
            };
            const existingAnimIds = slide.animations.map((a) => a.id);
            const pastedAnims: AnimationStep[] = clip.animations.map((a) => {
              const nextAnimId = nextId('a', existingAnimIds);
              existingAnimIds.push(nextAnimId);
              return { ...a, id: nextAnimId, targetId: newId };
            });
            const slides = deck.slides.map((s, idx) =>
              idx === activeSlideIndex
                ? {
                    ...s,
                    elements: [...s.elements, pastedEl],
                    animations: [...s.animations, ...pastedAnims],
                  }
                : s
            );
            commitDeck({ ...deck, slides });
            setSelectedElementId(newId);
            showToast('Pasted element');
          }
          return;
        }
        if (k === 'd' && selectedElementId) {
          e.preventDefault();
          const slide = deck.slides[activeSlideIndex];
          const orig = slide?.elements.find((el) => el.id === selectedElementId);
          if (slide && orig) {
            const newId = nextId('el', slide.elements.map((el) => el.id));
            const copy: SlideElement = {
              ...orig,
              id: newId,
              x: Math.min(88, orig.x + 3),
              y: Math.min(88, orig.y + 3),
            };
            const slides = deck.slides.map((s, idx) =>
              idx === activeSlideIndex ? { ...s, elements: [...s.elements, copy] } : s
            );
            commitDeck({ ...deck, slides });
            setSelectedElementId(newId);
          }
          return;
        }
      }

      if (!isEditingText && (e.key === 'Delete' || e.key === 'Backspace') && selectedElementId && deck) {
        e.preventDefault();
        const slides = deck.slides.map((s, idx) => {
          if (idx !== activeSlideIndex) return s;
          const nextElements = s.elements.filter((el) => el.id !== selectedElementId);
          return {
            ...s,
            title: deriveSlideTitle(nextElements),
            elements: nextElements,
            animations: s.animations.filter((a) => a.targetId !== selectedElementId),
          };
        });
        commitDeck({ ...deck, slides });
        setSelectedElementId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, handleUndo, handleRedo, isPresenting, equationModalId, showDriveModal, selectedElementId, deck, activeSlideIndex, commitDeck, copyElementById, showToast]);

  // Custom app right-click menu (suppresses browser menu while keeping Cut / Copy / Paste)
  useEffect(() => {
    const pasteElementOnActiveSlide = () => {
      const curDeck = deckRef.current;
      const clip = elementClipboardRef.current;
      if (!curDeck || !clip) return;
      const idx = activeSlideIndexRef.current;
      const slide = curDeck.slides[idx];
      if (!slide) return;
      const newId = nextId('el', slide.elements.map((el) => el.id));
      const offset = clip.sourceSlideId === slide.id ? 3 : 0;
      const pastedEl: SlideElement = {
        ...clip.element,
        id: newId,
        x: Math.min(88, clip.element.x + offset),
        y: Math.min(88, clip.element.y + offset),
      };
      const existingAnimIds = slide.animations.map((a) => a.id);
      const pastedAnims: AnimationStep[] = clip.animations.map((a) => {
        const nextAnimId = nextId('a', existingAnimIds);
        existingAnimIds.push(nextAnimId);
        return { ...a, id: nextAnimId, targetId: newId };
      });
      const slides = curDeck.slides.map((s, sIdx) =>
        sIdx === idx
          ? {
              ...s,
              elements: [...s.elements, pastedEl],
              animations: [...s.animations, ...pastedAnims],
            }
          : s
      );
      commitDeck({ ...curDeck, slides });
      setSelectedElementId(newId);
      showToast('Pasted element');
    };

    const deleteElementById = (id: string) => {
      const curDeck = deckRef.current;
      if (!curDeck) return;
      const idx = activeSlideIndexRef.current;
      const slides = curDeck.slides.map((s, sIdx) => {
        if (sIdx !== idx) return s;
        const nextElements = s.elements.filter((el) => el.id !== id);
        return {
          ...s,
          title: deriveSlideTitle(nextElements),
          elements: nextElements,
          animations: s.animations.filter((a) => a.targetId !== id),
        };
      });
      commitDeck({ ...curDeck, slides });
      setSelectedElementId((prev) => (prev === id ? null : prev));
    };

    const duplicateElementById = (id: string) => {
      const curDeck = deckRef.current;
      if (!curDeck) return;
      const idx = activeSlideIndexRef.current;
      const slide = curDeck.slides[idx];
      const orig = slide?.elements.find((el) => el.id === id);
      if (!slide || !orig) return;
      const newId = nextId('el', slide.elements.map((el) => el.id));
      const copy: SlideElement = {
        ...orig,
        id: newId,
        x: Math.min(88, orig.x + 3),
        y: Math.min(88, orig.y + 3),
      };
      const slides = curDeck.slides.map((s, sIdx) =>
        sIdx === idx ? { ...s, elements: [...s.elements, copy] } : s
      );
      commitDeck({ ...curDeck, slides });
      setSelectedElementId(newId);
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();

      if (isPresentingRef.current) {
        setContextMenu(null);
        return;
      }

      const target = e.target as HTMLElement | null;

      // 1. Text inputs & textareas (Properties, .tex editor, Equation modal, inline editor)
      if (isTextInputElement(target)) {
        const el = target;
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        const selectedText = el.value.slice(start, end);
        const canEdit = !el.readOnly && !el.disabled;

        const items: ContextMenuEntry[] = [
          {
            id: 'cut',
            label: 'Cut',
            shortcut: 'Ctrl+X',
            icon: <Scissors size={14} />,
            disabled: !selectedText || !canEdit,
            onClick: () => {
              writeClipboardText(selectedText);
              replaceInputText(el, '', start, end);
            },
          },
          {
            id: 'copy',
            label: 'Copy',
            shortcut: 'Ctrl+C',
            icon: <Copy size={14} />,
            disabled: !selectedText,
            onClick: () => {
              writeClipboardText(selectedText);
            },
          },
          {
            id: 'paste',
            label: 'Paste',
            shortcut: 'Ctrl+V',
            icon: <ClipboardPaste size={14} />,
            disabled: !canEdit,
            onClick: async () => {
              const text = await readClipboardText();
              if (text !== null) {
                replaceInputText(el, text, start, end);
              }
            },
          },
          { type: 'separator', id: 'sep-text' },
          {
            id: 'select-all',
            label: 'Select All',
            shortcut: 'Ctrl+A',
            icon: <TextSelect size={14} />,
            disabled: el.value.length === 0,
            onClick: () => {
              el.focus();
              el.select();
            },
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
        return;
      }

      // 2. ContentEditable elements
      if (target?.isContentEditable) {
        const selText = window.getSelection()?.toString() || '';
        const items: ContextMenuEntry[] = [
          {
            id: 'cut',
            label: 'Cut',
            shortcut: 'Ctrl+X',
            icon: <Scissors size={14} />,
            disabled: !selText,
            onClick: () => {
              writeClipboardText(selText);
              document.execCommand('delete');
            },
          },
          {
            id: 'copy',
            label: 'Copy',
            shortcut: 'Ctrl+C',
            icon: <Copy size={14} />,
            disabled: !selText,
            onClick: () => {
              writeClipboardText(selText);
            },
          },
          {
            id: 'paste',
            label: 'Paste',
            shortcut: 'Ctrl+V',
            icon: <ClipboardPaste size={14} />,
            onClick: async () => {
              const text = await readClipboardText();
              if (text !== null) {
                document.execCommand('insertText', false, text);
              }
            },
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
        return;
      }

      // 3. Slide element on canvas
      const elNode = target?.closest('[data-element-id]') as HTMLElement | null;
      if (elNode) {
        const elId = elNode.getAttribute('data-element-id');
        if (elId) {
          setSelectedElementId(elId);
          const hasClip = Boolean(elementClipboardRef.current);
          const items: ContextMenuEntry[] = [
            {
              id: 'cut-el',
              label: 'Cut',
              shortcut: 'Ctrl+X',
              icon: <Scissors size={14} />,
              onClick: () => {
                if (copyElementById(elId)) {
                  deleteElementById(elId);
                  showToast('Cut element');
                }
              },
            },
            {
              id: 'copy-el',
              label: 'Copy',
              shortcut: 'Ctrl+C',
              icon: <Copy size={14} />,
              onClick: () => {
                if (copyElementById(elId)) showToast('Copied element');
              },
            },
            {
              id: 'paste-el',
              label: 'Paste',
              shortcut: 'Ctrl+V',
              icon: <ClipboardPaste size={14} />,
              disabled: !hasClip,
              onClick: pasteElementOnActiveSlide,
            },
            { type: 'separator', id: 'sep-el' },
            {
              id: 'dup-el',
              label: 'Duplicate',
              shortcut: 'Ctrl+D',
              icon: <CopyPlus size={14} />,
              onClick: () => duplicateElementById(elId),
            },
            {
              id: 'del-el',
              label: 'Delete',
              shortcut: 'Del',
              icon: <Trash2 size={14} />,
              danger: true,
              onClick: () => deleteElementById(elId),
            },
          ];
          setContextMenu({ x: e.clientX, y: e.clientY, items });
          return;
        }
      }

      // 4. Empty slide canvas
      if (target?.closest('[data-slide-canvas]')) {
        const hasClip = Boolean(elementClipboardRef.current);
        const items: ContextMenuEntry[] = [
          {
            id: 'paste-canvas',
            label: 'Paste',
            shortcut: 'Ctrl+V',
            icon: <ClipboardPaste size={14} />,
            disabled: !hasClip,
            onClick: pasteElementOnActiveSlide,
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
        return;
      }

      // 5. Any selected text elsewhere in the UI
      const selectedText = window.getSelection()?.toString() || '';
      if (selectedText) {
        const items: ContextMenuEntry[] = [
          {
            id: 'copy-sel',
            label: 'Copy',
            shortcut: 'Ctrl+C',
            icon: <Copy size={14} />,
            onClick: () => {
              writeClipboardText(selectedText);
            },
          },
        ];
        setContextMenu({ x: e.clientX, y: e.clientY, items });
        return;
      }

      // Anywhere else: keep browser menu suppressed
      setContextMenu(null);
    };

    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, [commitDeck, copyElementById, readClipboardText, showToast, writeClipboardText]);

  if (!activeDeckId) {
    return (
      <>
        <DeckGallery
          decks={decks}
          loading={decksLoading}
          serverStatus={serverStatus}
          onOpenDeck={(deckId, presentImmediately) => {
            openDeckById(deckId, undefined, { presentImmediately });
          }}
          onCreateDeck={handleCreateNewDeck}
        />
        {saveMessage && (
          <div className="save-toast" role="status" aria-live="polite">
            {saveMessage}
          </div>
        )}
      </>
    );
  }

  if (deckLoading || !deck) {
    return <div className="loading-screen">Loading presentation…</div>;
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
    const slides = deck.slides.map((s, idx) => {
      if (idx !== activeSlideIndex) return s;
      const nextElements = s.elements.map((el) => (el.id === id ? { ...el, ...patch } : el));
      return {
        ...s,
        title: deriveSlideTitle(nextElements),
        elements: nextElements,
      };
    });
    const kind = `el:${id}:${Object.keys(patch).sort().join(',')}`;
    commitDeck({ ...deck, slides }, { coalesceKind: kind });
  };

  const handleUpdateSlide = (patch: Partial<Slide>) => {
    const slides = deck.slides.map((s, idx) => {
      if (idx !== activeSlideIndex) return s;
      if (patch.title === undefined) {
        return { ...s, ...patch };
      }
      const nextRawTitle = patch.title;
      const titleEl = findSlideTitleElement(s.elements);
      let nextElements = s.elements;

      if (titleEl) {
        nextElements = s.elements.map((el) =>
          el.id === titleEl.id ? { ...el, content: nextRawTitle } : el
        );
      } else if (nextRawTitle.trim() && nextRawTitle.trim().toLowerCase() !== 'untitled') {
        const isLight =
          deck.theme === 'light' ||
          s.bg.toLowerCase() === '#ffffff' ||
          s.bg.toLowerCase() === '#f8fafc';
        const newTitleEl: SlideElement = {
          id: `${s.id}-title`,
          type: 'text',
          x: 6,
          y: 6,
          w: s.layout === 'flow' ? 100 : 88,
          h: 12,
          content: nextRawTitle,
          fontSize: 32,
          color: isLight ? '#0f172a' : '#f8fafc',
          bold: true,
          align: 'left',
        };
        nextElements = [newTitleEl, ...s.elements];
      }

      return {
        ...s,
        ...patch,
        title: extractPlainTitle(nextRawTitle),
        elements: nextElements,
      };
    });
    const kind = `slide:${activeSlideIndex}:${Object.keys(patch).sort().join(',')}`;
    commitDeck({ ...deck, slides }, { coalesceKind: kind });
  };

  const handleDeleteElement = (id: string) => {
    updateActiveSlide((s) => {
      const nextElements = s.elements.filter((el) => el.id !== id);
      return {
        ...s,
        title: deriveSlideTitle(nextElements),
        elements: nextElements,
        animations: s.animations.filter((a) => a.targetId !== id),
      };
    });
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

  const handleToggleDisableSlide = (idx: number) => {
    const slides = deck.slides.map((s, i) =>
      i === idx ? { ...s, disabled: !s.disabled } : s
    );
    commitDeck({ ...deck, slides });
  };

  const handleExportTex = () => {
    const slug =
      deck.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'presentation';
    const filename = `${slug}.tex`;
    downloadTexFile(texSource, filename);
    showToast(`Exported ${filename}`);
  };

  const handleImportTex = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseTexDeck(text);
    handleApplyTex(text, '');
    setActiveSlideIndex(0);
    setSelectedElementId(null);
    showToast(`Imported ${file.name} (${parsed.deck.slides.length} slides)`);
    e.target.value = '';
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <button
              className="brand-badge brand-badge-btn"
              onClick={handleGoHome}
              title="Back to Presentations Home"
            >
              TeX
            </button>
            <div className="topbar-dropdown" ref={deckMenuRef}>
              <button
                className={`btn-deck-switcher ${deckMenuOpen ? 'active' : ''}`}
                onClick={() => setDeckMenuOpen((v) => !v)}
                aria-expanded={deckMenuOpen}
                aria-haspopup="menu"
                title="Switch presentation or return to Home Gallery"
              >
                <FolderOpen size={13} /> <ChevronDown size={12} />
              </button>
              {deckMenuOpen && (
                <div className="topbar-dropdown-menu deck-switcher-menu" role="menu">
                  <button
                    className="dropdown-item"
                    role="menuitem"
                    onClick={handleGoHome}
                  >
                    <span className="dropdown-item-left"><Home size={14} /> All Presentations (Home)</span>
                  </button>
                  <div className="dropdown-divider" />
                  <div className="dropdown-section-label">Switch Deck</div>
                  {decks.map((d) => (
                    <button
                      key={d.id}
                      className={`dropdown-item ${d.id === activeDeckId ? 'is-current' : ''}`}
                      role="menuitem"
                      onClick={() => {
                        setDeckMenuOpen(false);
                        if (d.id !== activeDeckId) {
                          openDeckById(d.id);
                        }
                      }}
                    >
                      <span className="dropdown-item-left">
                        <FolderOpen size={13} /> {d.title}
                      </span>
                      <span className="dropdown-kbd">{d.slideCount}s</span>
                    </button>
                  ))}
                  {serverStatus.canSaveToDisk && (
                    <>
                      <div className="dropdown-divider" />
                      <button
                        className="dropdown-item"
                        role="menuitem"
                        onClick={() => {
                          setDeckMenuOpen(false);
                          handleGoHome();
                        }}
                      >
                        <span className="dropdown-item-left"><Plus size={14} /> New Presentation…</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            <input
              className="deck-title-input"
              value={deck.title}
              onChange={(e) => commitDeck({ ...deck, title: e.target.value }, { coalesceKind: 'deck-title' })}
              aria-label="Presentation title"
            />
          </div>
          <span
            className={`mode-pill ${serverStatus.canSaveToDisk ? 'local' : 'static'}`}
            title={
              serverStatus.canSaveToDisk
                ? `Connected to local dev server: Save writes directly to content/${activeDeckId}/presentation.tex`
                : 'Static web mode (GitHub Pages compatible): Save stores draft locally or Export .tex'
            }
          >
            {serverStatus.canSaveToDisk ? 'Local Server' : 'Static Web'}
          </span>
        </div>

        <div className="topbar-center">
          {/* File Group */}
          <div className="toolbar-group" role="group" aria-label="File">
            <div className="topbar-dropdown" ref={fileMenuRef}>
              <button
                className={`btn-group-item ${fileMenuOpen ? 'active' : ''}`}
                onClick={() => setFileMenuOpen((v) => !v)}
                aria-expanded={fileMenuOpen}
                aria-haspopup="menu"
                title="File actions (Save, Export, Import, Google Drive)"
              >
                <FileText size={14} /> <span className="btn-label-file">File</span> <ChevronDown size={13} />
              </button>
              {fileMenuOpen && (
                <div className="topbar-dropdown-menu" role="menu">
                  <button
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleSave();
                    }}
                  >
                    <span className="dropdown-item-left"><Save size={14} /> Save</span>
                    <span className="dropdown-kbd">Ctrl+S</span>
                  </button>
                  <button
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setFileMenuOpen(false);
                      handleExportTex();
                    }}
                  >
                    <span className="dropdown-item-left"><Download size={14} /> Export .tex</span>
                  </button>
                  <button
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setFileMenuOpen(false);
                      importInputRef.current?.click();
                    }}
                  >
                    <span className="dropdown-item-left"><Upload size={14} /> Import .tex</span>
                  </button>
                  <div className="dropdown-divider" />
                  <button
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setFileMenuOpen(false);
                      setShowDriveModal(true);
                    }}
                  >
                    <span className="dropdown-item-left"><Cloud size={14} /> Google Drive…</span>
                  </button>
                </div>
              )}
            </div>
            <button className="btn-group-item" onClick={handleSave} title="Save (Ctrl+S)">
              <Save size={14} />
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".tex,.txt"
              style={{ display: 'none' }}
              onChange={handleImportTex}
            />
          </div>

          {/* Edit Group */}
          <div className="toolbar-group" role="group" aria-label="Edit">
            <span className="group-tag">Edit</span>
            <button
              className="btn-group-item"
              onClick={handleUndo}
              disabled={past.length === 0}
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>
            <button
              className="btn-group-item"
              onClick={handleRedo}
              disabled={future.length === 0}
              title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            >
              <Redo2 size={14} />
            </button>
          </div>

          {/* Insert Slide Element Group */}
          <div className="toolbar-group" role="group" aria-label="Add Slide Element">
            <span className="group-tag">Insert</span>
            <button
              className="btn-group-item"
              onClick={() => handleAddElement('text')}
              title="Add unified LaTeX block (text, inline $...$, and block \\[...\\] equations)"
            >
              <Sigma size={14} /> <span className="btn-label">LaTeX</span>
            </button>
            <button
              className="btn-group-item"
              onClick={() => handleAddElement('image')}
              title="Add Image"
            >
              <ImageIcon size={14} /> <span className="btn-label">Image</span>
            </button>
            <button
              className="btn-group-item"
              onClick={() => {
                if (activeSlide.layout !== 'flow') {
                  updateActiveSlide((s) => ({ ...s, layout: 'flow', margin: s.margin ?? 6 }));
                }
                handleAddElement('vspace');
              }}
              title="Add Vertical Space (\vspace)"
            >
              <MoveVertical size={14} /> <span className="btn-label">VSpace</span>
            </button>
            <button
              className="btn-group-item"
              onClick={handleAddTwoColumns}
              title="Add 2-Column LaTeX Block (\begin{columns})"
            >
              <Columns2 size={14} /> <span className="btn-label">2 Cols</span>
            </button>
          </div>

          {/* View Mode Group */}
          <div className="view-switcher" role="group" aria-label="View Mode">
            <button
              className={viewMode === 'visual' ? 'active' : ''}
              onClick={() => setViewMode('visual')}
              title="Visual Canvas"
            >
              <Layers size={14} /> <span className="btn-label-view">Visual</span>
            </button>
            <button
              className={viewMode === 'split' ? 'active' : ''}
              onClick={() => setViewMode('split')}
              title="Split .tex + Canvas"
            >
              <Columns2 size={14} /> <span className="btn-label-view">Split</span>
            </button>
            <button
              className={viewMode === 'code' ? 'active' : ''}
              onClick={() => setViewMode('code')}
              title="Raw .tex Source"
            >
              <Code2 size={14} /> <span className="btn-label-view">.tex</span>
            </button>
          </div>

          {/* Sidebar Toggles */}
          <div className="toolbar-group" role="group" aria-label="Toggle Sidebars">
            <button
              className={`btn-group-item ${showLeftSidebar ? 'toggle-on' : ''}`}
              onClick={() => setShowLeftSidebar((v) => !v)}
              aria-pressed={showLeftSidebar}
              title={showLeftSidebar ? 'Hide Slides Sidebar' : 'Show Slides Sidebar'}
            >
              <PanelLeft size={14} />
            </button>
            <button
              className={`btn-group-item ${showRightSidebar ? 'toggle-on' : ''}`}
              onClick={() => setShowRightSidebar((v) => !v)}
              aria-pressed={showRightSidebar}
              title={showRightSidebar ? 'Hide Inspector Sidebar' : 'Show Inspector Sidebar'}
            >
              <PanelRight size={14} />
            </button>
          </div>
        </div>

        {/* Present Group */}
        <div className="topbar-right">
          <div className="toolbar-group present-group" role="group" aria-label="Present">
            <button
              className="btn-group-item"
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
              <PlayCircle size={14} /> <span className="btn-label-present">From Start</span>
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
              <Play size={14} /> <span className="btn-label-always">Present</span>
            </button>
          </div>
        </div>
      </header>

      {saveMessage && (
        <div className="save-toast" role="status" aria-live="polite">
          {saveMessage}
        </div>
      )}

      <div className="workspace">
        <SlideSidebar
          slides={deck.slides}
          activeSlideIndex={activeSlideIndex}
          hidden={!showLeftSidebar}
          onSelectSlide={(idx) => {
            setActiveSlideIndex(idx);
            setSelectedElementId(null);
            setPreviewStep(null);
          }}
          onAddSlide={handleAddSlide}
          onDuplicateSlide={handleDuplicateSlide}
          onDeleteSlide={handleDeleteSlide}
          onMoveSlide={handleMoveSlide}
          onToggleDisableSlide={handleToggleDisableSlide}
        />

        <main className={`main-stage mode-${viewMode}`}>
          {viewMode !== 'code' && (() => {
            const enabledTotal = deck.slides.filter((s) => !s.disabled).length;
            const enabledPos = activeSlide.disabled
              ? undefined
              : deck.slides.slice(0, activeSlideIndex + 1).filter((s) => !s.disabled).length;
            return (
              <SlideCanvas
                slide={activeSlide}
                slideNumber={enabledPos}
                totalSlides={enabledTotal}
                selectedElementId={selectedElementId}
                onSelectElement={setSelectedElementId}
                onUpdateElement={handleUpdateElement}
                onOpenEquationModal={(id) => setEquationModalId(id)}
                previewStep={previewStep}
                playTransition={playTransition}
              />
            );
          })()}

          {viewMode !== 'visual' && (
            <CodeEditorPanel
              deckId={activeDeckId}
              texSource={texSource}
              warnings={parseWarnings}
              onApplyTex={handleApplyTex}
            />
          )}
        </main>

        <aside
          className={`inspector-sidebar ${!showRightSidebar ? 'is-hidden' : ''}`}
          aria-hidden={!showRightSidebar}
        >
          <PropertiesPanel
            slide={activeSlide}
            element={selectedElement}
            serverStatus={serverStatus}
            onUpdateSlide={handleUpdateSlide}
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

      {showDriveModal && (
        <GoogleDriveModal
          deckTitle={deck.title}
          texSource={texSource}
          onLoadTex={(loadedTex, fileName) => {
            const parsed = parseTexDeck(loadedTex);
            handleApplyTex(loadedTex, '');
            setActiveSlideIndex(0);
            setSelectedElementId(null);
            showToast(`Loaded "${fileName}" from Drive (${parsed.deck.slides.length} slides)`);
          }}
          onNotify={showToast}
          onClose={() => setShowDriveModal(false)}
        />
      )}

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

      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </div>
  );
};

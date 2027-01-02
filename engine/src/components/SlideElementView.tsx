import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SlideElement } from '../parser/types';
import type { ElementRenderState } from '../engine/animationEngine';
import { hasMorphStages, renderEquationHtml, renderRichTextHtml, splitMorphStages } from '../utils/latexRender';
import { resolveAssetUrl } from '../services/contentStorage';

function resolveWidgetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./')
  ) {
    return trimmed;
  }
  if (trimmed.includes('.html')) {
    return `./${trimmed}`;
  }
  return `./widget/${trimmed}.html`;
}

interface SlideElementViewProps {
  element: SlideElement;
  scale: number;
  renderState?: ElementRenderState;
  /** Optional runtime auto-number prefix prepended to slide title text (e.g. "1.2") */
  autoNumberPrefix?: string;
  /** When true, always show element (dimmed if currently hidden in animation preview) */
  isEditorMode?: boolean;
  /** When true, render as a relative LaTeX flow block instead of absolute coordinates */
  isFlowItem?: boolean;
  isSelected?: boolean;
  isInlineEditing?: boolean;
  animationBadges?: number[];
  onMouseDown?: (e: React.MouseEvent) => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  onResizeMouseDown?: (e: React.MouseEvent, handle: string) => void;
  onInlineChange?: (content: string) => void;
  onEndInlineEdit?: () => void;
}

const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

export const SlideElementView: React.FC<SlideElementViewProps> = ({
  element,
  scale,
  renderState,
  autoNumberPrefix,
  isEditorMode = false,
  isFlowItem = false,
  isSelected = false,
  isInlineEditing = false,
  animationBadges = [],
  onMouseDown,
  onDoubleClick,
  onResizeMouseDown,
  onInlineChange,
  onEndInlineEdit,
}) => {
  const renderedHtml = useMemo(() => {
    if (element.type === 'equation') {
      const hasOpts =
        renderState?.revealedLines !== undefined || renderState?.morphStage !== undefined;
      const opts = hasOpts
        ? {
          revealedLines: renderState?.revealedLines,
          enteringLine: renderState?.enteringLine,
          morphStage: renderState?.morphStage,
        }
        : undefined;
      return renderEquationHtml(element.content, opts);
    }
    if (element.type === 'text') {
      const contentWithPrefix =
        autoNumberPrefix && !element.content.trim().startsWith(autoNumberPrefix)
          ? `${autoNumberPrefix} ${element.content}`
          : element.content;
      return renderRichTextHtml(contentWithPrefix, {
        morphStage: renderState?.morphStage,
      });
    }
    return '';
  }, [
    element.type,
    element.content,
    autoNumberPrefix,
    renderState?.revealedLines,
    renderState?.enteringLine,
    renderState?.morphStage,
  ]);

  const isMorphHidden = useMemo(() => {
    if (element.type !== 'equation' && element.type !== 'text') return false;
    if (!hasMorphStages(element.content)) return false;
    const stages = splitMorphStages(element.content);
    const idx = Math.max(0, Math.min(stages.length - 1, renderState?.morphStage ?? 0));
    return (stages[idx] ?? '').trim() === '\\hide';
  }, [element.type, element.content, renderState?.morphStage]);

  const isVisible = (renderState ? renderState.visible : true) && !isMorphHidden;
  const activeEffect = renderState?.activeEffect;

  // Compute CSS animation style
  const animStyle: React.CSSProperties = {};
  let animClass = '';

  if (activeEffect) {
    animClass = `anim-${activeEffect}`;
    animStyle.animationDuration = `${renderState?.duration ?? 500}ms`;
    animStyle.animationDelay = `${renderState?.delay ?? 0}ms`;
    animStyle.animationFillMode = 'both';
  } else if (!isVisible) {
    if (isEditorMode) {
      // In editor preview mode, keep hidden elements faintly visible so they remain clickable
      animStyle.opacity = 0.18;
      animStyle.transition = 'opacity 380ms ease';
    } else {
      animStyle.opacity = 0;
      animStyle.pointerEvents = 'none';
      animStyle.transition = 'opacity 380ms ease';
    }
  } else {
    animStyle.opacity = 1;
    if (element.content.includes('\\hide')) {
      animStyle.transition = 'opacity 420ms ease';
    }
  }

  const scaledFontSize = (element.fontSize ?? (element.type === 'equation' ? 32 : 24)) * scale;

  type MorphTokenSnapshot = {
    left: number;
    top: number;
    width: number;
    height: number;
    boxLeft: number;
    boxTop: number;
    relLeft: number;
    relTop: number;
    html: string;
    text: string;
    fitScale: number;
    fontSize: string;
    isTopLevel: boolean;
  };

  const eqBoxRef = useRef<HTMLDivElement>(null);
  const eqInnerRef = useRef<HTMLDivElement>(null);
  const textBodyRef = useRef<HTMLDivElement>(null);
  const [eqFitScale, setEqFitScale] = useState(1);
  const prevMorphStageRef = useRef<number | undefined>(renderState?.morphStage);
  const prevMorphRectsRef = useRef<Map<string, MorphTokenSnapshot>>(new Map());
  const prevFracRectsRef = useRef<{ left: number; top: number; width: number }[]>([]);
  const prevMorphScaleRef = useRef<number>(scale);
  const prevMorphInnerHtmlRef = useRef<string>('');
  const prevMorphWasHiddenRef = useRef<boolean>(isMorphHidden);

  /** Compute the true visual bounding box of a KaTeX token (excluding KaTeX trailing .mspace / .strut wrappers). */
  const getVisualRect = (node: HTMLElement) => {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    let hasVisual = false;

    const descendants = node.querySelectorAll<HTMLElement>('*');
    descendants.forEach((child) => {
      if (
        child.classList.contains('strut') ||
        child.classList.contains('pstrut') ||
        child.classList.contains('vlist-s') ||
        child.classList.contains('nulldelimiter') ||
        child.classList.contains('mspace')
      ) {
        return;
      }
      // Skip inner SVG primitives (<path>, <rect>, etc.) — we measure and clamp the parent <svg> instead
      if (child.parentElement?.closest('svg')) {
        return;
      }
      // Measure leaf visual elements (glyph spans, frac-line, svg, etc.) so wrapper
      // boxes that include trailing .mspace don't inflate width or shift the visual center.
      if (child.children.length > 0 && child.tagName.toLowerCase() !== 'svg') {
        return;
      }
      let r = child.getBoundingClientRect();
      // KaTeX draws \sqrt and overline bars with <svg width="400em"> clipped by .hide-tail;
      // clamp SVG rects to their clipping .hide-tail container (or node's own box) so width/center aren't inflated by 400em!
      if (child.tagName.toLowerCase() === 'svg') {
        const clipper = child.closest<HTMLElement>('.hide-tail') ?? node;
        const cr = clipper.getBoundingClientRect();
        const cl = Math.max(r.left, cr.left);
        const ct = Math.max(r.top, cr.top);
        const crR = Math.min(r.right, cr.right);
        const cb = Math.min(r.bottom, cr.bottom);
        r = {
          left: cl,
          top: ct,
          right: Math.max(cl, crR),
          bottom: Math.max(ct, cb),
          width: Math.max(0, crR - cl),
          height: Math.max(0, cb - ct),
        } as DOMRect;
      }
      if (r.width <= 0.5 || r.height <= 0.5) return;
      if (!hasVisual) {
        left = r.left;
        top = r.top;
        right = r.right;
        bottom = r.bottom;
        hasVisual = true;
      } else {
        if (r.left < left) left = r.left;
        if (r.top < top) top = r.top;
        if (r.right > right) right = r.right;
        if (r.bottom > bottom) bottom = r.bottom;
      }
    });

    if (!hasVisual) {
      const base = node.getBoundingClientRect();
      return { left: base.left, top: base.top, width: base.width, height: base.height };
    }

    return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  };

  const captureMorphTokenRects = () => {
    const inner = eqInnerRef.current;
    const boxEl = eqBoxRef.current;
    const map = new Map<string, MorphTokenSnapshot>();
    if (!inner || !boxEl) return map;
    const boxRect = boxEl.getBoundingClientRect();
    inner.querySelectorAll<HTMLElement>('.m-tok').forEach((node) => {
      const keyClass = Array.from(node.classList).find(
        (c) => c.startsWith('m-tok-') && c !== 'm-tok'
      );
      if (keyClass && !map.has(keyClass)) {
        const vis = getVisualRect(node);
        const nodeBox = node.getBoundingClientRect();
        map.set(keyClass, {
          ...vis,
          boxLeft: nodeBox.left,
          boxTop: nodeBox.top,
          relLeft: nodeBox.left - boxRect.left,
          relTop: nodeBox.top - boxRect.top,
          html: node.outerHTML,
          text: (node.textContent || '').replace(/\s+/g, ''),
          fitScale: eqFitScale,
          fontSize: window.getComputedStyle(node).fontSize,
          isTopLevel: !node.parentElement?.closest('.m-tok'),
        });
      }
    });
    return map;
  };

  const captureFracLineRects = () => {
    const inner = eqInnerRef.current;
    if (!inner) return [] as { left: number; top: number; width: number }[];
    return Array.from(inner.querySelectorAll<HTMLElement>('.frac-line'))
      .map((line) => {
        const r = line.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width };
      })
      .filter((r) => r.width > 1);
  };

  // Keep cached morph rects synced when stage scale, fit-scale, window size, or fullscreen changes
  useLayoutEffect(() => {
    if (element.type !== 'equation') return;
    prevMorphRectsRef.current = captureMorphTokenRects();
    prevFracRectsRef.current = captureFracLineRects();
    prevMorphScaleRef.current = scale;
  }, [element.type, scale, eqFitScale]);

  useEffect(() => {
    if (element.type !== 'equation') return;
    const syncRects = () => {
      requestAnimationFrame(() => {
        prevMorphRectsRef.current = captureMorphTokenRects();
        prevFracRectsRef.current = captureFracLineRects();
        prevMorphScaleRef.current = scale;
      });
    };
    window.addEventListener('resize', syncRects);
    document.addEventListener('fullscreenchange', syncRects);
    return () => {
      window.removeEventListener('resize', syncRects);
      document.removeEventListener('fullscreenchange', syncRects);
    };
  }, [element.type, scale]);

  useLayoutEffect(() => {
    const nextStage = renderState?.morphStage;
    const prevStage = prevMorphStageRef.current;
    const dur = renderState?.morphDuration ?? 0;

    if (element.type === 'text') {
      const body = textBodyRef.current;
      if (
        body &&
        prevStage !== undefined &&
        nextStage !== undefined &&
        prevStage !== nextStage &&
        dur > 0 &&
        typeof body.animate === 'function'
      ) {
        body.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'translateY(0px)' },
          ],
          {
            duration: Math.min(dur, 480),
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'none',
          }
        );
      }
      prevMorphStageRef.current = nextStage;
      return;
    }

    if (element.type !== 'equation') return;
    const inner = eqInnerRef.current;
    const boxEl = eqBoxRef.current;

    if (
      inner &&
      prevStage !== undefined &&
      nextStage !== undefined &&
      prevStage !== nextStage &&
      dur > 0
    ) {
      const scaleMatches = Math.abs(prevMorphScaleRef.current - scale) < 0.03;
      const firstRects = scaleMatches ? prevMorphRectsRef.current : new Map<string, MorphTokenSnapshot>();
      const prevFracRects = scaleMatches ? prevFracRectsRef.current : [];
      const prevInnerHtml = prevMorphInnerHtmlRef.current;
      const prevWasHidden = prevMorphWasHiddenRef.current;
      const tokens = Array.from(inner.querySelectorAll<HTMLElement>('.m-tok'));

      // Capture the clean resting snapshot of the NEW stage immediately (before any transforms/animations),
      // so clicking rapidly to the next stage never uses stale rects or replays the previous substitution!
      const nextStageRects = captureMorphTokenRects();
      const nextFracRects = captureFracLineRects();
      prevMorphRectsRef.current = nextStageRects;
      prevFracRectsRef.current = nextFracRects;
      prevMorphScaleRef.current = scale;
      prevMorphStageRef.current = nextStage;
      prevMorphInnerHtmlRef.current = inner.innerHTML;
      prevMorphWasHiddenRef.current = isMorphHidden;

      // If the equation HTML is identical to the previous visible stage (e.g. a persistent definition box),
      // skip all animations so it stays completely rock-solid with zero flash or scale jiggle.
      if (!prevWasHidden && !isMorphHidden && prevInnerHtml && prevInnerHtml === inner.innerHTML) {
        return;
      }

      // Count how many non-operator tokens actually carry over from the previous stage.
      // If none carry over (a completely new equation appeared, or transitioning from \hide),
      // do a clean in-place cross-fade (fade out old, fade in new) instead of morphing/dropping!
      const normCharsQuick = (s: string) => s.replace(/[\s\u200b]+/g, '').split('').sort().join('');
      let matchedContentTokens = 0;
      if (!prevWasHidden && !isMorphHidden && firstRects.size > 0) {
        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          if (keyClass && firstRects.has(keyClass)) {
            const txt = (node.textContent || '').replace(/\s+/g, '');
            if (txt && txt !== '=' && txt !== '+' && txt !== '-' && txt !== '−') {
              matchedContentTokens++;
            }
          }
        });
        // Also count in-place rewrapped tokens (e.g. individual fraction tokens grouped into an atomic token
        // at the exact same position/text) so they don't trigger a whole-equation cross-fade blink!
        if (matchedContentTokens === 0) {
          nextStageRects.forEach((lr) => {
            if (!lr.text) return;
            const coveredTexts: string[] = [];
            firstRects.forEach((fs) => {
              if (!fs.isTopLevel) return;
              const cx = fs.left + fs.width * 0.5;
              const cy = fs.top + fs.height * 0.5;
              if (cx >= lr.left - 4 && cx <= lr.left + lr.width + 4 && cy >= lr.top - 4 && cy <= lr.top + lr.height + 4) {
                coveredTexts.push(fs.text);
              }
            });
            if (coveredTexts.length > 0 && normCharsQuick(coveredTexts.join('')) === normCharsQuick(lr.text)) {
              matchedContentTokens++;
            }
          });
        }
      }

      if (isMorphHidden) {
        return;
      }

      if (prevWasHidden) {
        // Appearing from \hide: clean fade-in only (no drop/morph)
        if (typeof inner.animate === 'function') {
          inner.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: Math.round(dur * 0.6),
            easing: 'ease',
            fill: 'both',
          });
        }
        return;
      }

      if (tokens.length > 0 && firstRects.size > 0 && matchedContentTokens === 0) {
        // Completely new equation: fade out old equation in place, then fade in new equation in place
        const ghosts: HTMLElement[] = [];
        if (boxEl && prevInnerHtml) {
          boxEl.querySelectorAll('.m-tok-ghost').forEach((g) => g.remove());
          const innerRect = inner.getBoundingClientRect();
          const boxRect = boxEl.getBoundingClientRect();
          const ghost = document.createElement('div');
          ghost.className = 'm-tok-ghost';
          ghost.style.left = '0px';
          ghost.style.right = '0px';
          ghost.style.top = `${(innerRect.top - boxRect.top).toFixed(1)}px`;
          ghost.style.display = 'flex';
          ghost.style.justifyContent =
            element.align === 'left'
              ? 'flex-start'
              : element.align === 'right'
                ? 'flex-end'
                : 'center';
          ghost.innerHTML = prevInnerHtml;
          boxEl.appendChild(ghost);
          ghosts.push(ghost);

          if (typeof ghost.animate === 'function') {
            const gAnim = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: Math.round(dur * 0.42),
              easing: 'ease-out',
              fill: 'forwards',
            });
            gAnim.onfinish = () => ghost.remove();
          } else {
            ghost.remove();
          }
        }

        if (typeof inner.animate === 'function') {
          inner.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: Math.round(dur * 0.55),
            delay: Math.round(dur * 0.28),
            easing: 'ease-in-out',
            fill: 'both',
          });
        }

        const timer = window.setTimeout(() => {
          ghosts.forEach((g) => g.remove());
        }, dur + 60);
        return () => {
          window.clearTimeout(timer);
          ghosts.forEach((g) => g.remove());
        };
      }

      if (tokens.length > 0 && firstRects.size > 0) {
        const animated: HTMLElement[] = [];
        const entering: HTMLElement[] = [];
        const ghosts: HTMLElement[] = [];
        let maxAnimDur = dur;

        const resolveFirstRect = (keyClass: string | undefined) => {
          if (!keyClass) return undefined;
          const direct = firstRects.get(keyClass);
          if (direct) return direct;
          // Clone/distribute syntax: m-tok-n__1, m-tok-n__2 -> inherit start rect from m-tok-n
          const sep = keyClass.lastIndexOf('__');
          if (sep > 6) {
            return firstRects.get(keyClass.slice(0, sep));
          }
          return undefined;
        };

        const nextKeys = new Set<string>();
        const distributedParents = new Set<string>();
        let hasSymbolMorph = false;
        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          if (keyClass) {
            nextKeys.add(keyClass);
            const sep = keyClass.lastIndexOf('__');
            if (sep > 6 && !firstRects.has(keyClass) && firstRects.has(keyClass.slice(0, sep))) {
              distributedParents.add(keyClass.slice(0, sep));
            }
            const prevSnap = resolveFirstRect(keyClass);
            const nextText = (node.textContent || '').replace(/\s+/g, '');
            if (prevSnap && prevSnap.text && nextText && prevSnap.text !== nextText) {
              hasSymbolMorph = true;
            }
          }
        });

        // Measure exiting vs entering spans to choreograph:
        // - Expanding substitution (new wider than old): Expand neighbors FIRST -> Drop in replacement
        // - Shrinking substitution (new narrower than old, or deletion): Drop in replacement FIRST -> Shrink neighbors LATER
        // Detect exiting tokens that were already merged on top of a surviving token (e.g. via \mathrlap)
        // so they disappear immediately in place before surviving tokens begin their next move.
        const isMergedOverlap = (snap: MorphTokenSnapshot): boolean => {
          const cx = snap.left + snap.width * 0.5;
          const cy = snap.top + snap.height * 0.5;
          for (const survKey of nextKeys) {
            const s = firstRects.get(survKey);
            if (!s) continue;
            if (
              cx >= s.left - 2 &&
              cx <= s.left + s.width + 2 &&
              cy >= s.top - 2 &&
              cy <= s.top + s.height + 2
            ) {
              return true;
            }
          }
          return false;
        };

        const enteringNodes: HTMLElement[] = [];
        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          if (!resolveFirstRect(keyClass)) {
            enteringNodes.push(node);
          }
        });

        // Detect tokens rewrapped in place (many->1 or 1->many with identical characters & bounding box)
        // so switching between granular and atomic keys at the same spot never drops or blinks.
        const normChars = (s: string) => s.replace(/[\s\u200b]+/g, '').split('').sort().join('');
        const rewrappedEnteringKeys = new Set<string>();
        const rewrappedExitingKeys = new Set<string>();
        const rawExitingEntries: [string, MorphTokenSnapshot][] = [];
        firstRects.forEach((fs, fKey) => {
          if (!nextKeys.has(fKey) && !distributedParents.has(fKey) && fs.isTopLevel) {
            rawExitingEntries.push([fKey, fs]);
          }
        });
        // Many exiting -> 1 entering
        enteringNodes.forEach((node) => {
          const enterKey = Array.from(node.classList).find((c) => c.startsWith('m-tok-') && c !== 'm-tok');
          if (!enterKey) return;
          const lr = nextStageRects.get(enterKey);
          if (!lr || !lr.text) return;
          const covered = rawExitingEntries.filter(([, fs]) => {
            const cx = fs.left + fs.width * 0.5;
            const cy = fs.top + fs.height * 0.5;
            return cx >= lr.left - 4 && cx <= lr.left + lr.width + 4 && cy >= lr.top - 4 && cy <= lr.top + lr.height + 4;
          });
          if (covered.length > 0 && normChars(covered.map(([, fs]) => fs.text).join('')) === normChars(lr.text)) {
            rewrappedEnteringKeys.add(enterKey);
            covered.forEach(([k]) => rewrappedExitingKeys.add(k));
          }
        });
        // 1 exiting -> many entering
        rawExitingEntries.forEach(([fKey, fs]) => {
          if (!fs.text || rewrappedExitingKeys.has(fKey)) return;
          const covered = enteringNodes
            .map((node) => {
              const ek = Array.from(node.classList).find((c) => c.startsWith('m-tok-') && c !== 'm-tok');
              return ek ? ([ek, nextStageRects.get(ek)] as const) : null;
            })
            .filter((item): item is readonly [string, MorphTokenSnapshot] => {
              if (!item || !item[1]) return false;
              const lr = item[1];
              const cx = lr.left + lr.width * 0.5;
              const cy = lr.top + lr.height * 0.5;
              return cx >= fs.left - 4 && cx <= fs.left + fs.width + 4 && cy >= fs.top - 4 && cy <= fs.top + fs.height + 4;
            });
          if (covered.length > 0 && normChars(covered.map(([, lr]) => lr.text).join('')) === normChars(fs.text)) {
            rewrappedExitingKeys.add(fKey);
            covered.forEach(([ek]) => rewrappedEnteringKeys.add(ek));
          }
        });

        const exitingSnaps: MorphTokenSnapshot[] = [];
        firstRects.forEach((prevSnap, keyClass) => {
          if (
            !nextKeys.has(keyClass) &&
            !distributedParents.has(keyClass) &&
            prevSnap.isTopLevel &&
            !isMergedOverlap(prevSnap) &&
            !rewrappedExitingKeys.has(keyClass)
          ) {
            exitingSnaps.push(prevSnap);
          }
        });
        const hasExitingGhosts = exitingSnaps.length > 0;
        const hasDistributedClones = distributedParents.size > 0;

        const realEnteringNodes = enteringNodes.filter((node) => {
          const ek = Array.from(node.classList).find((c) => c.startsWith('m-tok-') && c !== 'm-tok');
          return !(ek && rewrappedEnteringKeys.has(ek));
        });
        const hasEnteringTokens = realEnteringNodes.length > 0;

        let exitMinL = Infinity;
        let exitMaxR = -Infinity;
        exitingSnaps.forEach((s) => {
          if (s.left < exitMinL) exitMinL = s.left;
          if (s.left + s.width > exitMaxR) exitMaxR = s.left + s.width;
        });
        const exitingSpan = hasExitingGhosts ? Math.max(0, exitMaxR - exitMinL) : 0;

        let enterMinL = Infinity;
        let enterMaxR = -Infinity;
        enteringNodes.forEach((node) => {
          const r = getVisualRect(node);
          if (r.left < enterMinL) enterMinL = r.left;
          if (r.left + r.width > enterMaxR) enterMaxR = r.left + r.width;
        });
        const enteringSpan = hasEnteringTokens ? Math.max(0, enterMaxR - enterMinL) : 0;

        // Check whether surviving tokens actually need to move horizontally to make room.
        // If parentheses were already pre-widened in a prior step, skip the extra expand wait!
        let anyNeighborMoved = false;
        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          const f = resolveFirstRect(keyClass);
          if (f) {
            const l = getVisualRect(node);
            const moveX = Math.abs(f.left + f.width / 2 - (l.left + l.width / 2));
            if (moveX > 8) anyNeighborMoved = true;
          }
        });

        const isExpandingSub =
          !hasDistributedClones &&
          hasExitingGhosts &&
          hasEnteringTokens &&
          anyNeighborMoved &&
          enteringSpan > exitingSpan + 6;
        const isShrinkingSub =
          !hasDistributedClones &&
          hasExitingGhosts &&
          anyNeighborMoved &&
          enteringSpan < exitingSpan - 6;

        // Timing schedule for substitution & distribution phases
        // Distribution choreography:
        //   Phase 1 (0..52%): Cloned n tokens glide from original n into their open slots while equation & parens HOLD steady.
        //   Phase 2 (54..82%): Original n and parentheses fade out.
        //   Phase 3 (58..100%): All terms (including landed n clones) re-adjust smoothly to centered final positions.
        const distTotalDur = hasDistributedClones ? Math.round(dur * 1.45) : 0;
        const distSettleDelay = hasDistributedClones ? Math.round(distTotalDur * 0.56) : 0;
        const distSettleDur = hasDistributedClones ? Math.round(distTotalDur * 0.44) : 0;

        // Average horizontal re-center shift of inner terms (used so n lands inside the still-unshifted slot first!)
        let distTermShiftX = 0;
        if (hasDistributedClones) {
          let sumDx = 0;
          let cntDx = 0;
          tokens.forEach((node) => {
            const keyClass = Array.from(node.classList).find(
              (c) => c.startsWith('m-tok-') && c !== 'm-tok'
            );
            if (keyClass && firstRects.has(keyClass)) {
              const f = firstRects.get(keyClass)!;
              const l = getVisualRect(node);
              sumDx += f.left + f.width / 2 - (l.left + l.width / 2);
              cntDx++;
            }
          });
          if (cntDx > 0) distTermShiftX = sumDx / cntDx;
        }

        const neighborDelay = hasDistributedClones
          ? distSettleDelay
          : isShrinkingSub
            ? Math.round(dur * 0.56)
            : 0;
        const neighborDur = hasDistributedClones
          ? distSettleDur
          : hasSymbolMorph && !hasExitingGhosts
            ? Math.round(dur * 0.55)
            : isExpandingSub
              ? Math.round(dur * 0.58)
              : isShrinkingSub
                ? Math.round(dur * 0.56)
                : dur;

        const exitDelay = 0;
        const exitDur = isExpandingSub
          ? Math.round(dur * 0.38)
          : isShrinkingSub
            ? Math.round(dur * 0.44)
            : Math.round(dur * 0.7);

        const enterDelay = isExpandingSub
          ? Math.round(dur * 0.58)
          : isShrinkingSub
            ? Math.round(dur * 0.12)
            : hasExitingGhosts
              ? Math.round(dur * 0.12)
              : 0;
        const enterDur =
          hasSymbolMorph && !hasExitingGhosts
            ? Math.round(dur * 0.45)
            : isExpandingSub
              ? Math.round(dur * 0.64)
              : isShrinkingSub
                ? Math.round(dur * 0.46)
                : Math.round(dur * 0.85);

        maxAnimDur = Math.max(
          maxAnimDur,
          distTotalDur,
          neighborDelay + neighborDur,
          exitDelay + exitDur,
          enterDelay + enterDur
        );

        // Compute inner span of distributed terms (right of original parent) so exiting parentheses
        // can move outward to allocate space in Phase 1, hold during Phase 2, then fade out in Phase 3!
        let distInnerMinL = Infinity;
        let distInnerMaxR = -Infinity;
        if (hasDistributedClones) {
          let parentMaxR = -Infinity;
          distributedParents.forEach((pKey) => {
            const ps = firstRects.get(pKey);
            if (ps && ps.left + ps.width > parentMaxR) parentMaxR = ps.left + ps.width;
          });
          tokens.forEach((node) => {
            const r = getVisualRect(node);
            if (r.left >= parentMaxR - 18) {
              if (r.left < distInnerMinL) distInnerMinL = r.left;
              if (r.left + r.width > distInnerMaxR) distInnerMaxR = r.left + r.width;
            }
          });
        }

        // Spawn ghosts for exiting tokens (and keep original parent token visible in place during distribution!)
        if (boxEl) {
          boxEl.querySelectorAll('.m-tok-ghost').forEach((g) => g.remove());

          if (hasDistributedClones) {
            distributedParents.forEach((pKey) => {
              const pSnap = firstRects.get(pKey);
              if (!pSnap || nextKeys.has(pKey)) return;
              // If the distributed clones jump via \arc{...}, hide the original immediately as they launch
              const clonesArc = tokens.some(
                (t) =>
                  Array.from(t.classList).some((c) => c.startsWith(`${pKey}__`)) &&
                  Boolean(t.closest('.m-arc'))
              );
              if (clonesArc) return;
              const pGhost = document.createElement('span');
              pGhost.className = 'm-tok-ghost';
              pGhost.style.left = `${pSnap.relLeft.toFixed(1)}px`;
              pGhost.style.top = `${pSnap.relTop.toFixed(1)}px`;
              pGhost.style.transformOrigin = 'top left';
              pGhost.innerHTML = `<span class="katex" style="font-size:${pSnap.fontSize};line-height:1;"><span class="katex-html">${pSnap.html}</span></span>`;
              boxEl.appendChild(pGhost);
              ghosts.push(pGhost);

              const sPrefix = pSnap.fitScale < 0.99 ? `scale(${pSnap.fitScale}) ` : '';
              if (typeof pGhost.animate === 'function') {
                // Hold original n solidly in place until cloned n tokens finish moving inside, then fade out
                const anim = pGhost.animate(
                  [
                    { opacity: 1, transform: `${sPrefix}translate(0px, 0px)`, offset: 0 },
                    { opacity: 1, transform: `${sPrefix}translate(0px, 0px)`, offset: 0.54 },
                    { opacity: 0, transform: `${sPrefix}translate(0px, 10px)`, offset: 0.82 },
                    { opacity: 0, transform: `${sPrefix}translate(0px, 10px)`, offset: 1 },
                  ],
                  {
                    duration: distTotalDur,
                    easing: 'ease-out',
                    fill: 'forwards',
                  }
                );
                anim.onfinish = () => pGhost.remove();
              } else {
                pGhost.remove();
              }
            });
          }

          exitingSnaps.forEach((prevSnap) => {
            const ghost = document.createElement('span');
            ghost.className = 'm-tok-ghost';
            ghost.style.left = `${prevSnap.relLeft.toFixed(1)}px`;
            ghost.style.top = `${prevSnap.relTop.toFixed(1)}px`;
            ghost.style.transformOrigin = 'top left';
            ghost.innerHTML = `<span class="katex" style="font-size:${prevSnap.fontSize};line-height:1;"><span class="katex-html">${prevSnap.html}</span></span>`;
            boxEl.appendChild(ghost);
            ghosts.push(ghost);

            const sPrefix = prevSnap.fitScale < 0.99 ? `scale(${prevSnap.fitScale}) ` : '';
            if (typeof ghost.animate === 'function') {
              if (hasDistributedClones) {
                // Hold parentheses solidly in place until n finishes moving inside, then fade out
                const anim = ghost.animate(
                  [
                    { opacity: 1, transform: `${sPrefix}translate(0px, 0px)`, offset: 0 },
                    { opacity: 1, transform: `${sPrefix}translate(0px, 0px)`, offset: 0.54 },
                    { opacity: 0, transform: `${sPrefix}translate(0px, 10px)`, offset: 0.82 },
                    { opacity: 0, transform: `${sPrefix}translate(0px, 10px)`, offset: 1 },
                  ],
                  {
                    duration: distTotalDur,
                    easing: 'ease-out',
                    fill: 'forwards',
                  }
                );
                anim.onfinish = () => ghost.remove();
              } else {
                const anim = ghost.animate(
                  [
                    { opacity: 1, transform: `${sPrefix}translate(0px, 0px)` },
                    { opacity: 0, transform: `${sPrefix}translate(0px, 30px)` },
                  ],
                  {
                    duration: exitDur,
                    delay: exitDelay,
                    easing: 'cubic-bezier(0.4, 0, 1, 1)',
                    fill: 'both',
                  }
                );
                anim.onfinish = () => ghost.remove();
              }
            } else {
              ghost.remove();
            }
          });
        }

        // Find leftmost entering token (e.g. left bracket) for 2-phase symbol-morph mid-shift
        let leftmostEnteringLeft: number | null = null;
        if (hasSymbolMorph && hasEnteringTokens) {
          enteringNodes.forEach((node) => {
            const r = getVisualRect(node);
            if (leftmostEnteringLeft === null || r.left < leftmostEnteringLeft) {
              leftmostEnteringLeft = r.left;
            }
          });
        }

        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          const firstRect = resolveFirstRect(keyClass);
          node.style.display = 'inline-block';
          node.style.willChange = 'transform, opacity';

          const lastRect = getVisualRect(node);
          const nodeBox = node.getBoundingClientRect();
          const originX = lastRect.left + lastRect.width / 2 - nodeBox.left;
          const originY = lastRect.top + lastRect.height / 2 - nodeBox.top;
          node.style.transformOrigin = `${originX.toFixed(1)}px ${originY.toFixed(1)}px`;

          if (firstRect) {
            const dx =
              firstRect.left + firstRect.width / 2 - (lastRect.left + lastRect.width / 2);
            const rawDy =
              firstRect.top + firstRect.height / 2 - (lastRect.top + lastRect.height / 2);
            const rawSx = lastRect.width > 0.5 ? firstRect.width / lastRect.width : 1;
            const rawSy = lastRect.height > 0.5 ? firstRect.height / lastRect.height : 1;
            const nextText = (node.textContent || '').replace(/\s+/g, '');
            const textChanged = Boolean(firstRect.text && nextText && firstRect.text !== nextText);
            const sizeChanged = Math.abs(rawSy - 1) > 0.14 || Math.abs(rawSx - 1) > 0.18;
            // Suppress small vertical baseline jitter when a taller symbol (e.g. fraction or \Bigg() ) appears in the equation
            const dy = !textChanged && Math.abs(rawDy) < 14 ? 0 : rawDy;

            const isDistClone =
              hasDistributedClones &&
              Boolean(keyClass && !firstRects.has(keyClass) && keyClass.includes('__'));

            if (typeof node.animate === 'function' && textChanged) {
              // 2-Phase Symbol Morph (e.g. \prod_{k=1}^n -> exponent n):
              const totalMorphDur = hasEnteringTokens ? Math.round(dur * 1.65) : Math.round(dur * 1.05);
              maxAnimDur = Math.max(maxAnimDur, totalMorphDur);

              const sx = Math.max(0.35, Math.min(3.2, rawSx));
              const sy = Math.max(0.35, Math.min(3.2, rawSy));
              const midSx = (sx + 1) / 2;
              const midSy = (sy + 1) / 2;
              const arcLift =
                Math.abs(dx) < 40 && Math.abs(dy) < 10
                  ? 0
                  : Math.min(32, Math.max(16, Math.abs(dx) * 0.14));

              const rawMidShiftX =
                hasEnteringTokens && leftmostEnteringLeft !== null
                  ? leftmostEnteringLeft - 8 - (firstRect.left + firstRect.width)
                  : 0;
              const midShiftX = Math.max(-70, Math.min(70, rawMidShiftX));

              const toDx = -dx;
              const toDy = -dy;

              if (boxEl) {
                const ghost = document.createElement('span');
                ghost.className = 'm-tok-ghost';
                ghost.style.left = `${firstRect.relLeft.toFixed(1)}px`;
                ghost.style.top = `${firstRect.relTop.toFixed(1)}px`;
                const gOriginX = firstRect.left + firstRect.width / 2 - firstRect.boxLeft;
                const gOriginY = firstRect.top + firstRect.height / 2 - firstRect.boxTop;
                ghost.style.transformOrigin = `${gOriginX.toFixed(1)}px ${gOriginY.toFixed(1)}px`;
                ghost.innerHTML = `<span class="katex" style="font-size:${firstRect.fontSize};line-height:1;"><span class="katex-html">${firstRect.html}</span></span>`;
                boxEl.appendChild(ghost);
                ghosts.push(ghost);

                const invSx = Math.max(0.3, Math.min(2.8, 1 / sx));
                const invSy = Math.max(0.3, Math.min(2.8, 1 / sy));
                const midInvSx = (1 + invSx) / 2;
                const midInvSy = (1 + invSy) / 2;
                const sPrefix = firstRect.fitScale < 0.99 ? `scale(${firstRect.fitScale}) ` : '';

                const gKeyframes = hasEnteringTokens
                  ? [
                    {
                      opacity: 1,
                      transform: `${sPrefix}translate(0px, 0px) scale(1, 1)`,
                      offset: 0,
                    },
                    {
                      opacity: 1,
                      transform: `${sPrefix}translate(${midShiftX.toFixed(1)}px, 0px) scale(1, 1)`,
                      offset: 0.32,
                    },
                    {
                      opacity: 1,
                      transform: `${sPrefix}translate(${midShiftX.toFixed(1)}px, 0px) scale(1, 1)`,
                      offset: 0.44,
                    },
                    {
                      opacity: 0.72,
                      transform: `${sPrefix}translate(${((midShiftX + toDx) * 0.5).toFixed(1)}px, ${(toDy * 0.5 - arcLift).toFixed(1)}px) scale(${midInvSx.toFixed(3)}, ${midInvSy.toFixed(3)})`,
                      offset: 0.72,
                    },
                    {
                      opacity: 0,
                      transform: `${sPrefix}translate(${toDx.toFixed(1)}px, ${toDy.toFixed(1)}px) scale(${invSx.toFixed(3)}, ${invSy.toFixed(3)})`,
                      offset: 1,
                    },
                  ]
                  : [
                    {
                      opacity: 1,
                      transform: `${sPrefix}translate(0px, 0px) scale(1, 1)`,
                      offset: 0,
                    },
                    {
                      opacity: 0.72,
                      transform: `${sPrefix}translate(${(toDx * 0.5).toFixed(1)}px, ${(toDy * 0.5 - arcLift).toFixed(1)}px) scale(${midInvSx.toFixed(3)}, ${midInvSy.toFixed(3)})`,
                      offset: 0.5,
                    },
                    {
                      opacity: 0,
                      transform: `${sPrefix}translate(${toDx.toFixed(1)}px, ${toDy.toFixed(1)}px) scale(${invSx.toFixed(3)}, ${invSy.toFixed(3)})`,
                      offset: 1,
                    },
                  ];

                const gAnim = ghost.animate(gKeyframes, {
                  duration: totalMorphDur,
                  easing: 'ease-in-out',
                  fill: 'both',
                });
                gAnim.onfinish = () => ghost.remove();
              }

              const startFromMidDx = dx + midShiftX;
              const nKeyframes = hasEnteringTokens
                ? [
                  {
                    opacity: 0,
                    transform: `translate(${startFromMidDx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                    offset: 0,
                  },
                  {
                    opacity: 0,
                    transform: `translate(${startFromMidDx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                    offset: 0.44,
                  },
                  {
                    opacity: 0.4,
                    transform: `translate(${(startFromMidDx * 0.5).toFixed(1)}px, ${(dy * 0.5 - arcLift).toFixed(1)}px) scale(${midSx.toFixed(3)}, ${midSy.toFixed(3)})`,
                    offset: 0.72,
                  },
                  {
                    opacity: 1,
                    transform: 'translate(0px, 0px) scale(1, 1)',
                    offset: 1,
                  },
                ]
                : [
                  {
                    opacity: 0,
                    transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                    offset: 0,
                  },
                  {
                    opacity: 0.4,
                    transform: `translate(${(dx * 0.5).toFixed(1)}px, ${(dy * 0.5 - arcLift).toFixed(1)}px) scale(${midSx.toFixed(3)}, ${midSy.toFixed(3)})`,
                    offset: 0.5,
                  },
                  {
                    opacity: 1,
                    transform: 'translate(0px, 0px) scale(1, 1)',
                    offset: 1,
                  },
                ];

              node.animate(nKeyframes, {
                duration: totalMorphDur,
                easing: 'ease-in-out',
                fill: 'both',
              });
            } else if (typeof node.animate === 'function' && sizeChanged && !isDistClone) {
              // Use non-uniform vertical scaling only for tall delimiters (brackets/parens);
              // use uniform proportional scaling for math expressions so fractions never stretch/squish!
              const isDelim = /^[()[\]{}|‖]+$/.test(nextText);
              const uScale = Math.max(0.4, Math.min(2.6, Math.sqrt(rawSx * rawSy)));
              const sx = isDelim ? Math.max(0.75, Math.min(1.35, rawSx)) : uScale;
              const sy = isDelim ? Math.max(0.25, Math.min(3.8, rawSy)) : uScale;
              const isVertRowMove = Math.abs(dy) > 30 && !hasEnteringTokens;
              node.animate(
                [
                  {
                    transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                  },
                  {
                    transform: 'translate(0px, 0px) scale(1, 1)',
                  },
                ],
                {
                  duration: isVertRowMove ? Math.round(dur * 0.8) : neighborDur,
                  delay: isVertRowMove ? Math.round(dur * 0.12) : neighborDelay,
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  fill: 'both',
                }
              );
            } else if (typeof node.animate === 'function') {
              // Distributed clones (e.g. n__1, n__2, n__3) move into their open slots FIRST (0..52%),
              // hold briefly while original n & parentheses fade out, then re-adjust with all terms (58..100%)!
              const sx = sizeChanged ? Math.max(0.4, Math.min(2.6, rawSx)) : 1;
              const sy = sizeChanged ? Math.max(0.4, Math.min(2.6, rawSy)) : 1;
              const scaleStart = sizeChanged ? ` scale(${sx.toFixed(3)}, ${sy.toFixed(3)})` : '';
              const scaleEnd = sizeChanged ? ' scale(1, 1)' : '';
              if (isDistClone) {
                if (node.closest('.m-arc')) {
                  const steps = 14;
                  const arcH = Math.min(48, Math.max(24, Math.abs(dx - distTermShiftX) * 0.28));
                  const distFrames: Keyframe[] = [];
                  for (let s = 0; s <= steps; s++) {
                    const t = s / steps;
                    const u = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
                    const cx = dx + (distTermShiftX - dx) * u;
                    const cy = dy * (1 - u) - arcH * 4 * u * (1 - u);
                    distFrames.push({
                      transform: `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)${s === 0 ? scaleStart : scaleEnd}`,
                      offset: t * 0.52,
                    });
                  }
                  distFrames.push({
                    transform: `translate(${distTermShiftX.toFixed(1)}px, 0px)${scaleEnd}`,
                    offset: 0.56,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  });
                  distFrames.push({
                    transform: `translate(0px, 0px)${scaleEnd}`,
                    offset: 1,
                  });
                  node.animate(distFrames, { duration: distTotalDur, fill: 'both' });
                } else {
                  node.animate(
                    [
                      {
                        transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)${scaleStart}`,
                        offset: 0,
                        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                      },
                      {
                        transform: `translate(${distTermShiftX.toFixed(1)}px, 0px)${scaleEnd}`,
                        offset: 0.52,
                        easing: 'linear',
                      },
                      {
                        transform: `translate(${distTermShiftX.toFixed(1)}px, 0px)${scaleEnd}`,
                        offset: 0.56,
                        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                      },
                      {
                        transform: `translate(0px, 0px)${scaleEnd}`,
                        offset: 1,
                      },
                    ],
                    {
                      duration: distTotalDur,
                      fill: 'both',
                    }
                  );
                }
              } else if (node.closest('.m-arc') && Math.abs(dx) > 3) {
                const steps = 16;
                const arcH = Math.min(54, Math.max(26, Math.abs(dx) * 0.32));
                const arcFrames: Keyframe[] = [];
                for (let s = 0; s <= steps; s++) {
                  const t = s / steps;
                  const u = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
                  const cx = dx * (1 - u);
                  const cy = dy * (1 - u) - arcH * 4 * u * (1 - u);
                  arcFrames.push({
                    transform: `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`,
                    offset: t,
                  });
                }
                node.animate(arcFrames, {
                  duration: Math.max(520, Math.min(680, neighborDur)),
                  delay: 0,
                  easing: 'linear',
                  fill: 'both',
                });
              } else {
                node.animate(
                  [
                    {
                      transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)${scaleStart}`,
                    },
                    {
                      transform: `translate(0px, 0px)${scaleEnd}`,
                    },
                  ],
                  {
                    duration: neighborDur,
                    delay: neighborDelay,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'both',
                  }
                );
              }
            } else {
              const sx = Math.max(0.4, Math.min(2.6, rawSx));
              const sy = Math.max(0.4, Math.min(2.6, rawSy));
              node.style.transition = 'none';
              node.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
              animated.push(node);
            }
          } else if (keyClass && rewrappedEnteringKeys.has(keyClass)) {
            // Rewrapped in place at identical position/text: stay solid with zero drop
          } else if (typeof node.animate === 'function') {
            if (hasSymbolMorph && !hasExitingGhosts) {
              node.animate(
                [
                  { opacity: 0, transform: 'scale(0.86)' },
                  { opacity: 1, transform: 'scale(1)' },
                ],
                {
                  duration: enterDur,
                  delay: enterDelay,
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  fill: 'both',
                }
              );
            } else {
              // Strictly vertical drop straight down from above (zero horizontal offset)
              node.animate(
                [
                  { opacity: 0, transform: 'translate(0px, -36px)' },
                  { opacity: 1, transform: 'translate(0px, 0px)' },
                ],
                {
                  duration: enterDur,
                  delay: enterDelay,
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  fill: 'both',
                }
              );
            }
          } else {
            node.style.transition = 'none';
            node.style.opacity = '0';
            node.style.transform = 'translateY(-36px)';
            entering.push(node);
          }
        });

        // Also animate KaTeX .frac-line elements so fraction bars NEVER appear statically or teleport:
        // - If all tokens inside .mfrac are entering: drop the fraction bar vertically with them.
        // - If a token inside .mfrac is surviving (e.g. \frac{\m{n__2}{n}}{\m{d2}{2}}): glide the bar in lockstep!
        const enteringSet = new Set(realEnteringNodes);
        inner.querySelectorAll<HTMLElement>('.mfrac').forEach((mfrac) => {
          const directLines = Array.from(mfrac.querySelectorAll<HTMLElement>('.frac-line')).filter(
            (line) => line.closest('.mfrac') === mfrac
          );
          if (directLines.length === 0) return;

          const allToks = Array.from(mfrac.querySelectorAll<HTMLElement>('.m-tok'));
          if (allToks.length === 0) return;
          const directToks = allToks.filter((t) => t.closest('.mfrac') === mfrac);
          const candidateToks = directToks.length > 0 ? directToks : allToks;

          if (candidateToks.every((t) => enteringSet.has(t))) {
            directLines.forEach((line) => {
              line.style.display = 'inline-block';
              if (typeof line.animate === 'function') {
                line.animate(
                  [
                    { opacity: 0, transform: 'translate(0px, -36px)' },
                    { opacity: 1, transform: 'translate(0px, 0px)' },
                  ],
                  {
                    duration: enterDur,
                    delay: enterDelay,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'both',
                  }
                );
              }
            });
          } else {
            // Find the surviving (non-distributed-clone) direct token inside this .mfrac with the
            // smallest vertical jump so a token moving across the bar never drags the bar off-axis.
            let bestDx = 0;
            let bestDy = Infinity;
            let found = false;
            candidateToks.forEach((t) => {
              const kc = Array.from(t.classList).find((c) => c.startsWith('m-tok-') && c !== 'm-tok');
              if (!kc || !firstRects.has(kc)) return;
              const f = firstRects.get(kc);
              const l = nextStageRects.get(kc);
              if (!f || !l) return;
              const dx = f.left + f.width / 2 - (l.left + l.width / 2);
              const rawDy = f.top + f.height / 2 - (l.top + l.height / 2);
              if (!found || Math.abs(rawDy) < Math.abs(bestDy)) {
                bestDx = dx;
                bestDy = rawDy;
                found = true;
              }
            });
            if (found) {
              const fracDx = bestDx;
              const fracDy = Math.abs(bestDy) < 28 ? 0 : bestDy;
              directLines.forEach((line) => {
                const curRect = line.getBoundingClientRect();
                let lineDx = fracDx;
                let lineDy = fracDy;
                let lineSx = 1;
                if (!mfrac.closest('.m-arc') && curRect.width > 1 && prevFracRects.length > 0) {
                  // Match against the previous .frac-line closest to this bar's expected previous center
                  // (curCenter + fracDx) so re-centering never accidentally matches a deleted neighbor bar!
                  const expectedPrevCenterX = curRect.left + curRect.width / 2 + fracDx;
                  let bestPrev: { left: number; top: number; width: number } | null = null;
                  let bestScore = Infinity;
                  for (const pr of prevFracRects) {
                    if (Math.abs(pr.top - curRect.top) > 36) continue;
                    const dist = Math.abs((pr.left + pr.width / 2) - expectedPrevCenterX);
                    if (dist < bestScore) {
                      bestScore = dist;
                      bestPrev = pr;
                    }
                  }
                  if (bestPrev && bestScore < 32) {
                    lineDx = (bestPrev.left + bestPrev.width / 2) - (curRect.left + curRect.width / 2);
                    lineDy = bestPrev.top - curRect.top;
                    lineSx = Math.max(0.25, Math.min(4, bestPrev.width / curRect.width));
                  }
                }
                if (Math.abs(lineDx) > 0.5 || Math.abs(lineDy) > 0.5 || Math.abs(lineSx - 1) > 0.015) {
                  line.style.display = 'inline-block';
                  line.style.transformOrigin = 'center center';
                  if (typeof line.animate === 'function') {
                    if (mfrac.closest('.m-arc') && Math.abs(fracDx) > 3) {
                      const steps = 16;
                      const arcH = Math.min(54, Math.max(26, Math.abs(fracDx) * 0.32));
                      const arcFrames: Keyframe[] = [];
                      for (let s = 0; s <= steps; s++) {
                        const t = s / steps;
                        const u = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
                        const cx = fracDx * (1 - u);
                        const cy = fracDy * (1 - u) - arcH * 4 * u * (1 - u);
                        arcFrames.push({
                          transform: `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`,
                          offset: t,
                        });
                      }
                      line.animate(arcFrames, {
                        duration: Math.max(520, Math.min(680, neighborDur)),
                        delay: 0,
                        easing: 'linear',
                        fill: 'both',
                      });
                    } else {
                      const scaleStr = Math.abs(lineSx - 1) > 0.015 ? ` scaleX(${lineSx.toFixed(3)})` : '';
                      line.animate(
                        [
                          { transform: `translate(${lineDx.toFixed(1)}px, ${lineDy.toFixed(1)}px)${scaleStr}` },
                          { transform: 'translate(0px, 0px) scaleX(1)' },
                        ],
                        {
                          duration: neighborDur,
                          delay: neighborDelay,
                          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                          fill: 'both',
                        }
                      );
                    }
                  }
                }
              });
            }
          }
        });

        // Animate KaTeX .sqrt radical signs (.hide-tail) cleanly:
        // - Newly appearing \sqrt{...} around tokens that were NOT inside \sqrt previously: fade in smoothly.
        // - Surviving \sqrt{...}: glide .hide-tail in lockstep with its surviving inner token so it never teleports.
        const prevSqrtKeys = new Set<string>();
        if (prevInnerHtml && prevInnerHtml.includes('sqrt')) {
          const tmpDiv = document.createElement('div');
          tmpDiv.innerHTML = prevInnerHtml;
          tmpDiv.querySelectorAll<HTMLElement>('.sqrt .m-tok').forEach((t) => {
            const kc = Array.from(t.classList).find((c) => c.startsWith('m-tok-') && c !== 'm-tok');
            if (kc) prevSqrtKeys.add(kc);
          });
        }
        inner.querySelectorAll<HTMLElement>('.sqrt').forEach((sqrtEl) => {
          const innerToks = Array.from(sqrtEl.querySelectorAll<HTMLElement>('.m-tok'));
          if (innerToks.length === 0) return;
          const tail = sqrtEl.querySelector<HTMLElement>('.hide-tail');
          if (!tail || typeof tail.animate !== 'function') return;

          const innerKeys = innerToks
            .map((t) => Array.from(t.classList).find((c) => c.startsWith('m-tok-') && c !== 'm-tok'))
            .filter((k): k is string => Boolean(k));
          const wasInSqrt = innerKeys.some((k) => prevSqrtKeys.has(k));

          if (!wasInSqrt) {
            tail.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: Math.max(360, enterDur),
              delay: enterDelay,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'both',
            });
          } else {
            const survivingKey = innerKeys.find((k) => firstRects.has(k) && nextStageRects.has(k));
            if (survivingKey) {
              const f = firstRects.get(survivingKey)!;
              const l = nextStageRects.get(survivingKey)!;
              const sqrtDx = f.left + f.width / 2 - (l.left + l.width / 2);
              if (Math.abs(sqrtDx) > 0.5) {
                tail.style.display = 'inline-block';
                tail.animate(
                  [
                    { transform: `translate(${sqrtDx.toFixed(1)}px, 0px)` },
                    { transform: 'translate(0px, 0px)' },
                  ],
                  {
                    duration: neighborDur,
                    delay: neighborDelay,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'both',
                  }
                );
              }
            }
          }
        });

        // Fade in newly appearing \boxed{...} borders smoothly instead of popping in abruptly
        if (!prevInnerHtml.includes('fbox')) {
          inner.querySelectorAll<HTMLElement>('.stretchy.fbox').forEach((fbox) => {
            if (typeof fbox.animate === 'function') {
              fbox.animate(
                [
                  { opacity: 0 },
                  { opacity: 1 },
                ],
                {
                  duration: Math.round(dur * 0.75),
                  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  fill: 'both',
                }
              );
            }
          });
        }

        inner.offsetHeight;

        requestAnimationFrame(() => {
          animated.forEach((node) => {
            node.style.transition = `transform ${neighborDur}ms cubic-bezier(0.22, 1, 0.36, 1) ${neighborDelay}ms, opacity ${Math.round(neighborDur * 0.78)}ms ease ${neighborDelay}ms`;
            node.style.transform = 'translate(0, 0) scale(1, 1)';
            node.style.opacity = '1';
          });
          entering.forEach((node) => {
            node.style.transition = `transform ${enterDur}ms cubic-bezier(0.22, 1, 0.36, 1) ${enterDelay}ms, opacity ${Math.round(enterDur * 0.85)}ms ease ${enterDelay}ms`;
            node.style.transform = 'translateY(0)';
            node.style.opacity = '1';
          });
        });

        const timer = window.setTimeout(() => {
          ghosts.forEach((g) => g.remove());
        }, maxAnimDur + 60);
        return () => {
          window.clearTimeout(timer);
          ghosts.forEach((g) => g.remove());
        };
      } else if (inner.querySelector('.m-hl')) {
        const hlDelay = renderState?.morphDelay ?? 0;
        if (hlDelay > 0) {
          inner.querySelectorAll<HTMLElement>('.m-hl').forEach((el) => {
            el.style.animationDelay = `${hlDelay}ms`;
          });
        }
      } else {
        inner.style.transition = 'none';
        inner.style.opacity = '0.15';
        inner.style.transform = `scale(${(eqFitScale * 0.96).toFixed(3)})`;
        inner.offsetHeight;
        requestAnimationFrame(() => {
          inner.style.transition = `opacity ${dur}ms ease, transform ${dur}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          inner.style.opacity = '1';
          inner.style.transform = eqFitScale < 1 ? `scale(${eqFitScale})` : 'scale(1)';
        });
      }
    }

    prevMorphStageRef.current = nextStage;
    prevMorphRectsRef.current = captureMorphTokenRects();
    prevFracRectsRef.current = captureFracLineRects();
    prevMorphScaleRef.current = scale;
    if (inner) prevMorphInnerHtmlRef.current = inner.innerHTML;
    prevMorphWasHiddenRef.current = isMorphHidden;
  }, [element.type, renderedHtml, renderState?.morphStage, renderState?.morphDuration, isMorphHidden]);

  useLayoutEffect(() => {
    if (element.type !== 'equation') return;
    const box = eqBoxRef.current;
    const inner = eqInnerRef.current;
    if (!box || !inner) return;

    const availW = box.clientWidth;
    const availH = box.clientHeight;
    const contentW = inner.scrollWidth;
    const contentH = inner.scrollHeight;

    if (availW > 0 && availH > 0 && contentW > 0 && contentH > 0) {
      const ratio = Math.min(1, availW / contentW, availH / contentH);
      setEqFitScale(ratio < 0.99 ? ratio : 1);
    } else {
      setEqFitScale(1);
    }
  }, [element.type, element.content, element.w, element.h, scaledFontSize, scale]);

  const flowHeightPx =
    element.type === 'vspace' || element.type === 'image' || element.type === 'widget'
      ? `${element.h * 5.4 * scale}px`
      : undefined;

  const positionStyle: React.CSSProperties = isFlowItem
    ? {
      position: 'relative',
      width: `${Math.min(100, element.w || 100)}%`,
      height: flowHeightPx,
      alignSelf:
        element.align === 'center'
          ? 'center'
          : element.align === 'right'
            ? 'flex-end'
            : 'flex-start',
      flexShrink: 0,
    }
    : {
      position: 'absolute',
      left: `${element.x}%`,
      top: `${element.y}%`,
      width: `${element.w}%`,
      height: `${element.h}%`,
    };

  return (
    <div
      key={renderState?.animKey ?? element.id}
      data-element-id={element.id}
      className={`slide-element ${isFlowItem ? 'flow-item' : 'float-item'} ${animClass} ${isSelected ? 'selected' : ''
        } ${isEditorMode ? 'editable' : ''}`}
      style={{
        ...positionStyle,
        padding:
          element.type === 'vspace'
            ? 0
            : `${6 * scale}px ${10 * scale}px`,
        backgroundColor: element.bg || 'transparent',
        color: element.color || '#0f172a',
        ...animStyle,
      }}
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
    >
      {element.type === 'vspace' && isEditorMode && scale >= 0.35 && (
        <div className="vspace-editor-guide">
          <span>\vspace{'{'}{element.h}%{'}'}</span>
        </div>
      )}
      {element.type === 'text' &&
        (isInlineEditing ? (
          <textarea
            className="inline-text-editor"
            autoFocus
            spellCheck={false}
            value={element.content}
            style={{
              fontSize: `${scaledFontSize}px`,
              textAlign: element.align || 'left',
              fontWeight: element.bold ? 700 : 400,
              fontStyle: element.italic ? 'italic' : 'normal',
              color: element.color || '#0f172a',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onInlineChange?.(e.target.value)}
            onBlur={() => onEndInlineEdit?.()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onEndInlineEdit?.();
              }
            }}
          />
        ) : (
          <div
            ref={textBodyRef}
            className="element-text-body"
            style={{
              fontSize: `${scaledFontSize}px`,
              textAlign: element.align || 'left',
              fontWeight: element.bold ? 700 : 400,
              fontStyle: element.italic ? 'italic' : 'normal',
            }}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        ))}

      {element.type === 'equation' && (
        <div
          ref={eqBoxRef}
          className={`element-equation-body ${element.content.includes('\\morphstep') ? 'is-morph-eq' : ''
            }`}
          style={{
            fontSize: `${scaledFontSize}px`,
            minHeight: element.content.includes('\\morphstep')
              ? `${Math.round(scaledFontSize * 4.2)}px`
              : undefined,
            justifyContent:
              element.align === 'left'
                ? 'flex-start'
                : element.align === 'right'
                  ? 'flex-end'
                  : 'center',
          }}
        >
          <div
            ref={eqInnerRef}
            className="element-equation-inner"
            style={{
              transform: eqFitScale < 1 ? `scale(${eqFitScale})` : undefined,
              transformOrigin:
                element.align === 'left'
                  ? 'left center'
                  : element.align === 'right'
                    ? 'right center'
                    : 'center center',
            }}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        </div>
      )}

      {element.type === 'image' && (
        <div
          className="element-image-body"
          style={{ gap: `${Math.max(1, 6 * scale)}px` }}
        >
          {element.content.trim() ? (
            <img
              src={resolveAssetUrl(element.content)}
              alt={element.caption || element.id}
              draggable={false}
              style={{ objectFit: element.fit || 'contain' }}
            />
          ) : (
            <div className="element-image-placeholder">Set image path or upload</div>
          )}
          {element.caption && (
            <div
              className="element-image-caption"
              style={{ fontSize: `${14 * scale}px` }}
            >
              {element.caption}
            </div>
          )}
        </div>
      )}

      {element.type === 'widget' && (
        <div
          className="element-widget-body"
          onClick={(e) => e.stopPropagation()}
        >
          {scale < 0.35 ? (
            <div className="widget-thumb-placeholder">
              <span>Interactive Widget</span>
              <small>{element.content.trim().replace(/^widget\//, '').replace(/\.html$/, '')}</small>
            </div>
          ) : (
            <iframe
              key={`${element.id}-${element.content}`}
              className="widget-iframe"
              src={resolveWidgetUrl(element.content)}
              title={element.id}
              onMouseDown={(e) => e.stopPropagation()}
              onLoad={(e) => {
                try {
                  e.currentTarget.contentWindow?.addEventListener('contextmenu', (evt) => {
                    evt.preventDefault();
                  });
                } catch {
                  // ignore cross-origin iframes
                }
              }}
            />
          )}
        </div>
      )}

      {isEditorMode && animationBadges.length > 0 && (
        <div className="anim-badge-group" title="Animation click steps">
          {animationBadges.map((stepNum, idx) => (
            <span key={`${stepNum}-${idx}`} className="anim-badge">
              {stepNum}
            </span>
          ))}
        </div>
      )}

      {isEditorMode && isSelected && !isFlowItem && onResizeMouseDown && (
        <>
          {RESIZE_HANDLES.map((handle) => (
            <div
              key={handle}
              className={`resize-handle handle-${handle}`}
              onMouseDown={(e) => {
                e.stopPropagation();
                onResizeMouseDown(e, handle);
              }}
            />
          ))}
        </>
      )}
    </div>
  );
};

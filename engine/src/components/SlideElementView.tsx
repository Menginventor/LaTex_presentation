import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SlideElement } from '../parser/types';
import type { ElementRenderState } from '../engine/animationEngine';
import { renderEquationHtml, renderRichTextHtml } from '../utils/latexRender';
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
      return renderRichTextHtml(element.content, {
        morphStage: renderState?.morphStage,
      });
    }
    return '';
  }, [
    element.type,
    element.content,
    renderState?.revealedLines,
    renderState?.enteringLine,
    renderState?.morphStage,
  ]);

  const isVisible = renderState ? renderState.visible : true;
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
    } else {
      animStyle.opacity = 0;
      animStyle.pointerEvents = 'none';
    }
  } else {
    animStyle.opacity = 1;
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
    isTopLevel: boolean;
  };

  const eqBoxRef = useRef<HTMLDivElement>(null);
  const eqInnerRef = useRef<HTMLDivElement>(null);
  const textBodyRef = useRef<HTMLDivElement>(null);
  const [eqFitScale, setEqFitScale] = useState(1);
  const prevMorphStageRef = useRef<number | undefined>(renderState?.morphStage);
  const prevMorphRectsRef = useRef<Map<string, MorphTokenSnapshot>>(new Map());
  const prevMorphScaleRef = useRef<number>(scale);

  /** Compute the true visual bounding box of a KaTeX token (including tall delimiters like \Bigg[). */
  const getVisualRect = (node: HTMLElement) => {
    const base = node.getBoundingClientRect();
    let left = base.left;
    let top = base.top;
    let right = base.right;
    let bottom = base.bottom;
    let hasVisual = base.width > 0.5 && base.height > 0.5;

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
      const r = child.getBoundingClientRect();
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
          isTopLevel: !node.parentElement?.closest('.m-tok'),
        });
      }
    });
    return map;
  };

  // Keep cached morph rects synced when stage scale, fit-scale, window size, or fullscreen changes
  useLayoutEffect(() => {
    if (element.type !== 'equation') return;
    prevMorphRectsRef.current = captureMorphTokenRects();
    prevMorphScaleRef.current = scale;
  }, [element.type, scale, eqFitScale]);

  useEffect(() => {
    if (element.type !== 'equation') return;
    const syncRects = () => {
      requestAnimationFrame(() => {
        prevMorphRectsRef.current = captureMorphTokenRects();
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
      const tokens = Array.from(inner.querySelectorAll<HTMLElement>('.m-tok'));

      if (tokens.length > 0 && firstRects.size > 0) {
        const animated: HTMLElement[] = [];
        const entering: HTMLElement[] = [];
        const ghosts: HTMLElement[] = [];
        let maxAnimDur = dur;

        const nextKeys = new Set<string>();
        let hasSymbolMorph = false;
        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          if (keyClass) {
            nextKeys.add(keyClass);
            const prevSnap = firstRects.get(keyClass);
            const nextText = (node.textContent || '').replace(/\s+/g, '');
            if (prevSnap && prevSnap.text && nextText && prevSnap.text !== nextText) {
              hasSymbolMorph = true;
            }
          }
        });

        // Spawn slide-down & fade-out ghosts for exiting tokens (e.g. E[...] replaced by CF)
        let hasExitingGhosts = false;
        if (boxEl) {
          boxEl.querySelectorAll('.m-tok-ghost').forEach((g) => g.remove());
          firstRects.forEach((prevSnap, keyClass) => {
            if (!nextKeys.has(keyClass) && prevSnap.isTopLevel) {
              hasExitingGhosts = true;
              const ghost = document.createElement('span');
              ghost.className = 'm-tok-ghost';
              ghost.style.left = `${prevSnap.relLeft.toFixed(1)}px`;
              ghost.style.top = `${prevSnap.relTop.toFixed(1)}px`;
              ghost.style.transformOrigin = 'top left';
              ghost.innerHTML = `<span class="katex"><span class="katex-html">${prevSnap.html}</span></span>`;
              boxEl.appendChild(ghost);
              ghosts.push(ghost);

              const sPrefix = prevSnap.fitScale < 0.99 ? `scale(${prevSnap.fitScale}) ` : '';
              const exitDur = Math.round(dur * 0.72);
              if (typeof ghost.animate === 'function') {
                const anim = ghost.animate(
                  [
                    { opacity: 1, transform: `${sPrefix}translateY(0px)` },
                    { opacity: 0, transform: `${sPrefix}translateY(28px)` },
                  ],
                  {
                    duration: exitDur,
                    easing: 'cubic-bezier(0.4, 0, 1, 1)',
                    fill: 'forwards',
                  }
                );
                anim.onfinish = () => ghost.remove();
              } else {
                ghost.remove();
              }
            }
          });
        }

        const hasEnteringTokens = tokens.some((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          return !keyClass || !firstRects.has(keyClass);
        });

        // Find leftmost entering token (e.g. left bracket) for 2-phase symbol-morph mid-shift
        let leftmostEnteringLeft: number | null = null;
        if (hasSymbolMorph && hasEnteringTokens) {
          tokens.forEach((node) => {
            const keyClass = Array.from(node.classList).find(
              (c) => c.startsWith('m-tok-') && c !== 'm-tok'
            );
            if (!keyClass || !firstRects.has(keyClass)) {
              const r = getVisualRect(node);
              if (leftmostEnteringLeft === null || r.left < leftmostEnteringLeft) {
                leftmostEnteringLeft = r.left;
              }
            }
          });
        }

        const enterDelay = hasExitingGhosts ? Math.round(dur * 0.12) : 0;
        const enterDur =
          hasSymbolMorph && !hasExitingGhosts
            ? Math.round(dur * 0.45)
            : Math.round(dur * 0.85);
        maxAnimDur = Math.max(maxAnimDur, enterDelay + enterDur);

        tokens.forEach((node) => {
          const keyClass = Array.from(node.classList).find(
            (c) => c.startsWith('m-tok-') && c !== 'm-tok'
          );
          const firstRect = keyClass ? firstRects.get(keyClass) : undefined;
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
            const dy =
              firstRect.top + firstRect.height / 2 - (lastRect.top + lastRect.height / 2);
            const rawSx = lastRect.width > 0.5 ? firstRect.width / lastRect.width : 1;
            const rawSy = lastRect.height > 0.5 ? firstRect.height / lastRect.height : 1;
            const nextText = (node.textContent || '').replace(/\s+/g, '');
            const textChanged = Boolean(firstRect.text && nextText && firstRect.text !== nextText);
            const sizeChanged = Math.abs(rawSy - 1) > 0.14 || Math.abs(rawSx - 1) > 0.18;

            if (typeof node.animate === 'function' && textChanged) {
              // 2-Phase Symbol Morph (e.g. \prod_{k=1}^n -> exponent n):
              // Phase 1 (0..0.44): Brackets appear while \prod shifts neatly beside the bracket (mid-transition).
              // Phase 2 (0.44..1.0): \prod arcs over the brackets and morphs into the exponent n.
              const totalMorphDur = hasEnteringTokens ? Math.round(dur * 1.65) : Math.round(dur * 1.05);
              maxAnimDur = Math.max(maxAnimDur, totalMorphDur);

              const sx = Math.max(0.35, Math.min(3.2, rawSx));
              const sy = Math.max(0.35, Math.min(3.2, rawSy));
              const midSx = (sx + 1) / 2;
              const midSy = (sy + 1) / 2;
              const arcLift = Math.min(32, Math.max(16, Math.abs(dx) * 0.14));

              // Mid-transition shift so \prod shifts with the appearing bracket before launching
              const rawMidShiftX =
                hasEnteringTokens && leftmostEnteringLeft !== null
                  ? leftmostEnteringLeft - 8 - (firstRect.left + firstRect.width)
                  : 0;
              const midShiftX = Math.max(-70, Math.min(70, rawMidShiftX));

              const toDx = -dx;
              const toDy = -dy;

              // Cross-fade ghost of old symbol (\prod_{k=1}^n)
              if (boxEl) {
                const ghost = document.createElement('span');
                ghost.className = 'm-tok-ghost';
                ghost.style.left = `${firstRect.relLeft.toFixed(1)}px`;
                ghost.style.top = `${firstRect.relTop.toFixed(1)}px`;
                const gOriginX = firstRect.left + firstRect.width / 2 - firstRect.boxLeft;
                const gOriginY = firstRect.top + firstRect.height / 2 - firstRect.boxTop;
                ghost.style.transformOrigin = `${gOriginX.toFixed(1)}px ${gOriginY.toFixed(1)}px`;
                ghost.innerHTML = `<span class="katex"><span class="katex-html">${firstRect.html}</span></span>`;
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

              // Target symbol (exponent n): stays hidden during Phase 1, then materializes along the Phase 2 arc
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
            } else if (typeof node.animate === 'function' && sizeChanged) {
              // Keep horizontal stroke width gentle while letting vertical height morph smoothly from old to new size
              const sx = Math.max(0.75, Math.min(1.35, rawSx));
              const sy = Math.max(0.25, Math.min(3.8, rawSy));
              const scaleDur = Math.round(dur * 1.35);
              maxAnimDur = Math.max(maxAnimDur, scaleDur);

              const isShrinking = sy > 1;
              const keyframes = isShrinking
                ? [
                    {
                      transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                      offset: 0,
                    },
                    {
                      transform: `translate(${(dx * 0.72).toFixed(1)}px, ${(dy * 0.72).toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                      offset: 0.2,
                    },
                    {
                      transform: 'translate(0px, 0px) scale(1, 1)',
                      offset: 1,
                    },
                  ]
                : [
                    {
                      transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
                      offset: 0,
                    },
                    {
                      transform: 'translate(0px, 0px) scale(1, 1)',
                      offset: 1,
                    },
                  ];

              node.animate(keyframes, {
                duration: scaleDur,
                easing: 'cubic-bezier(0.35, 0, 0.2, 1)',
                fill: 'none',
              });
            } else {
              const sx = Math.max(0.4, Math.min(2.6, rawSx));
              const sy = Math.max(0.4, Math.min(2.6, rawSy));
              node.style.transition = 'none';
              node.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
              animated.push(node);
            }
          } else if (typeof node.animate === 'function') {
            // Entering token:
            // - With symbol morph (Step 3 brackets): fade+scale in cleanly first during Phase 1.
            // - Otherwise (Step 2 CF substitution): pure vertical drop straight down from above (zero horizontal drift).
            const enterKeyframes =
              hasSymbolMorph && !hasExitingGhosts
                ? [
                    { opacity: 0, transform: 'scale(0.86)' },
                    { opacity: 1, transform: 'scale(1)' },
                  ]
                : [
                    { opacity: 0, transform: 'translate(0px, -36px)' },
                    { opacity: 1, transform: 'translate(0px, 0px)' },
                  ];
            node.animate(enterKeyframes, {
              duration: enterDur,
              delay: enterDelay,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'both',
            });
          } else {
            node.style.transition = 'none';
            node.style.opacity = '0';
            node.style.transform = 'translateY(-36px)';
            entering.push(node);
          }
        });

        inner.offsetHeight;

        const glideDur =
          hasSymbolMorph && !hasExitingGhosts ? Math.round(dur * 0.55) : dur;

        requestAnimationFrame(() => {
          animated.forEach((node) => {
            node.style.transition = `transform ${glideDur}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(glideDur * 0.78)}ms ease`;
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
          prevMorphRectsRef.current = captureMorphTokenRects();
          prevMorphScaleRef.current = scale;
        }, maxAnimDur + 60);
        prevMorphStageRef.current = nextStage;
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
    prevMorphScaleRef.current = scale;
  }, [element.type, renderedHtml, renderState?.morphStage, renderState?.morphDuration]);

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
      className={`slide-element ${isFlowItem ? 'flow-item' : 'float-item'} ${animClass} ${
        isSelected ? 'selected' : ''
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
          className="element-equation-body"
          style={{
            fontSize: `${scaledFontSize}px`,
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
              className="widget-iframe"
              src={resolveWidgetUrl(element.content)}
              title={element.id}
              onMouseDown={(e) => e.stopPropagation()}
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

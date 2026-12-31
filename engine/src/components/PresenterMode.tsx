import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, RotateCcw, X } from 'lucide-react';
import type { PresentationDeck } from '../parser/types';
import {
  buildAnimationSchedule,
  computeSlideElementStates,
  getAutoContinueDelay,
  getPrevManualStep,
  getSlideLineCounts,
} from '../engine/animationEngine';
import { SlideStageContent } from './SlideStageContent';

interface PresenterModeProps {
  deck: PresentationDeck;
  initialSlideIndex: number;
  onExit: (lastSlideIndex: number) => void;
}

const REFERENCE_WIDTH = 960;

export const PresenterMode: React.FC<PresenterModeProps> = ({
  deck,
  initialSlideIndex,
  onExit,
}) => {
  // Only present enabled slides (fallback to all slides if every slide is disabled)
  const enabledIndices = React.useMemo(() => {
    const active = deck.slides
      .map((s, i) => (!s.disabled ? i : -1))
      .filter((i) => i !== -1);
    return active.length > 0 ? active : deck.slides.map((_, i) => i);
  }, [deck.slides]);

  const initialPos = React.useMemo(() => {
    const exactOrAfter = enabledIndices.findIndex((idx) => idx >= initialSlideIndex);
    return exactOrAfter !== -1 ? exactOrAfter : enabledIndices.length - 1;
  }, [enabledIndices, initialSlideIndex]);

  const [pos, setPos] = useState(initialPos);
  const slideIndex = enabledIndices[pos] ?? enabledIndices[0] ?? 0;
  const slideIndexRef = useRef(slideIndex);
  slideIndexRef.current = slideIndex;
  const [step, setStep] = useState(0);
  const [playTransition, setPlayTransition] = useState(false);
  const [scale, setScale] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const wasFullscreenRef = useRef(Boolean(document.fullscreenElement));
  const manualFsToggleRef = useRef(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const exitPresenter = useCallback(() => {
    if (document.fullscreenElement) {
      manualFsToggleRef.current = true;
      document.exitFullscreen().catch(() => {});
    }
    onExit(slideIndexRef.current);
  }, [onExit]);

  const slide = deck.slides[slideIndex] || deck.slides[0];
  const lineCounts = React.useMemo(() => getSlideLineCounts(slide.elements), [slide.elements]);
  const { totalSteps } = buildAnimationSchedule(slide.animations, lineCounts);

  const next = useCallback(() => {
    if (step < totalSteps) {
      setStep((s) => s + 1);
      setPlayTransition(true);
    } else if (pos < enabledIndices.length - 1) {
      setPos((p) => p + 1);
      setStep(0);
      setPlayTransition(false);
    }
  }, [step, totalSteps, pos, enabledIndices.length]);

  const prev = useCallback(() => {
    if (step > 0) {
      setStep(getPrevManualStep(slide.animations, step, lineCounts));
      setPlayTransition(false);
    } else if (pos > 0) {
      const prevSlide = deck.slides[enabledIndices[pos - 1]];
      const prevCounts = getSlideLineCounts(prevSlide.elements);
      const prevTotal = buildAnimationSchedule(prevSlide.animations, prevCounts).totalSteps;
      setPos((p) => p - 1);
      setStep(prevTotal);
      setPlayTransition(false);
    }
  }, [step, pos, enabledIndices, deck.slides, slide.animations, lineCounts]);

  const restartSlide = useCallback(() => {
    setStep(0);
    setPlayTransition(false);
  }, []);

  // Automatically continue after \morphauto stages finish animating
  useEffect(() => {
    if (!playTransition || step <= 0) return;
    const autoDelay = getAutoContinueDelay(slide.animations, step, lineCounts);
    if (autoDelay === null) return;
    const timer = window.setTimeout(() => {
      setStep((s) => (s < totalSteps ? s + 1 : s));
      setPlayTransition(true);
    }, autoDelay);
    return () => window.clearTimeout(timer);
  }, [slide.animations, step, lineCounts, playTransition, totalSteps]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitPresenter();
      } else if (e.key === 'r' || e.key === 'R') {
        if (totalSteps > 0) {
          e.preventDefault();
          restartSlide();
        }
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'PageDown'
      ) {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        prev();
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'presenter-key') {
        const key = String(e.data.key || '');
        if (key === 'Escape') {
          exitPresenter();
        } else if (
          key === 'ArrowRight' ||
          key === 'ArrowDown' ||
          key === ' ' ||
          key === 'PageDown'
        ) {
          next();
        } else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') {
          prev();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('message', onMessage);
    };
  }, [next, prev, exitPresenter, restartSlide, totalSteps]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) setScale(w / REFERENCE_WIDTH);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const nowFs = Boolean(document.fullscreenElement);
      setIsFullscreen(nowFs);
      if (wasFullscreenRef.current && !nowFs && !manualFsToggleRef.current) {
        onExit(slideIndexRef.current);
      }
      wasFullscreenRef.current = nowFs;
      manualFsToggleRef.current = false;
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [onExit]);

  const toggleFullscreen = () => {
    manualFsToggleRef.current = true;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const elementStates = computeSlideElementStates(
    slide.elements.map((e) => e.id),
    slide.animations,
    step,
    playTransition,
    lineCounts
  );

  const hasMorph = slide.animations.some((a) => a.effect === 'morph');

  return (
    <div ref={containerRef} className="presenter-overlay" onClick={next}>
      <div
        ref={stageRef}
        className="presenter-stage"
        style={{ backgroundColor: slide.bg }}
      >
        <SlideStageContent
          slide={slide}
          scale={scale}
          slideNumber={pos + 1}
          totalSlides={enabledIndices.length}
          elementStates={elementStates}
          isEditorMode={false}
        />

        {hasMorph && step > 0 && (
          <button
            className="morph-restart-pill"
            onClick={(e) => {
              e.stopPropagation();
              restartSlide();
            }}
            title="Reset Action Equation to beginning (Press R)"
          >
            <RotateCcw size={13} />
            <span>Restart ({step}/{totalSteps})</span>
          </button>
        )}
      </div>

      <div className="presenter-hud" onClick={(e) => e.stopPropagation()}>
        <button className="hud-btn" onClick={prev} title="Previous (Left Arrow)">
          <ChevronLeft size={16} />
        </button>

        <button className="hud-btn" onClick={next} title="Next (Space / Right Arrow)">
          <ChevronRight size={16} />
        </button>

        {totalSteps > 0 && (
          <>
            <div className="hud-divider" />
            <button
              className="hud-btn hud-btn-label"
              onClick={restartSlide}
              disabled={step === 0}
              title={`Reset to beginning (${step}/${totalSteps}) — Press R`}
            >
              <RotateCcw size={14} />
              <span>Restart</span>
            </button>
          </>
        )}

        <div className="hud-divider" />

        <button className="hud-btn" onClick={toggleFullscreen} title="Toggle Fullscreen">
          {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>

        <button className="hud-btn" onClick={exitPresenter} title="Exit Presenter (Esc)">
          <X size={15} />
        </button>
      </div>
    </div>
  );
};

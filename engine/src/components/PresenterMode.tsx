import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, X } from 'lucide-react';
import type { PresentationDeck } from '../parser/types';
import {
  buildAnimationSchedule,
  computeSlideElementStates,
} from '../engine/animationEngine';
import { SlideElementView } from './SlideElementView';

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
  const [slideIndex, setSlideIndex] = useState(initialSlideIndex);
  const slideIndexRef = useRef(initialSlideIndex);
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
  const { totalSteps } = buildAnimationSchedule(slide.animations);

  const next = useCallback(() => {
    if (step < totalSteps) {
      setStep((s) => s + 1);
      setPlayTransition(true);
    } else if (slideIndex < deck.slides.length - 1) {
      setSlideIndex((i) => i + 1);
      setStep(0);
      setPlayTransition(false);
    }
  }, [step, totalSteps, slideIndex, deck.slides.length]);

  const prev = useCallback(() => {
    if (step > 0) {
      setStep((s) => s - 1);
      setPlayTransition(false);
    } else if (slideIndex > 0) {
      const prevSlide = deck.slides[slideIndex - 1];
      const prevTotal = buildAnimationSchedule(prevSlide.animations).totalSteps;
      setSlideIndex((i) => i - 1);
      setStep(prevTotal);
      setPlayTransition(false);
    }
  }, [step, slideIndex, deck.slides]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitPresenter();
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
  }, [next, prev, exitPresenter]);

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
    playTransition
  );

  return (
    <div ref={containerRef} className="presenter-overlay" onClick={next}>
      <div
        ref={stageRef}
        className="presenter-stage"
        style={{ backgroundColor: slide.bg }}
      >
        {slide.elements.map((el) => (
          <SlideElementView
            key={el.id}
            element={el}
            scale={scale}
            renderState={elementStates[el.id]}
            isEditorMode={false}
          />
        ))}
      </div>

      <div className="presenter-hud" onClick={(e) => e.stopPropagation()}>
        <button className="hud-btn" onClick={prev} title="Previous (Left Arrow)">
          <ChevronLeft size={16} />
        </button>

        <button className="hud-btn" onClick={next} title="Next (Space / Right Arrow)">
          <ChevronRight size={16} />
        </button>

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

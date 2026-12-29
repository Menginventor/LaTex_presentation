import React, { useEffect, useRef, useState } from 'react';
import type { Slide, SlideElement } from '../parser/types';
import {
  buildAnimationSchedule,
  computeSlideElementStates,
} from '../engine/animationEngine';
import { SlideElementView } from './SlideElementView';

interface SlideCanvasProps {
  slide: Slide;
  selectedElementId: string | null;
  onSelectElement: (id: string | null) => void;
  onUpdateElement: (id: string, patch: Partial<SlideElement>) => void;
  /** Previewing animation step (null = show all elements normally in edit mode) */
  previewStep: number | null;
  playTransition: boolean;
}

const REFERENCE_WIDTH = 960;

export const SlideCanvas: React.FC<SlideCanvasProps> = ({
  slide,
  selectedElementId,
  onSelectElement,
  onUpdateElement,
  previewStep,
  playTransition,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = entry.contentRect.width;
        if (width > 0) setScale(width / REFERENCE_WIDTH);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { scheduled } = buildAnimationSchedule(slide.animations);

  const elementStates =
    previewStep !== null
      ? computeSlideElementStates(
          slide.elements.map((e) => e.id),
          slide.animations,
          previewStep,
          playTransition
        )
      : undefined;

  const startDrag = (e: React.MouseEvent, element: SlideElement) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectElement(element.id);

    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = element.x;
    const origY = element.y;

    const onMove = (moveEvt: MouseEvent) => {
      const dxPct = ((moveEvt.clientX - startX) / rect.width) * 100;
      const dyPct = ((moveEvt.clientY - startY) / rect.height) * 100;
      const nextX = Math.max(-20, Math.min(95, Math.round((origX + dxPct) * 2) / 2));
      const nextY = Math.max(-20, Math.min(95, Math.round((origY + dyPct) * 2) / 2));
      onUpdateElement(element.id, { x: nextX, y: nextY });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResize = (e: React.MouseEvent, element: SlideElement, handle: string) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const { x: origX, y: origY, w: origW, h: origH } = element;

    const onMove = (moveEvt: MouseEvent) => {
      const dxPct = ((moveEvt.clientX - startX) / rect.width) * 100;
      const dyPct = ((moveEvt.clientY - startY) / rect.height) * 100;

      let x = origX;
      let y = origY;
      let w = origW;
      let h = origH;

      if (handle.includes('e')) w = Math.max(6, origW + dxPct);
      if (handle.includes('s')) h = Math.max(6, origH + dyPct);
      if (handle.includes('w')) {
        const nextW = Math.max(6, origW - dxPct);
        x = origX + (origW - nextW);
        w = nextW;
      }
      if (handle.includes('n')) {
        const nextH = Math.max(6, origH - dyPct);
        y = origY + (origH - nextH);
        h = nextH;
      }

      onUpdateElement(element.id, {
        x: Math.round(x * 2) / 2,
        y: Math.round(y * 2) / 2,
        w: Math.round(w * 2) / 2,
        h: Math.round(h * 2) / 2,
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="canvas-viewport" onMouseDown={() => onSelectElement(null)}>
      <div
        ref={stageRef}
        className="slide-stage"
        style={{ backgroundColor: slide.bg }}
      >
        {slide.elements.map((el) => {
          const badges = scheduled
            .filter((a) => a.targetId === el.id)
            .map((a) => a.clickStep);

          return (
            <SlideElementView
              key={el.id}
              element={el}
              scale={scale}
              renderState={elementStates?.[el.id]}
              isEditorMode={true}
              isSelected={selectedElementId === el.id}
              animationBadges={badges}
              onMouseDown={(e) => startDrag(e, el)}
              onResizeMouseDown={(e, handle) => startResize(e, el, handle)}
            />
          );
        })}
      </div>
    </div>
  );
};

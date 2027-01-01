import React, { useEffect, useRef, useState } from 'react';
import type { Slide, SlideElement } from '../parser/types';
import {
  buildAnimationSchedule,
  computeSlideElementStates,
  getSlideLineCounts,
} from '../engine/animationEngine';
import { SlideStageContent } from './SlideStageContent';

interface SlideCanvasProps {
  slide: Slide;
  slideNumber?: number;
  totalSlides?: number;
  selectedElementId: string | null;
  onSelectElement: (id: string | null) => void;
  onUpdateElement: (id: string, patch: Partial<SlideElement>) => void;
  onOpenEquationModal: (id: string) => void;
  /** Previewing animation step (null = show all elements normally in edit mode) */
  previewStep: number | null;
  playTransition: boolean;
}

const REFERENCE_WIDTH = 960;

export const SlideCanvas: React.FC<SlideCanvasProps> = ({
  slide,
  slideNumber,
  totalSlides,
  selectedElementId,
  onSelectElement,
  onUpdateElement,
  onOpenEquationModal,
  previewStep,
  playTransition,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  useEffect(() => {
    setEditingTextId(null);
  }, [slide.id]);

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

  const lineCounts = getSlideLineCounts(slide.elements);
  const { scheduled } = buildAnimationSchedule(slide.animations, lineCounts);

  const elementStates =
    previewStep !== null
      ? computeSlideElementStates(
          slide.elements.map((e) => e.id),
          slide.animations,
          previewStep,
          playTransition,
          lineCounts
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
    <div
      className="canvas-viewport"
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        setEditingTextId(null);
        onSelectElement(null);
      }}
    >
      <div
        ref={stageRef}
        className="slide-stage"
        data-slide-canvas="true"
        style={{ backgroundColor: slide.bg }}
      >
        <SlideStageContent
          slide={slide}
          scale={scale}
          slideNumber={slideNumber}
          totalSlides={totalSlides}
          elementStates={elementStates}
          scheduledAnimations={scheduled}
          isEditorMode={true}
          selectedElementId={selectedElementId}
          editingTextId={editingTextId}
          onElementMouseDown={(e, el, isFlowItem) => {
            if (editingTextId === el.id) return;
            if (editingTextId) setEditingTextId(null);
            if (isFlowItem) {
              e.stopPropagation();
              onSelectElement(el.id);
            } else {
              startDrag(e, el);
            }
          }}
          onElementDoubleClick={(e, el) => {
            e.stopPropagation();
            onSelectElement(el.id);
            if (el.type === 'text') {
              setEditingTextId(el.id);
            } else if (el.type === 'equation') {
              setEditingTextId(null);
              onOpenEquationModal(el.id);
            }
          }}
          onResizeMouseDown={(e, el, handle) => startResize(e, el, handle)}
          onInlineTextChange={(id, content) => onUpdateElement(id, { content })}
          onEndInlineEdit={() => setEditingTextId(null)}
        />
      </div>
    </div>
  );
};

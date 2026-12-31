import React from 'react';
import type { Slide, SlideElement } from '../parser/types';
import { findSlideTitleElement } from '../parser/slideTitle';
import type { ElementRenderState, ScheduledAnimation } from '../engine/animationEngine';
import { SlideElementView } from './SlideElementView';

interface SlideStageContentProps {
  slide: Slide;
  scale: number;
  slideNumber?: number;
  totalSlides?: number;
  elementStates?: Record<string, ElementRenderState>;
  scheduledAnimations?: ScheduledAnimation[];
  isEditorMode?: boolean;
  selectedElementId?: string | null;
  editingTextId?: string | null;
  onElementMouseDown?: (e: React.MouseEvent, el: SlideElement, isFlowItem: boolean) => void;
  onElementDoubleClick?: (e: React.MouseEvent, el: SlideElement) => void;
  onResizeMouseDown?: (e: React.MouseEvent, el: SlideElement, handle: string) => void;
  onInlineTextChange?: (id: string, content: string) => void;
  onEndInlineEdit?: () => void;
}

type FlowChunk =
  | { kind: 'single'; element: SlideElement }
  | {
      kind: 'columns';
      groupId: string;
      gap: number;
      columns: { colIndex: number; width?: number; elements: SlideElement[] }[];
    };

function buildFlowChunks(flowElements: SlideElement[]): FlowChunk[] {
  const chunks: FlowChunk[] = [];
  let i = 0;

  while (i < flowElements.length) {
    const el = flowElements[i];
    if (el.colGroup) {
      const groupId = el.colGroup;
      const gap = el.colGap ?? 3;
      const grouped: SlideElement[] = [];
      while (i < flowElements.length && flowElements[i].colGroup === groupId) {
        grouped.push(flowElements[i]);
        i++;
      }

      const colMap = new Map<number, SlideElement[]>();
      for (const ge of grouped) {
        const ci = ge.colIndex ?? 0;
        if (!colMap.has(ci)) colMap.set(ci, []);
        colMap.get(ci)!.push(ge);
      }

      const columns = [...colMap.keys()]
        .sort((a, b) => a - b)
        .map((ci) => {
          const els = colMap.get(ci)!;
          return {
            colIndex: ci,
            width: els[0]?.colWidth,
            elements: els,
          };
        });

      chunks.push({ kind: 'columns', groupId, gap, columns });
    } else {
      chunks.push({ kind: 'single', element: el });
      i++;
    }
  }

  return chunks;
}

export const SlideStageContent: React.FC<SlideStageContentProps> = ({
  slide,
  scale,
  slideNumber,
  totalSlides,
  elementStates,
  scheduledAnimations = [],
  isEditorMode = false,
  selectedElementId = null,
  editingTextId = null,
  onElementMouseDown,
  onElementDoubleClick,
  onResizeMouseDown,
  onInlineTextChange,
  onEndInlineEdit,
}) => {
  const isFlowSlide = slide.layout === 'flow';
  const marginPct = slide.margin ?? 6;

  const flowElements = isFlowSlide ? slide.elements.filter((el) => !el.float) : [];
  const floatElements = isFlowSlide ? slide.elements.filter((el) => Boolean(el.float)) : slide.elements;

  const flowChunks = isFlowSlide ? buildFlowChunks(flowElements) : [];
  const titleElId =
    !slide.kind || slide.kind === 'normal' ? findSlideTitleElement(slide.elements)?.id : undefined;

  const renderEl = (el: SlideElement, isFlowItem: boolean) => {
    const badges = scheduledAnimations
      .filter((a) => a.targetId === el.id)
      .map((a) => a.clickStep);

    return (
      <SlideElementView
        key={el.id}
        element={el}
        scale={scale}
        renderState={elementStates?.[el.id]}
        autoNumberPrefix={el.id === titleElId ? slide.autoNumber : undefined}
        isEditorMode={isEditorMode}
        isFlowItem={isFlowItem}
        isSelected={selectedElementId === el.id}
        isInlineEditing={editingTextId === el.id}
        animationBadges={badges}
        onMouseDown={onElementMouseDown ? (e) => onElementMouseDown(e, el, isFlowItem) : undefined}
        onDoubleClick={onElementDoubleClick ? (e) => onElementDoubleClick(e, el) : undefined}
        onResizeMouseDown={
          !isFlowItem && onResizeMouseDown
            ? (e, handle) => onResizeMouseDown(e, el, handle)
            : undefined
        }
        onInlineChange={onInlineTextChange ? (val) => onInlineTextChange(el.id, val) : undefined}
        onEndInlineEdit={onEndInlineEdit}
      />
    );
  };

  return (
    <>
      {isFlowSlide && (
        <div
          className={`slide-flow-container ${isEditorMode && scale >= 0.35 ? 'show-margin-guide' : ''}`}
          style={{
            padding: `${marginPct * 5.4 * scale}px ${marginPct * 9.6 * scale}px`,
            gap: `${10 * scale}px`,
          }}
        >
          {flowChunks.map((chunk) => {
            if (chunk.kind === 'single') {
              return renderEl(chunk.element, true);
            }
            return (
              <div
                key={chunk.groupId}
                className="slide-columns-row"
                style={{ gap: `${chunk.gap * 9.6 * scale}px` }}
              >
                {chunk.columns.map((col) => (
                  <div
                    key={`${chunk.groupId}-c${col.colIndex}`}
                    className="slide-column"
                    style={{
                      flex: col.width ? `0 0 ${col.width}%` : '1 1 0',
                      gap: `${8 * scale}px`,
                    }}
                  >
                    {col.elements.map((ce) => renderEl(ce, true))}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {floatElements.map((el) => renderEl(el, false))}

      {slideNumber !== undefined &&
        totalSlides !== undefined &&
        slideNumber > 1 &&
        scale >= 0.35 && (
          <div
            className="slide-page-number"
            style={{
              fontSize: `${12 * scale}px`,
              bottom: `${10 * scale}px`,
              right: `${16 * scale}px`,
              color:
                slide.bg.toLowerCase() === '#ffffff' || slide.bg.toLowerCase() === '#f8fafc'
                  ? '#64748b'
                  : '#94a3b8',
            }}
          >
            {slideNumber} / {totalSlides}
          </div>
        )}
    </>
  );
};

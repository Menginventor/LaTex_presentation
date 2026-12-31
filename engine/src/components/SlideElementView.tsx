import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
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
      const reveal =
        renderState?.revealedLines !== undefined
          ? { revealedLines: renderState.revealedLines, enteringLine: renderState.enteringLine }
          : undefined;
      return renderEquationHtml(element.content, reveal);
    }
    if (element.type === 'text') {
      return renderRichTextHtml(element.content);
    }
    return '';
  }, [element.type, element.content, renderState?.revealedLines, renderState?.enteringLine]);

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

  const eqBoxRef = useRef<HTMLDivElement>(null);
  const eqInnerRef = useRef<HTMLDivElement>(null);
  const [eqFitScale, setEqFitScale] = useState(1);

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

import React, { useEffect, useRef, useState } from 'react';
import { Copy, Plus, Trash2, ArrowUp, ArrowDown, Eye, EyeOff } from 'lucide-react';
import type { Slide } from '../parser/types';
import { SlideStageContent } from './SlideStageContent';

interface SlideSidebarProps {
  slides: Slide[];
  activeSlideIndex: number;
  hidden?: boolean;
  onSelectSlide: (index: number) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onMoveSlide: (index: number, direction: -1 | 1) => void;
  onToggleDisableSlide: (index: number) => void;
}

export const SlideSidebar: React.FC<SlideSidebarProps> = React.memo(({
  slides,
  activeSlideIndex,
  hidden = false,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onMoveSlide,
  onToggleDisableSlide,
}) => {
  const enabledCount = slides.filter((s) => !s.disabled).length;
  const listRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const hasCenteredOnceRef = useRef(false);

  // Paint the sidebar shell & slide list FIRST, then load visible thumbnails on the next frame
  const [contentReady, setContentReady] = useState(false);
  const [visibleIds, setVisibleIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (hidden) {
      setContentReady(false);
      return;
    }
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setContentReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [hidden]);

  // Only render heavy <SlideStageContent> thumbnails for cards in/near the visible scroll viewport
  useEffect(() => {
    if (hidden || !contentReady) return;
    const root = listRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') {
      setVisibleIds(new Set(slides.map((s) => s.id)));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.slideId;
            if (!id) continue;
            if (entry.isIntersecting) {
              if (!next.has(id)) {
                next.add(id);
                changed = true;
              }
            } else if (next.has(id)) {
              next.delete(id);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root, rootMargin: '160px 0px', threshold: 0.01 }
    );

    slideRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [hidden, contentReady, slides]);

  useEffect(() => {
    if (hidden) return;
    const el = slideRefs.current[activeSlideIndex];
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      el.scrollIntoView({
        behavior: hasCenteredOnceRef.current ? 'smooth' : 'auto',
        block: 'center',
        inline: 'nearest',
      });
      hasCenteredOnceRef.current = true;
    });
    return () => cancelAnimationFrame(raf);
  }, [activeSlideIndex, slides.length, hidden]);

  if (hidden) return null;

  return (
    <aside className="slide-sidebar">
      <div className="sidebar-header">
        <span>
          Slides ({enabledCount}/{slides.length})
        </span>
        <button className="btn-icon primary" onClick={onAddSlide} title="Add new slide after selected">
          <Plus size={15} />
        </button>
      </div>

      <div className="slide-list" ref={listRef}>
        {(() => {
          let enabledSeq = 0;
          return slides.map((slide, idx) => {
            const isActive = idx === activeSlideIndex;
            const isDisabled = Boolean(slide.disabled);
            const displayNum = isDisabled ? '—' : ++enabledSeq;
            const shouldRenderPreview = contentReady && visibleIds.has(slide.id);
            return (
              <div
                key={slide.id}
                data-slide-id={slide.id}
                ref={(node) => {
                  slideRefs.current[idx] = node;
                }}
                className={`slide-thumb-card ${isActive ? 'active' : ''} ${isDisabled ? 'is-disabled' : ''}`}
                onClick={() => onSelectSlide(idx)}
              >
                <div className="slide-thumb-meta">
                  <span className="slide-num" title={isDisabled ? 'Skipped in Present Mode' : `Page ${displayNum}`}>
                    {displayNum}
                  </span>
                <span
                  className="slide-title-label"
                  title={slide.autoNumber ? `${slide.autoNumber} ${slide.title}` : slide.title}
                >
                  {slide.autoNumber ? `${slide.autoNumber} ${slide.title}` : slide.title}
                </span>
                {isActive && (
                  <div className="slide-thumb-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn-tiny"
                      disabled={idx === 0}
                      onClick={() => onMoveSlide(idx, -1)}
                      title="Move up"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      className="btn-tiny"
                      disabled={idx === slides.length - 1}
                      onClick={() => onMoveSlide(idx, 1)}
                      title="Move down"
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      className="btn-tiny"
                      onClick={() => onToggleDisableSlide(idx)}
                      title={isDisabled ? 'Enable slide in Present Mode' : 'Disable slide (skip in Present Mode)'}
                    >
                      {isDisabled ? <Eye size={12} /> : <EyeOff size={12} />}
                    </button>
                    <button
                      className="btn-tiny"
                      onClick={() => onDuplicateSlide(idx)}
                      title="Duplicate slide"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      className="btn-tiny danger"
                      disabled={slides.length <= 1}
                      onClick={() => onDeleteSlide(idx)}
                      title="Delete slide"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>

              <div className="slide-thumb-preview" style={{ backgroundColor: slide.bg }}>
                {shouldRenderPreview ? (
                  <SlideStageContent slide={slide} scale={0.18} />
                ) : (
                  <div className="slide-thumb-skeleton" aria-hidden="true">
                    <span className="skeleton-line title" />
                    <span className="skeleton-line body" />
                  </div>
                )}
                {isDisabled && <div className="slide-disabled-badge">Skipped</div>}
              </div>

              {slide.animations.length > 0 && (
                <div className="slide-thumb-anim-count">
                  {slide.animations.length} anim{slide.animations.length > 1 ? 's' : ''}
                </div>
              )}
            </div>
          );
        });
        })()}
      </div>
    </aside>
  );
});

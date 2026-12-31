import React, { useEffect, useRef } from 'react';
import { Copy, Plus, Trash2, ArrowUp, ArrowDown, Eye, EyeOff } from 'lucide-react';
import type { Slide } from '../parser/types';
import { SlideStageContent } from './SlideStageContent';

interface SlideSidebarProps {
  slides: Slide[];
  activeSlideIndex: number;
  onSelectSlide: (index: number) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onMoveSlide: (index: number, direction: -1 | 1) => void;
  onToggleDisableSlide: (index: number) => void;
}

export const SlideSidebar: React.FC<SlideSidebarProps> = ({
  slides,
  activeSlideIndex,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onMoveSlide,
  onToggleDisableSlide,
}) => {
  const enabledCount = slides.filter((s) => !s.disabled).length;
  const slideRefs = useRef<(HTMLDivElement | null)[]>([]);
  const hasCenteredOnceRef = useRef(false);

  useEffect(() => {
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
  }, [activeSlideIndex, slides.length]);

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

      <div className="slide-list">
        {(() => {
          let enabledSeq = 0;
          return slides.map((slide, idx) => {
            const isActive = idx === activeSlideIndex;
            const isDisabled = Boolean(slide.disabled);
            const displayNum = isDisabled ? '—' : ++enabledSeq;
            return (
              <div
                key={slide.id}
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
                <SlideStageContent slide={slide} scale={0.18} />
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
};

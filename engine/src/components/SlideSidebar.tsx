import React from 'react';
import { Copy, Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import type { Slide } from '../parser/types';
import { SlideElementView } from './SlideElementView';

interface SlideSidebarProps {
  slides: Slide[];
  activeSlideIndex: number;
  onSelectSlide: (index: number) => void;
  onAddSlide: () => void;
  onDuplicateSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  onMoveSlide: (index: number, direction: -1 | 1) => void;
}

export const SlideSidebar: React.FC<SlideSidebarProps> = ({
  slides,
  activeSlideIndex,
  onSelectSlide,
  onAddSlide,
  onDuplicateSlide,
  onDeleteSlide,
  onMoveSlide,
}) => {
  return (
    <aside className="slide-sidebar">
      <div className="sidebar-header">
        <span>Slides ({slides.length})</span>
        <button className="btn-icon primary" onClick={onAddSlide} title="Add new slide">
          <Plus size={15} />
        </button>
      </div>

      <div className="slide-list">
        {slides.map((slide, idx) => {
          const isActive = idx === activeSlideIndex;
          return (
            <div
              key={slide.id}
              className={`slide-thumb-card ${isActive ? 'active' : ''}`}
              onClick={() => onSelectSlide(idx)}
            >
              <div className="slide-thumb-meta">
                <span className="slide-num">{idx + 1}</span>
                <span className="slide-title-label" title={slide.title}>
                  {slide.title}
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
                {slide.elements.map((el) => (
                  <SlideElementView key={el.id} element={el} scale={0.18} />
                ))}
              </div>

              {slide.animations.length > 0 && (
                <div className="slide-thumb-anim-count">
                  {slide.animations.length} anim{slide.animations.length > 1 ? 's' : ''}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};

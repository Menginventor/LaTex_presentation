import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnimationEffect,
  AnimationStep,
  AnimationTrigger,
  Slide,
} from '../parser/types';
import { isEntranceEffect } from '../parser/types';
import { buildAnimationSchedule, getSlideLineCounts } from '../engine/animationEngine';

interface AnimationPanelProps {
  slide: Slide;
  selectedElementId: string | null;
  previewStep: number | null;
  onAddAnimation: (targetId: string, effect: AnimationEffect) => void;
  onUpdateAnimation: (animId: string, patch: Partial<AnimationStep>) => void;
  onDeleteAnimation: (animId: string) => void;
  onMoveAnimation: (index: number, direction: -1 | 1) => void;
  onSelectElement: (id: string) => void;
  onSetPreviewStep: (step: number | null, playTransition: boolean) => void;
}

const EFFECT_LABELS: Record<AnimationEffect, string> = {
  'fade-in': 'Fade In',
  'fade-out': 'Fade Out',
  'fade-in-up': 'Fade In Up',
  'fade-in-down': 'Fade In Down',
  'zoom-in': 'Zoom In',
  'zoom-out': 'Zoom Out',
  morph: 'Morph (Action Eq)',
};

export const AnimationPanel: React.FC<AnimationPanelProps> = ({
  slide,
  selectedElementId,
  previewStep,
  onAddAnimation,
  onUpdateAnimation,
  onDeleteAnimation,
  onMoveAnimation,
  onSelectElement,
  onSetPreviewStep,
}) => {
  const lineCounts = getSlideLineCounts(slide.elements);
  const { scheduled, totalSteps } = buildAnimationSchedule(slide.animations, lineCounts);

  const getElementLabel = (targetId: string) => {
    const el = slide.elements.find((e) => e.id === targetId);
    if (!el) return `${targetId} (missing)`;
    const snippet = el.content.replace(/\s+/g, ' ').trim().slice(0, 22);
    return `${el.id}: ${snippet || el.type}`;
  };

  return (
    <div className="panel-section">
      <div className="panel-header-row">
        <h3 className="panel-title">
          <Sparkles size={14} /> Animation Queue
        </h3>
        <span className="pill-muted">{totalSteps} click{totalSteps === 1 ? '' : 's'}</span>
      </div>

      {/* Quick Add Fade-In / Fade-Out */}
      <div className="anim-quick-add">
        <button
          className="btn-anim-in"
          disabled={!selectedElementId}
          onClick={() => selectedElementId && onAddAnimation(selectedElementId, 'fade-in')}
          title={selectedElementId ? `Add Fade In for ${selectedElementId}` : 'Select an element first'}
        >
          <Eye size={13} /> + Fade In
        </button>
        <button
          className="btn-anim-out"
          disabled={!selectedElementId}
          onClick={() => selectedElementId && onAddAnimation(selectedElementId, 'fade-out')}
          title={selectedElementId ? `Add Fade Out for ${selectedElementId}` : 'Select an element first'}
        >
          <EyeOff size={13} /> + Fade Out
        </button>
      </div>

      {/* Interactive Step Preview Controls */}
      {totalSteps > 0 && (
        <div className="anim-preview-bar">
          <span className="preview-label">
            {previewStep === null ? 'Preview Queue' : `Step ${previewStep} / ${totalSteps}`}
          </span>
          <div className="inline-actions">
            {previewStep === null ? (
              <button
                className="btn-tiny primary"
                onClick={() => onSetPreviewStep(0, false)}
                title="Start animation preview from Step 0"
              >
                <Play size={12} /> Test
              </button>
            ) : (
              <>
                <button
                  className="btn-tiny"
                  onClick={() => onSetPreviewStep(0, false)}
                  title="Reset to step 0"
                >
                  <RotateCcw size={12} />
                </button>
                <button
                  className="btn-tiny"
                  disabled={previewStep <= 0}
                  onClick={() => onSetPreviewStep(Math.max(0, previewStep - 1), false)}
                  title="Previous step"
                >
                  <SkipBack size={12} />
                </button>
                <button
                  className="btn-tiny primary"
                  disabled={previewStep >= totalSteps}
                  onClick={() => onSetPreviewStep(Math.min(totalSteps, previewStep + 1), true)}
                  title="Next step (play animation)"
                >
                  <SkipForward size={12} />
                </button>
                <button
                  className="btn-tiny"
                  onClick={() => onSetPreviewStep(null, false)}
                  title="Exit preview"
                >
                  <X size={12} />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Queue Items */}
      {scheduled.length === 0 ? (
        <p className="hint-text">
          No animations on this slide yet. Select an element on the canvas and click{' '}
          <strong>+ Fade In</strong> or <strong>+ Fade Out</strong>.
        </p>
      ) : (
        <div className="anim-queue-list">
          {scheduled.map((anim, index) => {
            const isEntrance = isEntranceEffect(anim.effect);
            const isCurrentPreview =
              previewStep !== null &&
              previewStep >= anim.clickStep &&
              previewStep <= anim.endClickStep;
            const targetLineCount = lineCounts.lines[anim.targetId] ?? 1;
            return (
              <div
                key={anim.id}
                className={`anim-item ${isCurrentPreview ? 'active-step' : ''}`}
                onClick={() => onSelectElement(anim.targetId)}
              >
                <div className="anim-item-top">
                  <span className={`step-badge ${isEntrance ? 'in' : 'out'}`}>
                    {anim.trigger === 'on-click' || index === 0
                      ? anim.endClickStep > anim.clickStep
                        ? `${anim.clickStep}-${anim.endClickStep}`
                        : anim.clickStep
                      : '↳'}
                  </span>
                  <span className="anim-target-name" title={getElementLabel(anim.targetId)}>
                    {getElementLabel(anim.targetId)}
                  </span>
                  <div className="inline-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="btn-tiny"
                      disabled={index === 0}
                      onClick={() => onMoveAnimation(index, -1)}
                      title="Move earlier"
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      className="btn-tiny"
                      disabled={index === scheduled.length - 1}
                      onClick={() => onMoveAnimation(index, 1)}
                      title="Move later"
                    >
                      <ArrowDown size={11} />
                    </button>
                    <button
                      className="btn-tiny danger"
                      onClick={() => onDeleteAnimation(anim.id)}
                      title="Remove animation"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                <div className="anim-item-controls" onClick={(e) => e.stopPropagation()}>
                  <select
                    value={anim.effect}
                    onChange={(e) =>
                      onUpdateAnimation(anim.id, { effect: e.target.value as AnimationEffect })
                    }
                  >
                    {(Object.keys(EFFECT_LABELS) as AnimationEffect[]).map((eff) => (
                      <option key={eff} value={eff}>
                        {EFFECT_LABELS[eff]}
                      </option>
                    ))}
                  </select>

                  <select
                    value={anim.trigger}
                    onChange={(e) =>
                      onUpdateAnimation(anim.id, { trigger: e.target.value as AnimationTrigger })
                    }
                  >
                    <option value="on-click">On Click</option>
                    <option value="with-previous">With Prev</option>
                    <option value="after-previous">After Prev</option>
                  </select>

                  <input
                    type="number"
                    min={100}
                    max={5000}
                    step={50}
                    value={anim.duration}
                    title="Duration (ms)"
                    onChange={(e) =>
                      onUpdateAnimation(anim.id, {
                        duration: Math.max(50, Number(e.target.value) || 500),
                      })
                    }
                  />
                </div>
                {isEntrance && targetLineCount > 1 && (
                  <label className="anim-byline-row" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={Boolean(anim.byLine)}
                      onChange={(e) =>
                        onUpdateAnimation(anim.id, { byLine: e.target.checked })
                      }
                    />
                    <span>Fade in line by line ({targetLineCount} lines)</span>
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

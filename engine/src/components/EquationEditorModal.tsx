import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Layers,
  Plus,
  Sigma,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { SlideElement } from '../parser/types';
import {
  getMorphAutoSteps,
  hasMorphStages,
  renderEquationHtml,
  renderRichTextHtml,
  splitMorphStages,
} from '../utils/latexRender';

interface EquationEditorModalProps {
  element: SlideElement;
  onSave: (newLatex: string) => void;
  onClose: () => void;
}

const EQUATION_TEMPLATES = [
  { label: 'Inline $...$', code: '$x$', wrap: ['$', '$'] as [string, string] },
  { label: 'Aligned', code: '\\begin{aligned}\n  a &= b \\\\\n  &= c\n\\end{aligned}' },
  { label: 'Frac', code: '\\frac{a}{b}' },
  { label: 'Sum', code: '\\sum_{i=1}^{n}' },
  { label: 'Int', code: '\\int_{-\\infty}^{\\infty} f(x)\\,dx' },
  { label: 'Boxed', code: '\\boxed{...}', wrap: ['\\boxed{', '}'] as [string, string] },
  { label: 'E[X]', code: '\\mathbf{E}[X]' },
  { label: 'P(A)', code: '\\mathbf{P}(A)' },
  { label: 'N(0,1)', code: '\\mathcal{N}(0, 1)' },
];

const ACTION_SNIPPETS = [
  { label: '\\m{k}{…}', code: '\\m{k}{x}', wrap: ['\\m{k}{', '}'] as [string, string] },
  { label: '\\hl{…}', code: '\\hl{x}', wrap: ['\\hl{', '}'] as [string, string] },
  { label: '\\bbox{…}', code: '\\bbox{x}', wrap: ['\\bbox{', '}'] as [string, string] },
  { label: '\\arc{…}', code: '\\arc{x}', wrap: ['\\arc{', '}'] as [string, string] },
  { label: '\\phantom{…}', code: '\\phantom{x}', wrap: ['\\phantom{', '}'] as [string, string] },
  { label: '\\mathclap{…}', code: '\\mathclap{x}', wrap: ['\\mathclap{', '}'] as [string, string] },
  { label: '\\hide', code: '\\hide' },
];

function joinMorphStages(stages: string[], autoFlags: boolean[]): string {
  if (stages.length <= 1) return stages[0] ?? '';
  let out = stages[0];
  for (let i = 1; i < stages.length; i++) {
    const sep = autoFlags[i - 1] ? '\\morphauto' : '\\morphstep';
    out += `\n${sep}\n${stages[i]}`;
  }
  return out;
}

function getStageIndexAtCursor(raw: string, cursorPos: number): number {
  const before = raw.slice(0, cursorPos);
  const matches = before.match(/\\morph(?:step|auto)\b/g);
  return matches ? matches.length : 0;
}

export const EquationEditorModal: React.FC<EquationEditorModalProps> = ({
  element,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState(element.content);
  const [stageIdx, setStageIdx] = useState(0);
  const [editMode, setEditMode] = useState<'stage' | 'raw'>(() =>
    hasMorphStages(element.content) ? 'stage' : 'raw'
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setDraft(element.content);
    setStageIdx(0);
    setEditMode(hasMorphStages(element.content) ? 'stage' : 'raw');
  }, [element.id, element.content]);

  const isActionEq = useMemo(() => hasMorphStages(draft), [draft]);
  const stages = useMemo(() => splitMorphStages(draft), [draft]);
  const autoFlags = useMemo(() => getMorphAutoSteps(draft), [draft]);
  const safeStageIdx = Math.max(0, Math.min(stages.length - 1, stageIdx));

  useEffect(() => {
    if (stageIdx !== safeStageIdx) {
      setStageIdx(safeStageIdx);
    }
  }, [stageIdx, safeStageIdx]);

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        onSave(draft);
        onClose();
      } else if (e.altKey && e.key === 'ArrowLeft' && isActionEq) {
        e.preventDefault();
        setStageIdx((s) => Math.max(0, s - 1));
      } else if (e.altKey && e.key === 'ArrowRight' && isActionEq) {
        e.preventDefault();
        setStageIdx((s) => Math.min(stages.length - 1, s + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, onSave, onClose, isActionEq, stages.length]);

  const previewHtml = useMemo(() => {
    if (element.type === 'equation') {
      return renderEquationHtml(draft, { morphStage: safeStageIdx });
    }
    return renderRichTextHtml(draft, { morphStage: safeStageIdx });
  }, [element.type, draft, safeStageIdx]);

  const isStageHidden = (stages[safeStageIdx] ?? '').trim() === '\\hide';
  const activeEditorValue = editMode === 'stage' && isActionEq ? stages[safeStageIdx] ?? '' : draft;

  const updateCurrentStage = (newStageText: string) => {
    const nextStages = [...stages];
    nextStages[safeStageIdx] = newStageText;
    setDraft(joinMorphStages(nextStages, autoFlags));
  };

  const handleEditorChange = (val: string) => {
    if (editMode === 'stage' && isActionEq) {
      updateCurrentStage(val);
    } else {
      setDraft(val);
    }
  };

  const handleRawCursorSync = () => {
    if (editMode !== 'raw' || !isActionEq) return;
    const ta = textareaRef.current;
    if (!ta) return;
    const idx = getStageIndexAtCursor(draft, ta.selectionStart ?? 0);
    setStageIdx(Math.max(0, Math.min(stages.length - 1, idx)));
  };

  const addStageAfterCurrent = (copyCurrent: boolean) => {
    const nextStages = [...stages];
    const nextAuto = [...autoFlags];
    const inserted = copyCurrent ? (stages[safeStageIdx] ?? '') : '';
    nextStages.splice(safeStageIdx + 1, 0, inserted);
    nextAuto.splice(safeStageIdx, 0, false);
    setDraft(joinMorphStages(nextStages, nextAuto));
    setStageIdx(safeStageIdx + 1);
    setEditMode('stage');
  };

  const deleteCurrentStage = () => {
    if (stages.length <= 1) return;
    const nextStages = stages.filter((_, i) => i !== safeStageIdx);
    const nextAuto = autoFlags.filter((_, i) => i !== Math.min(safeStageIdx, autoFlags.length - 1));
    setDraft(joinMorphStages(nextStages, nextAuto));
    setStageIdx(Math.max(0, safeStageIdx - 1));
  };

  const toggleAutoAfterCurrent = () => {
    if (safeStageIdx >= stages.length - 1) return;
    const nextAuto = [...autoFlags];
    nextAuto[safeStageIdx] = !nextAuto[safeStageIdx];
    setDraft(joinMorphStages(stages, nextAuto));
  };

  const moveCurrentStage = (delta: -1 | 1) => {
    const target = safeStageIdx + delta;
    if (target < 0 || target >= stages.length) return;
    const nextStages = [...stages];
    [nextStages[safeStageIdx], nextStages[target]] = [nextStages[target], nextStages[safeStageIdx]];
    setDraft(joinMorphStages(nextStages, autoFlags));
    setStageIdx(target);
  };

  const insertSnippet = (code: string, wrap?: [string, string]) => {
    const ta = textareaRef.current;
    const currentText = activeEditorValue;
    if (!ta) {
      handleEditorChange(currentText ? `${currentText} ${code}` : code);
      return;
    }
    const start = ta.selectionStart ?? currentText.length;
    const end = ta.selectionEnd ?? currentText.length;
    const selected = currentText.slice(start, end);
    const inserted = wrap && selected ? `${wrap[0]}${selected}${wrap[1]}` : code;
    const next = currentText.slice(0, start) + inserted + currentText.slice(end);
    handleEditorChange(next);
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + inserted.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className="eq-modal-backdrop" onMouseDown={onClose}>
      <div
        className={`eq-modal-card ${isActionEq ? 'eq-modal-card-wide' : ''}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="eq-modal-header">
          <div className="eq-modal-title">
            <Sigma size={16} />
            <span>
              {isActionEq
                ? 'Action Equation Editor'
                : element.type === 'equation'
                ? 'Equation Editor'
                : 'LaTeX Block Editor'}
            </span>
            <span className="pill-id">{element.id}</span>
            {isActionEq && (
              <span className="eq-stage-badge">
                {safeStageIdx + 1} / {stages.length}
              </span>
            )}
          </div>
          <div className="inline-actions">
            {isActionEq ? (
              <div className="eq-mode-toggle" role="tablist">
                <button
                  type="button"
                  className={`eq-mode-btn ${editMode === 'stage' ? 'active' : ''}`}
                  onClick={() => setEditMode('stage')}
                  title="Edit one morph stage at a time"
                >
                  <Layers size={13} /> Stages
                </button>
                <button
                  type="button"
                  className={`eq-mode-btn ${editMode === 'raw' ? 'active' : ''}`}
                  onClick={() => setEditMode('raw')}
                  title="Edit full raw LaTeX with all \\morphstep separators"
                >
                  <Code2 size={13} /> Raw
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-chip"
                onClick={() => addStageAfterCurrent(true)}
                title="Convert into a multi-stage Action Equation (adds \\morphstep)"
              >
                <Plus size={12} /> Add Morph Stage
              </button>
            )}
            <button className="btn-tiny" onClick={onClose} title="Cancel (Esc)">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Action Equation Stage Stepper Bar */}
        {isActionEq && (
          <div className="eq-stage-bar">
            <div className="eq-stage-nav">
              <button
                type="button"
                className="btn-chip"
                disabled={safeStageIdx === 0}
                onClick={() => setStageIdx((s) => Math.max(0, s - 1))}
                title="Previous stage (Alt+←)"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="eq-stage-pills">
                {stages.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    className={`eq-stage-pill ${i === safeStageIdx ? 'active' : ''} ${
                      autoFlags[i] ? 'has-auto' : ''
                    }`}
                    onClick={() => setStageIdx(i)}
                    title={
                      autoFlags[i]
                        ? `Stage ${i + 1} (auto-advances via \\morphauto)`
                        : `Stage ${i + 1}`
                    }
                  >
                    {i + 1}
                    {autoFlags[i] && <Zap size={9} className="eq-auto-ico" />}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn-chip"
                disabled={safeStageIdx >= stages.length - 1}
                onClick={() => setStageIdx((s) => Math.min(stages.length - 1, s + 1))}
                title="Next stage (Alt+→)"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="eq-stage-actions">
              <button
                type="button"
                className="btn-chip"
                onClick={() => addStageAfterCurrent(true)}
                title="Duplicate current stage after it"
              >
                <Copy size={12} /> Dup
              </button>
              <button
                type="button"
                className="btn-chip"
                onClick={() => addStageAfterCurrent(false)}
                title="Insert blank stage after current"
              >
                <Plus size={12} /> Blank
              </button>
              <button
                type="button"
                className="btn-chip"
                disabled={safeStageIdx === 0}
                onClick={() => moveCurrentStage(-1)}
                title="Move stage left"
              >
                ←
              </button>
              <button
                type="button"
                className="btn-chip"
                disabled={safeStageIdx >= stages.length - 1}
                onClick={() => moveCurrentStage(1)}
                title="Move stage right"
              >
                →
              </button>
              <button
                type="button"
                className={`btn-chip ${autoFlags[safeStageIdx] ? 'eq-chip-auto-on' : ''}`}
                disabled={safeStageIdx >= stages.length - 1}
                onClick={toggleAutoAfterCurrent}
                title="Toggle \\morphauto after this stage (auto-advances to next stage)"
              >
                <Zap size={12} /> Auto
              </button>
              <button
                type="button"
                className="btn-chip eq-chip-danger"
                disabled={stages.length <= 1}
                onClick={deleteCurrentStage}
                title="Delete current stage"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        )}

        <div className="eq-modal-preview">
          {isStageHidden ? (
            <span className="eq-preview-hidden-tag">\hide — hidden on stage {safeStageIdx + 1}</span>
          ) : (
            <div
              className="eq-modal-preview-inner"
              style={{
                color: element.color && element.color !== '#f8fafc' ? element.color : '#0f172a',
                textAlign: element.align || (element.type === 'equation' ? 'center' : 'left'),
                width: '100%',
              }}
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          )}
        </div>

        <div className="eq-modal-snippets">
          {EQUATION_TEMPLATES.map((t) => (
            <button
              key={t.label}
              type="button"
              className="btn-chip"
              onClick={() => insertSnippet(t.code, t.wrap)}
            >
              {t.label}
            </button>
          ))}
          <span className="eq-snippet-sep" />
          {ACTION_SNIPPETS.map((t) => (
            <button
              key={t.label}
              type="button"
              className="btn-chip eq-chip-action"
              onClick={() => insertSnippet(t.code, t.wrap)}
              title="Wrap selection or insert Action Equation macro"
            >
              {t.label}
            </button>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          className="eq-modal-textarea"
          rows={isActionEq && editMode === 'raw' ? 10 : 6}
          spellCheck={false}
          value={activeEditorValue}
          onChange={(e) => handleEditorChange(e.target.value)}
          onClick={handleRawCursorSync}
          onKeyUp={handleRawCursorSync}
          placeholder={
            editMode === 'stage' && isActionEq
              ? `Edit stage ${safeStageIdx + 1} LaTeX...`
              : 'Write LaTeX text with inline $...$ / \\(...\\), block $$...$$ / \\[...\\], or \\morphstep stages...'
          }
        />

        <div className="eq-modal-footer">
          <span className="eq-modal-hint">
            Ctrl+Enter to apply · Esc to cancel{isActionEq ? ' · Alt+←/→ switch stage' : ''}
          </span>
          <div className="inline-actions">
            <button className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn-primary"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              <Check size={14} /> Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

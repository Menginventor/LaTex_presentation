import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Sigma, X } from 'lucide-react';
import type { SlideElement } from '../parser/types';
import { renderEquationHtml, renderRichTextHtml } from '../utils/latexRender';

interface EquationEditorModalProps {
  element: SlideElement;
  onSave: (newLatex: string) => void;
  onClose: () => void;
}

const EQUATION_TEMPLATES = [
  { label: 'Inline $...$', code: '$x$' },
  { label: 'Block \\[...\\]', code: '\\[\n  x = y\n\\]' },
  { label: 'Aligned', code: '\\[\n\\begin{aligned}\n  a &= b \\\\\n  &= c\n\\end{aligned}\n\\]' },
  { label: 'Bold', code: '\\textbf{text}' },
  { label: 'Frac', code: '\\frac{a}{b}' },
  { label: 'Sum', code: '\\sum_{i=1}^{n}' },
  { label: 'Int', code: '\\int_{-\\infty}^{\\infty} f(x)\\,dx' },
  { label: 'Lim', code: '\\lim_{n \\to \\infty}' },
  { label: 'Boxed', code: '\\boxed{...}' },
  { label: 'E[X]', code: '\\mathbf{E}[X]' },
  { label: 'P(A)', code: '\\mathbf{P}(A)' },
  { label: 'N(0,1)', code: '\\mathcal{N}(0, 1)' },
];

export const EquationEditorModal: React.FC<EquationEditorModalProps> = ({
  element,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState(element.content);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setDraft(element.content);
  }, [element.id, element.content]);

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        onSave(draft);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, onSave, onClose]);

  const previewHtml = useMemo(
    () => (element.type === 'equation' ? renderEquationHtml(draft) : renderRichTextHtml(draft)),
    [element.type, draft]
  );

  const insertSnippet = (code: string) => {
    const ta = textareaRef.current;
    if (!ta) {
      setDraft((prev) => (prev ? `${prev} ${code}` : code));
      return;
    }
    const start = ta.selectionStart ?? draft.length;
    const end = ta.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + code + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + code.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  return (
    <div className="eq-modal-backdrop" onMouseDown={onClose}>
      <div className="eq-modal-card" onMouseDown={(e) => e.stopPropagation()}>
        <div className="eq-modal-header">
          <div className="eq-modal-title">
            <Sigma size={16} />
            <span>{element.type === 'equation' ? 'Equation Editor' : 'LaTeX Block Editor'}</span>
            <span className="pill-id">{element.id}</span>
          </div>
          <button className="btn-tiny" onClick={onClose} title="Cancel (Esc)">
            <X size={16} />
          </button>
        </div>

        <div className="eq-modal-preview">
          <div
            className="eq-modal-preview-inner"
            style={{
              color: element.color && element.color !== '#f8fafc' ? element.color : '#0f172a',
              textAlign: element.align || (element.type === 'equation' ? 'center' : 'left'),
              width: '100%',
            }}
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </div>

        <div className="eq-modal-snippets">
          {EQUATION_TEMPLATES.map((t) => (
            <button
              key={t.label}
              type="button"
              className="btn-chip"
              onClick={() => insertSnippet(t.code)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          className="eq-modal-textarea"
          rows={6}
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write LaTeX text with inline $...$ / \\(...\\) and block $$...$$ / \\[...\\] equations..."
        />

        <div className="eq-modal-footer">
          <span className="eq-modal-hint">Ctrl+Enter to apply · Esc to cancel</span>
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

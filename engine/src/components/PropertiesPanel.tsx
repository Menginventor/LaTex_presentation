import React, { useRef } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Italic,
  Maximize2,
  Trash2,
  Upload,
  Copy,
} from 'lucide-react';
import type { ImageFit, Slide, SlideElement, SlideLayout, TextAlign } from '../parser/types';
import { findSlideTitleElement } from '../parser/slideTitle';
import { uploadImageAsset, type ServerStatus } from '../services/contentStorage';

interface PropertiesPanelProps {
  slide: Slide;
  element: SlideElement | null;
  serverStatus: ServerStatus;
  onUpdateSlide: (patch: Partial<Slide>) => void;
  onUpdateElement: (id: string, patch: Partial<SlideElement>) => void;
  onDeleteElement: (id: string) => void;
  onDuplicateElement: (id: string) => void;
  onMoveElement: (id: string, direction: -1 | 1) => void;
  onOpenLatexModal: (id: string) => void;
}

const MATH_SNIPPETS = [
  { label: 'Frac', code: '\\frac{a}{b}' },
  { label: 'Sum', code: '\\sum_{i=1}^{n}' },
  { label: 'Int', code: '\\int_{a}^{b} f(x)\\,dx' },
  { label: 'Matrix', code: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
  { label: 'Sqrt', code: '\\sqrt{x^2 + y^2}' },
  { label: 'Partial', code: '\\frac{\\partial f}{\\partial x}' },
];

const COLOR_PRESETS = [
  '#f8fafc',
  '#94a3b8',
  '#38bdf8',
  '#818cf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#0f172a',
];

const BG_PRESETS = ['#0f172a', '#111827', '#1e1b4b', '#0c192c', '#18181b', '#ffffff', '#f8fafc'];

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  slide,
  element,
  serverStatus,
  onUpdateSlide,
  onUpdateElement,
  onDeleteElement,
  onDuplicateElement,
  onMoveElement,
  onOpenLatexModal,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!element) {
    const titleEl = findSlideTitleElement(slide.elements);
    return (
      <div className="panel-section">
        <h3 className="panel-title">Slide Properties</h3>

        <label className="field-label">
          Slide Title {titleEl ? '(Synced with Title Block)' : '(Untitled — type to add title)'}
          <input
            type="text"
            value={titleEl ? titleEl.content : slide.title}
            onChange={(e) => onUpdateSlide({ title: e.target.value })}
          />
        </label>

        <label className="field-label">
          Slide ID
          <input
            type="text"
            value={slide.id}
            onChange={(e) => onUpdateSlide({ id: e.target.value.replace(/\s+/g, '') || slide.id })}
          />
        </label>

        <div className="two-col">
          <label className="field-label">
            Layout Mode
            <select
              value={slide.layout || 'canvas'}
              onChange={(e) => onUpdateSlide({ layout: e.target.value as SlideLayout })}
            >
              <option value="flow">LaTeX Flow</option>
              <option value="canvas">Free Canvas</option>
            </select>
          </label>

          <label className="field-label">
            Margin (%)
            <input
              type="number"
              min={0}
              max={20}
              step={1}
              disabled={(slide.layout || 'canvas') !== 'flow'}
              value={slide.margin ?? 6}
              onChange={(e) =>
                onUpdateSlide({ margin: Math.max(0, Math.min(20, Number(e.target.value) || 0)) })
              }
            />
          </label>
        </div>

        <div className="field-label">
          Background Color
          <div className="color-row">
            <input
              type="color"
              value={slide.bg.startsWith('#') && slide.bg.length === 7 ? slide.bg : '#0f172a'}
              onChange={(e) => onUpdateSlide({ bg: e.target.value })}
            />
            <input
              type="text"
              value={slide.bg}
              onChange={(e) => onUpdateSlide({ bg: e.target.value })}
            />
          </div>
          <div className="swatch-row">
            {BG_PRESETS.map((c) => (
              <button
                key={c}
                className="swatch"
                style={{ backgroundColor: c }}
                onClick={() => onUpdateSlide({ bg: c })}
                title={c}
              />
            ))}
          </div>
        </div>

        <p className="hint-text">
          Click any element on the canvas to edit its LaTeX, styling, or add fade-in / fade-out animations.
        </p>
      </div>
    );
  }

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const savedPath = await uploadImageAsset(file, serverStatus);
    onUpdateElement(element.id, { content: savedPath });
    e.target.value = '';
  };

  return (
    <div className="panel-section">
      <div className="panel-header-row">
        <h3 className="panel-title">
          {element.type === 'equation'
            ? 'LaTeX Block (Eq)'
            : element.type === 'image'
            ? 'Image Element'
            : element.type === 'widget'
            ? 'Interactive Widget'
            : element.type === 'vspace'
            ? 'Vertical Space'
            : 'LaTeX Block'}{' '}
          <span className="pill-id">{element.id}</span>
        </h3>
        <div className="inline-actions">
          {slide.layout === 'flow' && !element.float && (
            <>
              <button
                className="btn-tiny"
                onClick={() => onMoveElement(element.id, -1)}
                title="Move block up"
              >
                <ArrowUp size={13} />
              </button>
              <button
                className="btn-tiny"
                onClick={() => onMoveElement(element.id, 1)}
                title="Move block down"
              >
                <ArrowDown size={13} />
              </button>
            </>
          )}
          <button
            className="btn-tiny"
            onClick={() => onDuplicateElement(element.id)}
            title="Duplicate element"
          >
            <Copy size={13} />
          </button>
          <button
            className="btn-tiny danger"
            onClick={() => onDeleteElement(element.id)}
            title="Delete element"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {slide.layout === 'flow' && element.type !== 'vspace' && (
        <div className="two-col">
          <label className="field-label">
            Positioning
            <select
              value={element.float ? 'float' : 'flow'}
              onChange={(e) => {
                const isFloat = e.target.value === 'float';
                onUpdateElement(element.id, {
                  float: isFloat || undefined,
                  colGroup: isFloat ? undefined : element.colGroup,
                  colIndex: isFloat ? undefined : element.colIndex,
                  w: isFloat && element.w === 100 ? 60 : element.w,
                });
              }}
            >
              <option value="flow">Flow (LaTeX)</option>
              <option value="float">Float (x, y)</option>
            </select>
          </label>

          {!element.float && (
            <label className="field-label">
              Block Width (%)
              <input
                type="number"
                min={15}
                max={100}
                step={5}
                value={element.w}
                onChange={(e) =>
                  onUpdateElement(element.id, {
                    w: Math.max(15, Math.min(100, Number(e.target.value) || 100)),
                  })
                }
              />
            </label>
          )}
        </div>
      )}

      {element.type === 'vspace' ? (
        <label className="field-label">
          Vertical Space Height (%)
          <input
            type="number"
            min={1}
            max={40}
            step={1}
            value={element.h}
            onChange={(e) =>
              onUpdateElement(element.id, { h: Math.max(1, Number(e.target.value) || 3) })
            }
          />
        </label>
      ) : element.type === 'widget' ? (
        <label className="field-label">
          Widget ID
          <input
            type="text"
            value={element.content}
            onChange={(e) => onUpdateElement(element.id, { content: e.target.value })}
            placeholder="cf-explorer"
          />
        </label>
      ) : element.type !== 'image' ? (
        <>
          <label className="field-label">
            <div className="panel-header-row" style={{ marginBottom: 0 }}>
              <span>LaTeX Content (inline $...$ &amp; block \[...\])</span>
              <button
                type="button"
                className="btn-tiny primary"
                onClick={() => onOpenLatexModal(element.id)}
                title="Open larger LaTeX popup editor"
              >
                <Maximize2 size={11} /> Popup
              </button>
            </div>
            <textarea
              rows={5}
              className="mono-textarea"
              value={element.content}
              onChange={(e) => onUpdateElement(element.id, { content: e.target.value })}
              placeholder="Write text, inline $E=mc^2$ / \\(...\\), or block \\[ ... \\] equations..."
            />
          </label>

          <div className="snippet-grid">
            {MATH_SNIPPETS.map((s) => (
              <button
                key={s.label}
                className="btn-chip"
                onClick={() =>
                  onUpdateElement(element.id, {
                    content: element.content ? `${element.content} ${s.code}` : s.code,
                  })
                }
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="two-col">
            <label className="field-label">
              Font Size (px)
              <input
                type="number"
                min={10}
                max={120}
                value={element.fontSize ?? 24}
                onChange={(e) =>
                  onUpdateElement(element.id, { fontSize: Math.max(10, Number(e.target.value) || 24) })
                }
              />
            </label>

            <div className="field-label">
              Align & Style
              <div className="segmented-row">
                {(['left', 'center', 'right'] as TextAlign[]).map((a) => (
                  <button
                    key={a}
                    className={`btn-seg ${(element.align || 'left') === a ? 'active' : ''}`}
                    onClick={() => onUpdateElement(element.id, { align: a })}
                    title={`Align ${a}`}
                  >
                    {a === 'left' ? (
                      <AlignLeft size={13} />
                    ) : a === 'center' ? (
                      <AlignCenter size={13} />
                    ) : (
                      <AlignRight size={13} />
                    )}
                  </button>
                ))}
                {element.type === 'text' && (
                  <>
                    <button
                      className={`btn-seg ${element.bold ? 'active' : ''}`}
                      onClick={() => onUpdateElement(element.id, { bold: !element.bold })}
                      title="Bold"
                    >
                      <Bold size={13} />
                    </button>
                    <button
                      className={`btn-seg ${element.italic ? 'active' : ''}`}
                      onClick={() => onUpdateElement(element.id, { italic: !element.italic })}
                      title="Italic"
                    >
                      <Italic size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="field-label">
            Text Color
            <div className="color-row">
              <input
                type="color"
                value={
                  element.color && element.color.startsWith('#') && element.color.length === 7
                    ? element.color
                    : '#f8fafc'
                }
                onChange={(e) => onUpdateElement(element.id, { color: e.target.value })}
              />
              <input
                type="text"
                value={element.color || '#f8fafc'}
                onChange={(e) => onUpdateElement(element.id, { color: e.target.value })}
              />
            </div>
            <div className="swatch-row">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  className="swatch"
                  style={{ backgroundColor: c }}
                  onClick={() => onUpdateElement(element.id, { color: c })}
                  title={c}
                />
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <label className="field-label">
            Image Path or URL
            <input
              type="text"
              value={element.content}
              onChange={(e) => onUpdateElement(element.id, { content: e.target.value })}
              placeholder="assets/diagram.svg or https://..."
            />
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleImageFile}
          />
          <button
            className="btn-secondary full-width"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} />
            {serverStatus.canSaveToDisk ? 'Upload to content/assets/' : 'Load Local Image'}
          </button>

          <label className="field-label">
            Object Fit
            <select
              value={element.fit || 'contain'}
              onChange={(e) => onUpdateElement(element.id, { fit: e.target.value as ImageFit })}
            >
              <option value="contain">Contain</option>
              <option value="cover">Cover</option>
              <option value="fill">Fill</option>
            </select>
          </label>

          <label className="field-label">
            Caption (optional)
            <input
              type="text"
              value={element.caption || ''}
              onChange={(e) => onUpdateElement(element.id, { caption: e.target.value || undefined })}
              placeholder="Figure 1: ..."
            />
          </label>
        </>
      )}

      {((slide.layout || 'canvas') !== 'flow' || element.float) && element.type !== 'vspace' && (
        <div className="four-col">
          <label className="field-label">
            X %
            <input
              type="number"
              step={0.5}
              value={element.x}
              onChange={(e) => onUpdateElement(element.id, { x: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="field-label">
            Y %
            <input
              type="number"
              step={0.5}
              value={element.y}
              onChange={(e) => onUpdateElement(element.id, { y: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="field-label">
            W %
            <input
              type="number"
              step={0.5}
              min={5}
              value={element.w}
              onChange={(e) => onUpdateElement(element.id, { w: Math.max(5, Number(e.target.value) || 10) })}
            />
          </label>
          <label className="field-label">
            H %
            <input
              type="number"
              step={0.5}
              min={5}
              value={element.h}
              onChange={(e) => onUpdateElement(element.id, { h: Math.max(5, Number(e.target.value) || 10) })}
            />
          </label>
        </div>
      )}
    </div>
  );
};

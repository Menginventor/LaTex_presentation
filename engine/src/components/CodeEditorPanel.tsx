import React, { useEffect, useState } from 'react';
import { Check, AlertTriangle } from 'lucide-react';

interface CodeEditorPanelProps {
  deckId?: string | null;
  texSource: string;
  warnings: string[];
  onApplyTex: (newTex: string) => void;
}

export const CodeEditorPanel: React.FC<CodeEditorPanelProps> = ({
  deckId,
  texSource,
  warnings,
  onApplyTex,
}) => {
  const [draft, setDraft] = useState(texSource);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setDraft(texSource);
    setIsDirty(false);
  }, [texSource]);

  const handleChange = (val: string) => {
    setDraft(val);
    setIsDirty(true);
    // Live-apply changes immediately so canvas updates as you type
    onApplyTex(val);
  };

  return (
    <div className="code-editor-panel">
      <div className="code-editor-header">
        <span>{deckId ? `content/${deckId}/presentation.tex` : 'content/presentation.tex'}</span>
        <div className="code-status">
          {warnings.length > 0 ? (
            <span className="status-warn" title={warnings.join('\n')}>
              <AlertTriangle size={13} /> {warnings.length} warning{warnings.length > 1 ? 's' : ''}
            </span>
          ) : (
            <span className="status-ok">
              <Check size={13} /> {isDirty ? 'Synced' : 'Valid .tex'}
            </span>
          )}
        </div>
      </div>

      <textarea
        className="code-textarea"
        spellCheck={false}
        value={draft}
        onChange={(e) => handleChange(e.target.value)}
      />

      {warnings.length > 0 && (
        <div className="code-warnings">
          {warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}
    </div>
  );
};

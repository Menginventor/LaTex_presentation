import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type ContextMenuEntry =
  | {
      type?: 'item';
      id: string;
      label: string;
      shortcut?: string;
      icon?: React.ReactNode;
      disabled?: boolean;
      danger?: boolean;
      onClick: () => void;
    }
  | {
      type: 'separator';
      id: string;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuEntry[];
}

interface ContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ menu, onClose }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu) {
      setPos(null);
      return;
    }
    const el = menuRef.current;
    const width = el?.offsetWidth || 196;
    const height = el?.offsetHeight || 160;
    const pad = 8;
    const left = Math.max(pad, Math.min(menu.x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(menu.y, window.innerHeight - height - pad));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const handleDismiss = () => onClose();

    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('blur', handleDismiss);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('blur', handleDismiss);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [menu, onClose]);

  if (!menu || menu.items.length === 0) return null;

  return (
    <div
      ref={menuRef}
      className="app-context-menu"
      role="menu"
      style={{
        left: pos ? pos.left : menu.x,
        top: pos ? pos.top : menu.y,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onMouseDown={(e) => {
        // Prevent stealing focus/selection from inputs and textareas
        e.preventDefault();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {menu.items.map((entry) => {
        if (entry.type === 'separator') {
          return <div key={entry.id} className="app-context-menu-sep" role="separator" />;
        }
        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            className={`app-context-menu-item${entry.danger ? ' danger' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (entry.disabled) return;
              onClose();
              entry.onClick();
            }}
          >
            <span className="app-context-menu-icon">{entry.icon}</span>
            <span className="app-context-menu-label">{entry.label}</span>
            {entry.shortcut && (
              <span className="app-context-menu-shortcut">{entry.shortcut}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};

import { useEffect, useState } from 'react';
import { Keyboard, X } from 'lucide-react';

const OPEN_SHORTCUTS_EVENT = 'smarterhealth:open-shortcuts';

interface ShortcutEntry {
  keys: string[];
  label: string;
  description: string;
}

const SHORTCUTS: ShortcutEntry[] = [
  {
    keys: ['⌘K', 'Ctrl+K'],
    label: 'Quick Search',
    description: 'Open the command palette to jump anywhere',
  },
  {
    keys: ['⌘J', 'Ctrl+J'],
    label: 'Scopilot Drawer',
    description: 'Toggle the Scopilot AI side drawer',
  },
  {
    keys: ['Esc'],
    label: 'Close modal/drawer',
    description: 'Dismiss the active dialog, palette, or drawer',
  },
  {
    keys: ['?'],
    label: 'Show this dialog',
    description: 'Display the keyboard shortcuts reference',
  },
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')
  );
}

/**
 * Triggers any mounted uncontrolled KeyboardShortcutsModal to open.
 */
export function openKeyboardShortcuts() {
  window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT));
}

export interface KeyboardShortcutsModalProps {
  open?: boolean;
  onClose?: () => void;
}

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  const isControlled = open !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const visible = isControlled ? open : internalOpen;

  const closeModal = () => {
    if (isControlled) {
      onClose?.();
    } else {
      setInternalOpen(false);
    }
  };

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && visible) {
        e.preventDefault();
        closeModal();
        return;
      }

      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        if (isControlled) {
          if (open) onClose?.();
        } else {
          setInternalOpen((prev) => !prev);
        }
      }
    }

    function handleOpenEvent() {
      if (!isControlled) {
        setInternalOpen(true);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, handleOpenEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener(OPEN_SHORTCUTS_EVENT, handleOpenEvent);
    };
  }, [isControlled, open, onClose, visible]);

  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 no-print">
      <div
        className="fixed inset-0 bg-[var(--scrim)]"
        onClick={closeModal}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="relative z-10 w-full max-w-md bg-[var(--surface)] border border-[var(--rule-strong)] rounded-md overflow-hidden"
      >
        <div className="px-4 h-12 border-b border-[var(--rule)] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[var(--ink)]">
            <Keyboard className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
            <h2 className="text-sm font-medium">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close keyboard shortcuts"
            className="p-1 rounded-xs text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-[var(--rule)]">
          {SHORTCUTS.map((shortcut) => (
            <div
              key={shortcut.label}
              className="px-4 py-3 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-[var(--ink)]">{shortcut.label}</div>
                <div className="text-xs text-[var(--ink-muted)]">{shortcut.description}</div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {shortcut.keys.map((key, idx) => (
                  <span key={key} className="inline-flex items-center gap-1">
                    {idx > 0 && (
                      <span className="text-[11px] text-[var(--ink-muted)]">/</span>
                    )}
                    <kbd className="text-[11px] font-mono text-[var(--ink)] bg-[var(--surface-subtle)] border border-[var(--rule)] px-1.5 py-0.5 rounded-xs whitespace-nowrap">
                      {key}
                    </kbd>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/60 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
          <span>SmarterHealth Navigation</span>
          <span className="font-mono">Press Esc to close</span>
        </div>
      </div>
    </div>
  );
}

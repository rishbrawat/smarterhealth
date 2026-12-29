import { useEffect, useId, useRef, useState } from 'react';
import { GripHorizontal, Maximize2, Minimize2, X } from 'lucide-react';
import { createPortal } from 'react-dom';

interface DraggablePreviewModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  /** Default modal width class (e.g. 'max-w-3xl'). Ignored when maximized. */
  widthClass?: string;
  /** Default modal height class (e.g. 'h-[560px]'). Ignored when maximized. */
  heightClass?: string;
  /** Removes default padding around children (ideal for PDF viewers and full-bleed tables). */
  flushBody?: boolean;
}

/**
 * Floating, non-blocking draggable preview window modeled after CopilotSettingsModal.
 * Rendered via portal above the Scopilot drawer (z-[60]) so users can read PDFs, CSVs,
 * or Markdown side-by-side while continuing to type in the chat composer.
 */
export function DraggablePreviewModal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  children,
  widthClass = 'max-w-3xl',
  heightClass = 'h-[560px]',
  flushBody = false,
}: DraggablePreviewModalProps) {
  const titleId = useId();
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setOffset({ x: 0, y: 0 });
      setDragging(false);
      setMaximized(false);
      dragStateRef.current = null;
    }
  }, [open, title]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    // Capture phase so Escape closes only the floating preview, not the drawer behind it.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose]);

  function handleHeaderPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (maximized || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a')) return;

    const rect = modalRef.current?.getBoundingClientRect();
    const keepVisibleX = 120;
    const keepVisibleY = 56;
    const minX = rect ? offset.x - (rect.right - keepVisibleX) : -400;
    const maxX = rect ? offset.x + (window.innerWidth - rect.left - keepVisibleX) : 400;
    const minY = rect ? offset.y - rect.top + 8 : -300;
    const maxY = rect ? offset.y + (window.innerHeight - rect.top - keepVisibleY) : 300;

    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
      minX,
      maxX,
      minY,
      maxY,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handleHeaderPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const rawX = state.origX + (e.clientX - state.startX);
    const rawY = state.origY + (e.clientY - state.startY);
    setOffset({
      x: Math.max(state.minX, Math.min(state.maxX, rawX)),
      y: Math.max(state.minY, Math.min(state.maxY, rawY)),
    });
  }

  function handleHeaderPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] pointer-events-none flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <div
        ref={modalRef}
        style={
          maximized
            ? undefined
            : { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }
        }
        className={`pointer-events-auto flex flex-col rounded-xl border border-[var(--rule-strong)] bg-[var(--surface)] shadow-2xl overflow-hidden ${
          maximized
            ? 'w-[96vw] h-[90vh] max-w-none'
            : `w-full ${widthClass} ${heightClass} max-h-[85vh]`
        } ${dragging ? 'select-none' : ''}`}
      >
        {/* Draggable Header */}
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerEnd}
          onPointerCancel={handleHeaderPointerEnd}
          onDoubleClick={() => {
            if (!maximized) setOffset({ x: 0, y: 0 });
          }}
          title={maximized ? title : 'Drag to move · Double-click to recenter'}
          className={`shrink-0 px-4 py-2.5 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/80 flex items-center justify-between gap-3 select-none ${
            maximized ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {icon && <span className="shrink-0">{icon}</span>}
            <div className="min-w-0 flex items-center gap-2">
              <h3
                id={titleId}
                className="text-[13px] font-semibold text-[var(--ink)] truncate"
              >
                {title}
              </h3>
              {subtitle && (
                <span className="text-[10.5px] font-mono text-[var(--ink-muted)] shrink-0">
                  {subtitle}
                </span>
              )}
              {!maximized && (
                <GripHorizontal
                  className="w-3.5 h-3.5 text-[var(--ink-muted)]/60 shrink-0 hidden sm:inline"
                  aria-hidden="true"
                />
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={() => setMaximized((v) => !v)}
              title={maximized ? 'Restore size' : 'Expand preview'}
              aria-label={maximized ? 'Restore preview size' : 'Expand preview'}
              className="h-7 w-7 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center transition-colors"
            >
              {maximized ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close preview (Esc)"
              aria-label="Close preview"
              className="h-7 w-7 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body (disable pointer events while dragging so embedded PDFs never capture the cursor) */}
        <div
          className={`flex-1 min-h-0 flex flex-col ${
            flushBody ? 'overflow-hidden' : 'overflow-auto p-4'
          } ${dragging ? 'pointer-events-none' : ''}`}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

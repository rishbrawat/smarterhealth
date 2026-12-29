import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  ClipboardList,
  GripHorizontal,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { CopilotCapabilities, CopilotSettings } from '../types';
import { AccessSettingsTab } from './settings/AccessSettingsTab';
import { AuditSettingsTab } from './settings/AuditSettingsTab';
import { ControlsSettingsTab } from './settings/ControlsSettingsTab';
import { MemorySettingsTab } from './settings/MemorySettingsTab';

export type CopilotSettingsTab = 'controls' | 'memory' | 'audit' | 'access';

export interface CopilotSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: CopilotSettings;
  onUpdateSettings: (patch: Partial<CopilotSettings>) => void;
  onResetSettings: () => void;
  capabilities?: CopilotCapabilities | null;
  userRoleLabel?: string;
  initialTab?: CopilotSettingsTab;
}

const TABS: { id: CopilotSettingsTab; label: string; Icon: typeof SlidersHorizontal }[] = [
  { id: 'controls', label: 'Controls', Icon: SlidersHorizontal },
  { id: 'memory', label: 'Memory', Icon: Brain },
  { id: 'audit', label: 'Audit Log', Icon: ClipboardList },
  { id: 'access', label: 'Access', Icon: ShieldCheck },
];

export function CopilotSettingsModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
  onResetSettings,
  capabilities,
  userRoleLabel,
  initialTab = 'controls',
}: CopilotSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<CopilotSettingsTab>(initialTab);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    maxX: number;
    maxY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setOffset({ x: 0, y: 0 });
      setDragging(false);
      dragStateRef.current = null;
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  function handleHeaderPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = modalRef.current?.getBoundingClientRect();
    const maxX = rect ? Math.max(0, (window.innerWidth - rect.width) / 2 + rect.width - 120) : 400;
    const maxY = rect ? Math.max(0, (window.innerHeight - rect.height) / 2 + rect.height - 64) : 300;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
      maxX,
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
      x: Math.max(-state.maxX, Math.min(state.maxX, rawX)),
      y: Math.max(-state.maxY, Math.min(state.maxY, rawY)),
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

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scopilot-settings-title"
    >
      {/* Scrim */}
      <div
        className="fixed inset-0 backdrop-blur-[1px]"
        style={{ backgroundColor: 'var(--scrim)' }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal surface */}
      <div
        ref={modalRef}
        style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
        className={`relative z-10 w-full max-w-2xl h-[560px] max-h-[85vh] flex flex-col rounded-xl border border-[var(--rule-strong)] bg-[var(--surface)] shadow-2xl overflow-hidden ${
          dragging ? 'select-none' : ''
        }`}
      >
        {/* Draggable Header */}
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerEnd}
          onPointerCancel={handleHeaderPointerEnd}
          onDoubleClick={() => setOffset({ x: 0, y: 0 })}
          title="Drag to move · Double-click to recenter"
          className={`shrink-0 px-5 py-4 border-b border-[var(--rule)] flex items-start justify-between gap-3 bg-[var(--surface)] select-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2
                id="scopilot-settings-title"
                className="text-[19px] font-semibold text-[var(--ink)] leading-tight"
              >
                Scopilot Settings
              </h2>
              <GripHorizontal className="w-4 h-4 text-[var(--ink-muted)]/60 shrink-0" aria-hidden="true" />
            </div>
            <p className="text-[12px] text-[var(--ink-muted)] mt-0.5">
              Manage how Scopilot behaves.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="cursor-pointer p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div
          role="tablist"
          aria-label="Scopilot settings sections"
          className="shrink-0 px-5 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/50 flex items-center gap-1 overflow-x-auto"
        >
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className="relative inline-flex items-center gap-1.5 px-3 py-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors"
                style={{
                  color: active ? 'var(--ink)' : 'var(--ink-muted)',
                }}
              >
                <Icon className="w-3.5 h-3.5" style={{ color: active ? 'var(--accent)' : undefined }} />
                <span>{label}</span>
                {active && (
                  <span
                    className="absolute left-0 right-0 bottom-0 h-[2px] rounded-t"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          {activeTab === 'controls' && (
            <ControlsSettingsTab
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              onResetSettings={onResetSettings}
            />
          )}

          {activeTab === 'memory' && (
            <MemorySettingsTab memoryEnabled={settings.memoryEnabled} />
          )}

          {activeTab === 'audit' && <AuditSettingsTab />}

          {activeTab === 'access' && (
            <AccessSettingsTab
              capabilities={capabilities}
              userRoleLabel={userRoleLabel}
              writeAccessEnabled={settings.writeAccessEnabled}
            />
          )}
        </div>
      </div>
    </div>
  );
}

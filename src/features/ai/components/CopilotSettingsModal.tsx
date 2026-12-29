import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Check,
  ClipboardList,
  GripHorizontal,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../../shared/api/apiClient';
import type {
  CopilotActionAuditEntry,
  CopilotCapabilities,
  CopilotMemoryItem,
  CopilotSettings,
} from '../types';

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

const RESPONSE_STYLES: { value: CopilotSettings['responseStyle']; label: string }[] = [
  { value: 'concise', label: 'Short' },
  { value: 'balanced', label: 'Normal' },
  { value: 'detailed', label: 'Detailed' },
];

const HISTORY_TURN_OPTIONS = [4, 8, 16, 24] as const;

const MEMORY_CATEGORIES = [
  { value: 'preference', label: 'Preference' },
  { value: 'fact', label: 'Fact' },
  { value: 'workflow', label: 'Workflow' },
  { value: 'note', label: 'Note' },
];

function parseUtcDate(iso: string): Date {
  const trimmed = iso.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  return new Date(hasOffset ? trimmed : `${trimmed}Z`);
}

function formatTimestamp(iso: string): string {
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getAuditBadgeStyle(status: string): React.CSSProperties {
  const key = status.toLowerCase();
  if (key === 'executed') {
    return {
      backgroundColor: 'var(--alert-success-bg)',
      borderColor: 'var(--alert-success-border)',
      color: 'var(--alert-success-ink)',
    };
  }
  if (key === 'failed') {
    return {
      backgroundColor: 'var(--alert-error-bg)',
      borderColor: 'var(--alert-error-border)',
      color: 'var(--alert-error-ink)',
    };
  }
  if (key === 'proposed') {
    return {
      backgroundColor: 'var(--alert-warn-bg)',
      borderColor: 'var(--alert-warn-border)',
      color: 'var(--alert-warn-ink)',
    };
  }
  return {
    backgroundColor: 'var(--canvas)',
    borderColor: 'var(--rule-strong)',
    color: 'var(--ink-muted)',
  };
}

interface ToggleRowProps {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({ id, title, description, checked, onChange }: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <label htmlFor={id} className="cursor-pointer min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--ink)]">{title}</div>
        <div className="text-[12px] text-[var(--ink-muted)] leading-snug mt-0.5">
          {description}
        </div>
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
        style={{
          backgroundColor: checked ? 'var(--accent-cta)' : 'var(--surface-subtle)',
          borderColor: checked ? 'var(--accent-cta)' : 'var(--rule-strong)',
        }}
      >
        <span
          className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform"
          style={{
            transform: checked ? 'translateX(17px)' : 'translateX(2px)',
          }}
        />
      </button>
    </div>
  );
}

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

  // Memory state
  const [memories, setMemories] = useState<CopilotMemoryItem[]>([]);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [memoriesError, setMemoriesError] = useState<string | null>(null);
  const [memoryCategory, setMemoryCategory] = useState('preference');
  const [memoryContent, setMemoryContent] = useState('');
  const [memoryInputError, setMemoryInputError] = useState<string | null>(null);
  const [memorySaving, setMemorySaving] = useState(false);
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);

  // Audit state
  const [auditEntries, setAuditEntries] = useState<CopilotActionAuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setOffset({ x: 0, y: 0 });
      setDragging(false);
      dragStateRef.current = null;
    }
  }, [open, initialTab]);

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

  const fetchMemories = useCallback(async (signal?: AbortSignal) => {
    setMemoriesLoading(true);
    setMemoriesError(null);
    try {
      const items = await apiClient.getCopilotMemories(signal);
      setMemories(Array.isArray(items) ? items : []);
    } catch (err: unknown) {
      if (isAbortError(err)) return;
      setMemoriesError(err instanceof Error ? err.message : 'Unable to load saved memories.');
    } finally {
      if (!signal?.aborted) setMemoriesLoading(false);
    }
  }, []);

  const fetchAudit = useCallback(async (signal?: AbortSignal) => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const items = await apiClient.getCopilotAudit(50, signal);
      setAuditEntries(Array.isArray(items) ? items : []);
    } catch (err: unknown) {
      if (isAbortError(err)) return;
      setAuditError(err instanceof Error ? err.message : 'Unable to load action audit log.');
    } finally {
      if (!signal?.aborted) setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (activeTab === 'memory') {
      const controller = new AbortController();
      void fetchMemories(controller.signal);
      return () => controller.abort();
    }
    if (activeTab === 'audit') {
      const controller = new AbortController();
      void fetchAudit(controller.signal);
      return () => controller.abort();
    }
    return undefined;
  }, [open, activeTab, fetchMemories, fetchAudit]);

  async function handleAddMemory(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = memoryContent.trim();
    if (memorySaving) return;
    if (trimmed.length < 3) {
      const msg = 'Memory must be at least 3 characters.';
      setMemoryInputError(msg);
      toast.error(msg);
      return;
    }
    setMemoryInputError(null);
    setMemorySaving(true);
    try {
      const created = await apiClient.createCopilotMemory({
        category: memoryCategory,
        content: trimmed,
      });
      setMemories((prev) => [created, ...prev]);
      setMemoryContent('');
      setMemoryInputError(null);
      toast.success('Memory saved.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save memory.');
    } finally {
      setMemorySaving(false);
    }
  }

  async function handleDeleteMemory(memoryId: string) {
    if (deletingMemoryId) return;
    setDeletingMemoryId(memoryId);
    try {
      await apiClient.deleteCopilotMemory(memoryId);
      setMemories((prev) => prev.filter((item) => item.memoryId !== memoryId));
      toast.success('Memory removed.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete memory.');
    } finally {
      setDeletingMemoryId(null);
    }
  }

  if (!open) return null;

  const isPreviewingScope =
    Boolean(capabilities?.actualRole) &&
    Boolean(capabilities?.role) &&
    capabilities?.actualRole !== capabilities?.role;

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
            <div className="space-y-5">
              <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg px-4 bg-[var(--canvas)]/60">
                <ToggleRow
                  id="toggle-write-access"
                  title="Write Access"
                  description="Ask before saving any changes."
                  checked={settings.writeAccessEnabled}
                  onChange={(writeAccessEnabled) => onUpdateSettings({ writeAccessEnabled })}
                />
                <ToggleRow
                  id="toggle-memory"
                  title="Memory"
                  description="Remember preferences across chats."
                  checked={settings.memoryEnabled}
                  onChange={(memoryEnabled) => onUpdateSettings({ memoryEnabled })}
                />
                <ToggleRow
                  id="toggle-rag"
                  title="Live Data"
                  description="Use clinic records when answering."
                  checked={settings.ragContextEnabled}
                  onChange={(ragContextEnabled) => onUpdateSettings({ ragContextEnabled })}
                />
                <ToggleRow
                  id="toggle-streaming"
                  title="Streaming"
                  description="Show replies as they are written."
                  checked={settings.streamingEnabled}
                  onChange={(streamingEnabled) => onUpdateSettings({ streamingEnabled })}
                />
                <ToggleRow
                  id="toggle-followups"
                  title="Follow-ups"
                  description="Show next-question suggestions."
                  checked={settings.autoFollowUps}
                  onChange={(autoFollowUps) => onUpdateSettings({ autoFollowUps })}
                />
              </div>

              <div className="rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/60 px-4 py-3 flex items-start gap-2.5 text-[12px] text-[var(--ink-secondary)]">
                <Lock className="w-3.5 h-3.5 text-[var(--accent)] mt-0.5 shrink-0" />
                <div>
                  <span className="font-medium text-[var(--ink)]">Safety protections are always on.</span>{' '}
                  Salary increases are blocked, attachments cannot trigger actions on their own, and every change is logged.
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Response Style */}
                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-[var(--ink)]">Reply length</div>
                  <div
                    role="group"
                    aria-label="Reply length"
                    className="grid grid-cols-3 p-1 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)]"
                  >
                    {RESPONSE_STYLES.map((opt) => {
                      const active = settings.responseStyle === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onUpdateSettings({ responseStyle: opt.value })}
                          className="py-1.5 px-2 rounded-md text-[12px] font-medium transition-colors"
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--surface)',
                                  color: 'var(--ink)',
                                  boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                                }
                              : {
                                  color: 'var(--ink-muted)',
                                }
                          }
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* History Context */}
                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-[var(--ink)]">Chat history</div>
                  <div
                    role="group"
                    aria-label="Chat history messages"
                    className="grid grid-cols-4 p-1 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)]"
                  >
                    {HISTORY_TURN_OPTIONS.map((count) => {
                      const active = settings.historyTurns === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() => onUpdateSettings({ historyTurns: count })}
                          className="py-1.5 px-2 rounded-md text-[12px] font-medium tabular-nums transition-colors"
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--surface)',
                                  color: 'var(--ink)',
                                  boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
                                }
                              : {
                                  color: 'var(--ink-muted)',
                                }
                          }
                        >
                          {count}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end border-t border-[var(--rule)]">
                <button
                  type="button"
                  onClick={() => {
                    onResetSettings();
                    toast.success('Scopilot settings reset to defaults.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset defaults</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'memory' && (
            <div className="space-y-4">
              {!settings.memoryEnabled && (
                <div
                  className="px-3 py-2 rounded-lg border text-[12px] flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--alert-warn-bg)',
                    borderColor: 'var(--alert-warn-border)',
                    color: 'var(--alert-warn-ink)',
                  }}
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Memory is currently off in Controls.</span>
                </div>
              )}

              {/* Add Memory Form */}
              <div className="space-y-1.5">
                <form
                  onSubmit={(e) => void handleAddMemory(e)}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <select
                    value={memoryCategory}
                    onChange={(e) => setMemoryCategory(e.target.value)}
                    aria-label="Memory category"
                    className="sm:w-36 px-2.5 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] text-[12.5px] text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                  >
                    {MEMORY_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={memoryContent}
                    onChange={(e) => {
                      const next = e.target.value;
                      setMemoryContent(next);
                      const trimmed = next.trim();
                      if (trimmed.length === 0 || trimmed.length >= 3) {
                        setMemoryInputError(null);
                      }
                    }}
                    placeholder="Add a preference or note for Scopilot to remember…"
                    maxLength={500}
                    aria-invalid={
                      Boolean(memoryInputError) ||
                      (memoryContent.trim().length > 0 && memoryContent.trim().length < 3)
                    }
                    className="flex-1 px-3 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] text-[12.5px] text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    disabled={memoryContent.trim().length < 3 || memorySaving}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-[12.5px] font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
                    style={{ backgroundColor: 'var(--accent-cta)' }}
                  >
                    {memorySaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Save</span>
                  </button>
                </form>
                {(memoryInputError ||
                  (memoryContent.trim().length > 0 && memoryContent.trim().length < 3)) && (
                  <p
                    role="alert"
                    className="text-[11.5px] leading-snug"
                    style={{ color: 'var(--alert-error-ink)' }}
                  >
                    {memoryInputError ?? 'Enter at least 3 characters to save a memory.'}
                  </p>
                )}
              </div>

              {memoriesLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading memories…</span>
                </div>
              ) : memoriesError ? (
                <div
                  className="p-3.5 rounded-lg border text-[12.5px] flex items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--alert-error-bg)',
                    borderColor: 'var(--alert-error-border)',
                    color: 'var(--alert-error-ink)',
                  }}
                >
                  <span>{memoriesError}</span>
                  <button
                    type="button"
                    onClick={() => void fetchMemories()}
                    className="px-2.5 py-1 rounded-md border border-current text-[11.5px] font-medium hover:opacity-80 shrink-0"
                  >
                    Retry
                  </button>
                </div>
              ) : memories.length === 0 ? (
                <div className="py-10 text-center rounded-lg border border-dashed border-[var(--rule-strong)] bg-[var(--canvas)]/50">
                  <Brain className="w-5 h-5 mx-auto text-[var(--ink-muted)] mb-2" />
                  <p className="text-[13px] font-medium text-[var(--ink)]">No saved memories yet</p>
                  <p className="text-[12px] text-[var(--ink-muted)] mt-0.5">
                    Add a note above or ask Scopilot to remember something.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/60">
                  {memories.map((item) => (
                    <li
                      key={item.memoryId}
                      className="px-3.5 py-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[10.5px] font-medium text-[var(--accent)] capitalize">
                            {item.category}
                          </span>
                          <span className="text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                            {formatTimestamp(item.updatedAt || item.createdAt)}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[var(--ink)] leading-relaxed break-words">
                          {item.content}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemory(item.memoryId)}
                        disabled={deletingMemoryId === item.memoryId}
                        aria-label="Delete memory"
                        title="Delete memory"
                        className="p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--status-denied)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors shrink-0"
                      >
                        {deletingMemoryId === item.memoryId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] text-[var(--ink-muted)]">
                  Recent actions and changes.
                </p>
                <button
                  type="button"
                  onClick={() => void fetchAudit()}
                  disabled={auditLoading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11.5px] font-medium text-[var(--ink-secondary)] disabled:opacity-50 transition-colors shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${auditLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {auditLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-[12.5px] text-[var(--ink-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading audit log…</span>
                </div>
              ) : auditError ? (
                <div
                  className="p-3.5 rounded-lg border text-[12.5px] flex items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'var(--alert-error-bg)',
                    borderColor: 'var(--alert-error-border)',
                    color: 'var(--alert-error-ink)',
                  }}
                >
                  <span>{auditError}</span>
                  <button
                    type="button"
                    onClick={() => void fetchAudit()}
                    className="px-2.5 py-1 rounded-md border border-current text-[11.5px] font-medium hover:opacity-80 shrink-0"
                  >
                    Retry
                  </button>
                </div>
              ) : auditEntries.length === 0 ? (
                <div className="py-10 text-center rounded-lg border border-dashed border-[var(--rule-strong)] bg-[var(--canvas)]/50">
                  <ClipboardList className="w-5 h-5 mx-auto text-[var(--ink-muted)] mb-2" />
                  <p className="text-[13px] font-medium text-[var(--ink)]">No action history yet</p>
                  <p className="text-[12px] text-[var(--ink-muted)] mt-0.5">
                    Proposed and confirmed actions will appear here with audit IDs.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/60">
                  {auditEntries.map((entry) => (
                    <div key={entry.auditId} className="px-3.5 py-3 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-full border text-[10.5px] font-medium"
                            style={getAuditBadgeStyle(entry.status)}
                          >
                            {entry.status}
                          </span>
                          <span className="font-mono text-[11.5px] font-medium text-[var(--ink)] truncate">
                            {entry.actionType}
                          </span>
                          {entry.targetId && (
                            <span className="text-[10.5px] font-mono text-[var(--ink-muted)]">
                              target: {entry.targetId}
                            </span>
                          )}
                        </div>
                        <span className="text-[10.5px] text-[var(--ink-muted)] tabular-nums shrink-0">
                          {formatTimestamp(entry.resolvedAt || entry.createdAt)}
                        </span>
                      </div>

                      <p className="text-[12px] text-[var(--ink-secondary)] leading-snug">
                        {entry.summary}
                      </p>

                      {entry.errorMessage && (
                        <p
                          className="text-[11.5px] leading-snug"
                          style={{ color: 'var(--alert-error-ink)' }}
                        >
                          {entry.errorMessage}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[var(--ink-muted)]">
                        <span>
                          Role:{' '}
                          <span className="text-[var(--ink-secondary)] font-medium">
                            {entry.effectiveRole}
                          </span>
                          {entry.userRole !== entry.effectiveRole && (
                            <span> (actual: {entry.userRole})</span>
                          )}
                        </span>
                        <span className="ml-auto font-mono" title={entry.auditId}>
                          #{entry.auditId.slice(0, 8)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'access' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/70 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] shrink-0">
                    <ShieldCheck className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[var(--ink)] truncate">
                      {capabilities?.scopeLabel || userRoleLabel || 'Role-Scoped Access'}
                    </div>
                    <div className="text-[12px] text-[var(--ink-muted)]">
                      {isPreviewingScope
                        ? `Previewing ${capabilities?.role} scope (signed in as ${capabilities?.actualRole})`
                        : `Active role: ${userRoleLabel || capabilities?.role || 'Current user'}`}
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full border border-[var(--rule-strong)] bg-[var(--surface)] text-[11px] font-medium text-[var(--ink-secondary)]">
                  Write Access: {settings.writeAccessEnabled ? 'Enabled' : 'Paused'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Authorized Scopes */}
                <div className="p-3.5 rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/50 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink)]">
                    <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Authorized Scopes</span>
                  </div>
                  {capabilities?.allowedScopes?.length ? (
                    <ul className="space-y-1.5">
                      {capabilities.allowedScopes.map((scope) => (
                        <li
                          key={scope}
                          className="flex items-start gap-2 text-[12px] text-[var(--ink-secondary)]"
                        >
                          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--status-approved)] shrink-0" />
                          <span>{scope}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[12px] text-[var(--ink-muted)]">
                      Scope details will appear once capabilities load.
                    </p>
                  )}
                </div>

                {/* Restricted Scopes */}
                <div className="p-3.5 rounded-lg border border-[var(--rule)] bg-[var(--canvas)]/50 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ink)]">
                    <Lock className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                    <span>Restricted Scopes</span>
                  </div>
                  {capabilities?.restrictedScopes?.length ? (
                    <ul className="space-y-1.5">
                      {capabilities.restrictedScopes.map((scope) => (
                        <li
                          key={scope}
                          className="flex items-start gap-2 text-[12px] text-[var(--ink-muted)]"
                        >
                          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--rule-strong)] shrink-0" />
                          <span>{scope}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[12px] text-[var(--ink-muted)]">
                      No additional scope restrictions apply to this role.
                    </p>
                  )}
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)]/50 text-[11.5px] text-[var(--ink-muted)] leading-relaxed">
                Actions are checked against your role and recorded in the Audit Log.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

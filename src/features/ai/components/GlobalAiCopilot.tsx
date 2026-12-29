import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ListPlus,
  Maximize2,
  Paperclip,
  Pause,
  Play,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient, type CopilotAskPayload } from '../../../shared/api/apiClient';
import { SECTION_PATHS } from '../../../shared/routing/routes';
import type { AppSection, AuthUser, UserRole } from '../../../shared/types/healthcare';
import { RoleScopeBadgeSwitcher } from '../../../shared/ui/RoleBadge';
import { ROLE_LABELS } from '../../../shared/utils/formatters';
import { CopilotAssistantTurn } from './CopilotAssistantTurn';
import { CopilotSettingsModal } from './CopilotSettingsModal';
import { SlashCommandMenu } from './SlashCommandMenu';
import type {
  CopilotActionProposal,
  CopilotAttachment,
  CopilotCapabilities,
  CopilotMessage,
  CopilotResponse,
} from '../types';
import { useCopilotSettings } from '../utils/copilotSettings';
import {
  filterSlashCommands,
  isSlashCommandQuery,
  type SlashCommandDef,
} from '../utils/slashCommands';

interface GlobalAiCopilotProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  activeSection: AppSection;
}

const SECTION_PROMPTS: Record<AppSection, string[]> = {
  dashboard: [
    'How is our clinic performing right now?',
    'What is our current pre-authorization status breakdown?',
    'Draft a quick shift handoff summary',
  ],
  registration: [
    'How many patients were registered via AI vs Manual?',
    'Which insurance providers appear most in our records?',
    'Give me a quick overview of recent patient registrations',
  ],
  demographics: [
    'Summarize our active patient demographics',
    'Which patients have documented allergies?',
    'Chart active patients by gender',
  ],
  'pre-authorization': [
    'Are there any urgent or pending pre-authorizations?',
    'Summarize recent pre-authorization requests',
    'Chart pre-authorizations by status',
  ],
  'doctor-panel': [
    'Summarize all pending pre-authorizations awaiting review',
    'Which active patients have documented allergies?',
    'Compare pre-authorization urgency levels',
  ],
  hrms: [
    'Who are our active staff and what is monthly payroll?',
    'Are there any pending leave requests?',
    'Show monthly payroll by department',
  ],
  'admin-users': [
    'Give me an overview of patients, pre-auths, and HRMS',
    'How many active staff and users do we have?',
    'Build a 4-slide leadership summary deck',
  ],
  'patient-portal': [
    'Summarize my health profile and pre-authorizations',
    'Do I have any pending approvals right now?',
    'Create a PDF summary for my records',
  ],
  scopilot: [
    'What data can you help me with?',
    'Give me a quick summary of live activity',
    'Any pending items that need attention?',
  ],
};

const TEXT_EXTENSIONS = /\.(txt|md|csv|json|log)$/i;
const BINARY_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function GlobalAiCopilot({
  open,
  onClose,
  user,
  activeSection,
}: GlobalAiCopilotProps) {
  const navigate = useNavigate();
  const { settings, updateSettings, resetSettings } = useCopilotSettings();
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [scopeRole, setScopeRole] = useState<UserRole>(user.role);
  const [capabilities, setCapabilities] = useState<CopilotCapabilities | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<CopilotAttachment | null>(null);
  const [promptQueue, setPromptQueue] = useState<
    Array<{ id: string; content: string; attachment: CopilotAttachment | null }>
  >([]);
  const [queuePaused, setQueuePaused] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const stoppedManuallyRef = useRef(false);

  const slashCommands = useMemo(
    () =>
      isSlashCommandQuery(prompt)
        ? filterSlashCommands(prompt, scopeRole, settings.writeAccessEnabled)
        : [],
    [prompt, scopeRole, settings.writeAccessEnabled]
  );
  const showSlashMenu = !slashDismissed && isSlashCommandQuery(prompt) && slashCommands.length > 0;

  useEffect(() => {
    setSlashActiveIndex(0);
  }, [prompt]);

  const handleSelectSlashCommand = useCallback((cmd: SlashCommandDef) => {
    setPrompt(cmd.template);
    setSlashDismissed(true);
    setSlashActiveIndex(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const pos = cmd.template.length;
        el.setSelectionRange(pos, pos);
      }
    });
  }, []);

  useEffect(() => {
    if (!open) {
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      setStreamingMessageId(null);
      setLoading(false);
      setQueuePaused((prev) => (prev ? prev : promptQueue.length > 0));
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const caps = await apiClient.getCopilotCapabilities(scopeRole, controller.signal);
        setCapabilities(caps);
      } catch {
        // Ignore transient errors
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scopeRole]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open || settingsOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (showSlashMenu) {
          setSlashDismissed(true);
          return;
        }
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, settingsOpen, showSlashMenu, onClose]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error('Please upload a file smaller than 10 MB.');
      return;
    }

    try {
      if (BINARY_MIMES.has(file.type)) {
        const base64 = await readFileAsBase64(file);
        setAttachment({
          name: file.name,
          mimeType: file.type,
          base64,
          sizeBytes: file.size,
        });
        toast.success(`Attached ${file.name}`);
      } else if (TEXT_EXTENSIONS.test(file.name) || file.type.startsWith('text/')) {
        const text = (await file.text()).slice(0, 30000);
        setAttachment({
          name: file.name,
          mimeType: file.type || 'text/plain',
          text,
          sizeBytes: file.size,
        });
        toast.success(`Attached ${file.name}`);
      } else {
        toast.error('Supported files: PDF, PNG, JPEG, WEBP, CSV, TXT, MD, JSON.');
      }
    } catch {
      toast.error('Unable to read the selected file.');
    }
  }

  function stopCurrentGeneration() {
    if (!loading) return;
    stoppedManuallyRef.current = true;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    if (promptQueue.length > 0) {
      setQueuePaused(true);
    }
    const activeStreamId = streamingMessageId;
    setStreamingMessageId(null);
    setLoading(false);
    if (activeStreamId) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === activeStreamId && !m.content.trim()
            ? { ...m, content: 'Generation stopped.' }
            : m
        )
      );
    }
    toast.info(
      promptQueue.length > 0
        ? 'Stopped. Queue paused so you can review before continuing.'
        : 'Generation stopped.'
    );
  }

  function enqueuePrompt(content: string, att: CopilotAttachment | null) {
    const clean = content.trim();
    if (!clean) return;
    setPromptQueue((prev) => [
      ...prev,
      {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        content: clean,
        attachment: att,
      },
    ]);
    setPrompt('');
    setAttachment(null);
  }

  async function sendPrompt(textOverride?: string, attachmentOverride?: CopilotAttachment | null) {
    const content = (textOverride ?? prompt).trim();
    if (!content) return;

    const currentAttachment = attachmentOverride !== undefined ? attachmentOverride : attachment;
    if (loading) {
      enqueuePrompt(content, currentAttachment);
      return;
    }

    stoppedManuallyRef.current = false;
    const userMsg: CopilotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content,
      attachmentName: currentAttachment?.name,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setAttachment(null);
    setLoading(true);

    const payload: CopilotAskPayload = {
      prompt: content,
      conversationId: conversationId ?? undefined,
      activeSection,
      scopeRole,
      attachmentName: currentAttachment?.name,
      attachmentMimeType: currentAttachment?.mimeType,
      attachmentBase64: currentAttachment?.base64,
      attachmentText: currentAttachment?.text,
      settings,
    };

    const appendNonStreamFallback = async () => {
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      const response = await apiClient.askGlobalCopilot(payload, controller.signal);
      if (controller.signal.aborted || stoppedManuallyRef.current) return;
      if (response.conversationId) {
        setConversationId(response.conversationId);
      }
      const assistantMsg: CopilotMessage = {
        id: response.messageId ?? `a-${Date.now()}`,
        role: 'assistant',
        content: response.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        response,
        isNew: true,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    };

    try {
      if (settings.streamingEnabled) {
        streamAbortRef.current?.abort();
        const controller = new AbortController();
        streamAbortRef.current = controller;

        const streamId = `stream-${Date.now()}`;
        const streamTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        let receivedAnyText = false;
        let finished = false;
        let streamError: Error | null = null;

        setStreamingMessageId(streamId);
        setMessages((prev) => [
          ...prev,
          {
            id: streamId,
            role: 'assistant',
            content: '',
            timestamp: streamTime,
            isNew: false,
          },
        ]);

        await apiClient.streamGlobalCopilot(
          payload,
          {
            onMeta: (meta) => {
              if (meta.conversationId) {
                setConversationId(meta.conversationId);
              }
            },
            onDelta: (delta) => {
              if (!delta) return;
              receivedAnyText = true;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === streamId ? { ...m, content: m.content + delta } : m
                )
              );
            },
            onDone: (finalResponse: CopilotResponse) => {
              finished = true;
              if (finalResponse.conversationId) {
                setConversationId(finalResponse.conversationId);
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === streamId
                    ? {
                        id: finalResponse.messageId ?? streamId,
                        role: 'assistant',
                        content: finalResponse.reply,
                        timestamp: streamTime,
                        response: finalResponse,
                        isNew: false,
                      }
                    : m
                )
              );
              setStreamingMessageId(null);
            },
            onError: (err) => {
              streamError = err;
            },
          },
          controller.signal
        );

        if (controller.signal.aborted || stoppedManuallyRef.current) return;

        if (!finished && streamError) {
          setStreamingMessageId(null);
          if (!receivedAnyText) {
            setMessages((prev) => prev.filter((m) => m.id !== streamId));
            await appendNonStreamFallback();
          } else {
            throw streamError;
          }
        } else if (!finished) {
          setStreamingMessageId(null);
        }
      } else {
        await appendNonStreamFallback();
      }
    } catch (err: unknown) {
      if (stoppedManuallyRef.current) return;
      const message = err instanceof Error ? err.message : 'Scopilot request failed.';
      toast.error(message);
      setStreamingMessageId(null);
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: `Could not complete request: ${message}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const handleProposalUpdated = useCallback(
    (targetMessageId: string, updated: CopilotActionProposal) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== targetMessageId && m.response?.messageId !== targetMessageId) {
            return m;
          }
          if (!m.response) return m;
          return {
            ...m,
            response: {
              ...m.response,
              proposedAction: updated,
              proposedActions:
                m.response.proposedActions && m.response.proposedActions.length === 1
                  ? [updated]
                  : m.response.proposedActions,
            },
          };
        })
      );
    },
    []
  );

  const handleBatchUpdated = useCallback(
    (targetMessageId: string, updated: CopilotActionProposal[]) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== targetMessageId && m.response?.messageId !== targetMessageId) {
            return m;
          }
          if (!m.response) return m;
          return {
            ...m,
            response: {
              ...m.response,
              proposedActions: updated,
              proposedAction: updated.length === 1 ? updated[0] : m.response.proposedAction,
            },
          };
        })
      );
    },
    []
  );

  const handleServerExport = useCallback(
    async (msg: CopilotMessage, format: 'md' | 'json') => {
      try {
        await apiClient.exportCopilotServerReport({
          title: msg.response?.reportTitle || 'Scopilot Report',
          content: msg.response?.reply ?? msg.content,
          format,
          conversationId: conversationId ?? msg.response?.conversationId ?? undefined,
        });
        toast.success(`Server report (.${format}) downloaded.`);
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Server report export failed.');
      }
    },
    [conversationId]
  );

  const handleTypingProgress = useCallback(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, []);

  // Auto-dispatch next queued prompt when open, idle, and queue is not paused
  useEffect(() => {
    if (!open || loading || queuePaused || promptQueue.length === 0) return;
    const [next, ...rest] = promptQueue;
    setPromptQueue(rest);
    void sendPrompt(next.content, next.attachment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loading, queuePaused, promptQueue]);

  if (!open) return null;

  const quickPrompts = SECTION_PROMPTS[activeSection] ?? SECTION_PROMPTS.dashboard;

  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        className="fixed inset-0 bg-[var(--scrim)]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="Scopilot"
        className="relative z-10 w-full max-w-[620px] h-full bg-[var(--surface)] border-l border-[var(--rule)] flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--rule)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-md bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="text-sm font-semibold text-[var(--ink)] truncate">
                  Scopilot
                </div>
                <RoleScopeBadgeSwitcher
                  actualRole={user.role}
                  activeRole={scopeRole}
                  compact
                  onChange={(next) => {
                    setScopeRole(next);
                    toast.info(`Scopilot scope set to ${ROLE_LABELS[next]}.`);
                  }}
                />
              </div>
              <div className="text-[10px] text-[var(--ink-muted)] truncate mt-0.5">
                Saved to history
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                const target = conversationId
                  ? `${SECTION_PATHS.scopilot}?c=${encodeURIComponent(conversationId)}`
                  : SECTION_PATHS.scopilot;
                navigate(target);
              }}
              title="Open full-screen Scopilot"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-sm border border-[var(--rule)] text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Full Screen</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open Scopilot settings"
              title="Scopilot settings"
              className="p-1.5 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  streamAbortRef.current?.abort();
                  streamAbortRef.current = null;
                  stoppedManuallyRef.current = false;
                  setStreamingMessageId(null);
                  setLoading(false);
                  setPromptQueue([]);
                  setQueuePaused(false);
                  setMessages([]);
                  setConversationId(null);
                }}
                title="Start new conversation"
                className="p-1.5 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Scopilot"
              className="p-1.5 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Preview Scope Banner */}
        {scopeRole !== user.role && (
          <div className="px-5 py-1.5 border-b border-violet-500/25 bg-violet-500/10 text-violet-800 dark:text-violet-200 text-[11px] flex items-center justify-between gap-2 shrink-0">
            <span className="truncate">
              Previewing as <strong>{ROLE_LABELS[scopeRole]}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setScopeRole(user.role);
                toast.info(`Returned to ${ROLE_LABELS[user.role]} scope.`);
              }}
              className="px-2 py-0.5 rounded-sm bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 font-medium whitespace-nowrap transition-colors"
            >
              Exit Preview
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-4 py-4">
              <div className="space-y-1 px-0.5">
                <p className="text-sm font-medium text-[var(--ink)]">
                  How can I help?
                </p>
                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  Ask about patients, pre-authorizations, or staff payroll. You can also attach a PDF, image, CSV, or text file.
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[var(--ink-muted)]">
                  Suggestions
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {quickPrompts.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendPrompt(q)}
                      className="text-left px-3.5 py-2.5 rounded-md border border-[var(--rule)] bg-[var(--canvas)] hover:border-[var(--accent)] hover:bg-[var(--accent-tint)]/50 text-xs text-[var(--ink)] transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex flex-col gap-1 items-end">
                <div className="max-w-[82%] rounded-2xl rounded-br-sm px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap bg-[var(--accent)] text-white shadow-xs">
                  {msg.attachmentName && (
                    <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-white/15 text-[10px] font-mono">
                      <Paperclip className="w-3 h-3" />
                      <span>{msg.attachmentName}</span>
                    </div>
                  )}
                  <div>{msg.content}</div>
                </div>
                <span className="text-[10px] text-[var(--ink-muted)] px-1">{msg.timestamp}</span>
              </div>
            ) : (
              <CopilotAssistantTurn
                key={msg.id}
                message={msg}
                compact
                isStreaming={streamingMessageId === msg.id}
                conversationId={conversationId}
                messageId={msg.response?.messageId ?? msg.id}
                scopeRole={scopeRole}
                onFollowUp={(f) => void sendPrompt(f)}
                onTypingProgress={handleTypingProgress}
                onProposalUpdated={handleProposalUpdated}
                onBatchUpdated={handleBatchUpdated}
                onServerExport={(m, fmt) => void handleServerExport(m, fmt)}
              />
            )
          )}

          {loading && !streamingMessageId && (
            <div className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] px-1 py-2">
              <div className="w-3.5 h-3.5 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
              <span>Thinking…</span>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt();
          }}
          className="p-4 border-t border-[var(--rule)] bg-[var(--surface)] space-y-2.5"
        >
          {promptQueue.length > 0 && (
            <div className="rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] overflow-hidden">
              <div className="px-3 py-1.5 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[var(--ink-secondary)]">
                  Queued ({promptQueue.length})
                  {queuePaused ? ' · Paused' : ''}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setQueuePaused((p) => !p)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--rule)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[10.5px] font-medium text-[var(--ink)] transition-colors"
                  >
                    {queuePaused ? (
                      <>
                        <Play className="w-2.5 h-2.5" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-2.5 h-2.5" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptQueue([])}
                    className="px-1.5 py-0.5 rounded text-[10.5px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <ul className="divide-y divide-[var(--rule)] max-h-32 overflow-y-auto">
                {promptQueue.map((item, idx) => (
                  <li
                    key={item.id}
                    className="px-3 py-1.5 flex items-center gap-2 text-[11.5px] text-[var(--ink-secondary)]"
                  >
                    <span className="font-mono text-[10px] text-[var(--ink-muted)] w-4 shrink-0">
                      {idx + 1}.
                    </span>
                    <span className="flex-1 min-w-0 truncate text-[var(--ink)]">
                      {item.content}
                    </span>
                    {item.attachment && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent)] text-[10px] shrink-0">
                        <Paperclip className="w-2.5 h-2.5" />
                        <span className="max-w-[80px] truncate">{item.attachment.name}</span>
                      </span>
                    )}
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPromptQueue((prev) => {
                            const copy = [...prev];
                            [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                            return copy;
                          })
                        }
                        title="Move up"
                        aria-label="Move queued prompt up"
                        className="p-0.5 rounded text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setPromptQueue((prev) => prev.filter((q) => q.id !== item.id))
                      }
                      title="Remove from queue"
                      aria-label="Remove queued prompt"
                      className="p-0.5 rounded text-[var(--ink-muted)] hover:text-rose-500 hover:bg-[var(--surface-hover)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {attachment && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-sm bg-[var(--accent-tint)] border border-[var(--accent-border)] text-xs text-[var(--accent)]">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Paperclip className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{attachment.name}</span>
              </span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Remove attachment"
                className="p-0.5 hover:opacity-75"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="relative flex items-end gap-2">
            {showSlashMenu && (
              <SlashCommandMenu
                id="global-copilot-slash-menu"
                commands={slashCommands}
                activeIndex={Math.min(slashActiveIndex, slashCommands.length - 1)}
                onSelect={handleSelectSlashCommand}
                onHover={setSlashActiveIndex}
              />
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt,.md,.json"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach PDF, image, CSV, or text file"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] transition-colors"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSlashDismissed(false);
                setSlashActiveIndex(0);
                if (!isSlashCommandQuery(prompt)) {
                  setPrompt('/');
                }
                textareaRef.current?.focus();
              }}
              title="Insert slash command (/)"
              aria-label="Insert slash command"
              aria-expanded={showSlashMenu}
              aria-controls="global-copilot-slash-menu"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] font-mono text-sm font-semibold text-[var(--ink-secondary)] hover:text-[var(--accent)] transition-colors"
            >
              /
            </button>
            <textarea
              ref={textareaRef}
              rows={1}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                setSlashDismissed(false);
              }}
              onKeyDown={(e) => {
                if (showSlashMenu) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSlashActiveIndex((prev) => (prev + 1) % slashCommands.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSlashActiveIndex(
                      (prev) => (prev - 1 + slashCommands.length) % slashCommands.length
                    );
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setSlashDismissed(true);
                    return;
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault();
                    const chosen =
                      slashCommands[Math.min(slashActiveIndex, slashCommands.length - 1)];
                    if (chosen) {
                      handleSelectSlashCommand(chosen);
                    }
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt();
                }
              }}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showSlashMenu}
              aria-controls={showSlashMenu ? 'global-copilot-slash-menu' : undefined}
              placeholder="Ask Scopilot or type / for commands…"
              className="min-h-[40px] max-h-28 flex-1 resize-none rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 py-2.5 text-xs leading-5 text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
            />
            {loading && (
              <button
                type="button"
                onClick={stopCurrentGeneration}
                title="Stop current generation"
                aria-label="Stop current generation"
                className="h-10 px-3 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-sm border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-medium transition-colors"
              >
                <Square className="w-3 h-3 fill-current" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            )}
            <button
              type="submit"
              disabled={!prompt.trim()}
              title={loading ? 'Queue prompt to run after current response' : 'Send prompt'}
              className="h-10 px-4 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-sm bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-50 text-white text-xs font-medium transition-colors"
            >
              {loading ? <ListPlus className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{loading ? 'Queue' : 'Send'}</span>
            </button>
          </div>
        </form>
      </aside>

      <CopilotSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        onResetSettings={resetSettings}
        capabilities={capabilities}
        userRoleLabel={ROLE_LABELS[scopeRole]}
      />
    </div>
  );
}

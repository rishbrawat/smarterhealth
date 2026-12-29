import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ListPlus,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient, type CopilotAskPayload } from '../../../shared/api/apiClient';
import type { UserRole } from '../../../shared/types/healthcare';
import { ROLE_LABELS } from '../../../shared/utils/formatters';
import { useAuth } from '../../auth/AuthContext';
import { CopilotAssistantTurn } from '../components/CopilotAssistantTurn';
import { CopilotSettingsModal } from '../components/CopilotSettingsModal';
import { SlashCommandMenu } from '../components/SlashCommandMenu';
import type {
  CopilotActionProposal,
  CopilotAttachment,
  CopilotCapabilities,
  CopilotConversationSummary,
  CopilotMessage,
  CopilotResponse,
} from '../types';
import { useCopilotSettings } from '../utils/copilotSettings';
import {
  filterSlashCommands,
  isSlashCommandQuery,
  type SlashCommandDef,
} from '../utils/slashCommands';

const TEXT_EXTENSIONS = /\.(txt|md|csv|json|log)$/i;
const BINARY_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

const WARM_SUBTITLES = [
  'Hope your day is going smoothly. Let’s get started?',
  'Ready when you are. What’s on your mind today?',
  'Take it easy — what would you like to look into?',
  'Glad you’re here. How can I help right now?',
  'Let’s get started? Ask me anything you need.',
  'Need a quick answer or a deeper look? I’m here.',
];

function getFirstName(fullName?: string | null, email?: string | null): string {
  const fromName = fullName?.trim().split(/\s+/)[0];
  if (fromName) {
    return fromName.charAt(0).toUpperCase() + fromName.slice(1);
  }
  const fromEmail = email?.split('@')[0]?.replace(/[._-]+/g, ' ').trim().split(/\s+/)[0];
  if (fromEmail) {
    return fromEmail.charAt(0).toUpperCase() + fromEmail.slice(1);
  }
  return 'there';
}

function getTimeGreeting(name: string): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return `Good morning, ${name}.`;
  if (hour >= 12 && hour < 17) return `Good afternoon, ${name}.`;
  if (hour >= 17 && hour < 21) return `Good evening, ${name}.`;
  return `Working late, ${name}?`;
}

function pickRandomSubtitle(): string {
  return WARM_SUBTITLES[Math.floor(Math.random() * WARM_SUBTITLES.length)];
}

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

function parseUtcDate(iso: string): Date {
  const trimmed = iso.trim();
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const isIsoDate = /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed);
  const normalized = isIsoDate && !hasTimezone ? `${trimmed.replace(' ', 'T')}Z` : trimmed;
  return new Date(normalized);
}

function formatMessageTime(isoOrText: string): string {
  const date = parseUtcDate(isoOrText);
  if (Number.isNaN(date.getTime())) return isoOrText;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeDate(iso: string): string {
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getCompactScopeLabel(role: UserRole): string {
  switch (role) {
    case 'Admin':
      return 'Full Access';
    case 'Doctor':
      return 'Clinical';
    case 'FrontDesk':
      return 'Front Desk';
    case 'Patient':
    default:
      return 'Personal';
  }
}

export function ScopilotPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings, updateSettings, resetSettings } = useCopilotSettings();

  const actualRole: UserRole = user?.role ?? 'Patient';
  const scopeRole: UserRole = actualRole;
  const [capabilities, setCapabilities] = useState<CopilotCapabilities | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [conversations, setConversations] = useState<CopilotConversationSummary[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    searchParams.get('c')
  );
  const [activeTitle, setActiveTitle] = useState<string>('New conversation');
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(true);
  const [historySearch, setHistorySearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [prompt, setPrompt] = useState('');
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [sending, setSending] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<CopilotAttachment | null>(null);
  const [promptQueue, setPromptQueue] = useState<
    Array<{ id: string; content: string; attachment: CopilotAttachment | null }>
  >([]);
  const [queuePaused, setQueuePaused] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const stoppedManuallyRef = useRef(false);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  const refreshConversations = useCallback(async (signal?: AbortSignal) => {
    try {
      const list = await apiClient.getCopilotConversations(signal);
      setConversations(list);
    } catch {
      // Ignore abort / transient errors
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const caps = await apiClient.getCopilotCapabilities(scopeRole, controller.signal);
        setCapabilities(caps);
      } catch {
        // Fallback silently
      }
    })();
    return () => controller.abort();
  }, [scopeRole]);

  useEffect(() => {
    const controller = new AbortController();
    void refreshConversations(controller.signal);
    return () => controller.abort();
  }, [refreshConversations]);

  const loadConversation = useCallback(async (conversationId: string) => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    stoppedManuallyRef.current = false;
    setStreamingMessageId(null);
    setSending(false);
    setPromptQueue([]);
    setQueuePaused(false);
    setLoadingMessages(true);
    setActiveConversationId(conversationId);
    setSearchParams({ c: conversationId }, { replace: true });
    try {
      const detail = await apiClient.getCopilotConversation(conversationId);
      setActiveTitle(detail.title);
      setMessages(
        detail.messages.map((m) => ({
          id: m.messageId,
          role: m.role,
          content: m.content,
          attachmentName: m.attachmentName ?? undefined,
          timestamp: formatMessageTime(m.createdAt),
          response: m.response ?? undefined,
        }))
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Unable to load conversation.');
      setActiveConversationId(null);
      setSearchParams({}, { replace: true });
      setMessages([]);
      setActiveTitle('New conversation');
    } finally {
      setLoadingMessages(false);
    }
  }, [setSearchParams]);

  // Auto-load conversation (?c=...) and pre-fill composer (?prompt=...) on mount
  useEffect(() => {
    const urlId = searchParams.get('c');
    const urlPrompt = searchParams.get('prompt');
    if (urlPrompt !== null) {
      if (urlPrompt.trim()) {
        setPrompt(urlPrompt);
        textareaRef.current?.focus();
      }
      const next = new URLSearchParams(searchParams);
      next.delete('prompt');
      setSearchParams(next, { replace: true });
    }
    if (urlId && messages.length === 0 && !loadingMessages) {
      void loadConversation(urlId);
    }
    // Only run on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  function startNewChat() {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    stoppedManuallyRef.current = false;
    setStreamingMessageId(null);
    setSending(false);
    setPromptQueue([]);
    setQueuePaused(false);
    setActiveConversationId(null);
    setActiveTitle('New conversation');
    setMessages([]);
    setAttachment(null);
    setWarmLine(pickRandomSubtitle());
    setSearchParams({}, { replace: true });
    textareaRef.current?.focus();
  }

  function stopCurrentGeneration() {
    if (!sending) return;
    stoppedManuallyRef.current = true;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    if (promptQueue.length > 0) {
      setQueuePaused(true);
    }
    const activeStreamId = streamingMessageId;
    setStreamingMessageId(null);
    setSending(false);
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
      { id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, content: clean, attachment: att },
    ]);
    setPrompt('');
    setAttachment(null);
  }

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
        setAttachment({ name: file.name, mimeType: file.type, base64, sizeBytes: file.size });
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

  async function sendPrompt(textOverride?: string, attachmentOverride?: CopilotAttachment | null) {
    const content = (textOverride ?? prompt).trim();
    if (!content) return;

    const currentAttachment = attachmentOverride !== undefined ? attachmentOverride : attachment;
    if (sending) {
      enqueuePrompt(content, currentAttachment);
      return;
    }

    stoppedManuallyRef.current = false;
    const optimisticId = `u-${Date.now()}`;
    const userMsg: CopilotMessage = {
      id: optimisticId,
      role: 'user',
      content,
      attachmentName: currentAttachment?.name,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setAttachment(null);
    setSending(true);

    const payload: CopilotAskPayload = {
      prompt: content,
      conversationId: activeConversationId ?? undefined,
      activeSection: 'scopilot',
      scopeRole,
      attachmentName: currentAttachment?.name,
      attachmentMimeType: currentAttachment?.mimeType,
      attachmentBase64: currentAttachment?.base64,
      attachmentText: currentAttachment?.text,
      settings,
    };

    const appendNonStreamFallback = async () => {
      const response = await apiClient.askGlobalCopilot(payload);
      if (response.conversationId) {
        setActiveConversationId(response.conversationId);
        setSearchParams({ c: response.conversationId }, { replace: true });
      }
      if (response.conversationTitle) {
        setActiveTitle(response.conversationTitle);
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
      void refreshConversations();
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
                setActiveConversationId(meta.conversationId);
                setSearchParams({ c: meta.conversationId }, { replace: true });
              }
              if (meta.conversationTitle) {
                setActiveTitle(meta.conversationTitle);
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
                setActiveConversationId(finalResponse.conversationId);
                setSearchParams({ c: finalResponse.conversationId }, { replace: true });
              }
              if (finalResponse.conversationTitle) {
                setActiveTitle(finalResponse.conversationTitle);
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
              void refreshConversations();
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
      setSending(false);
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
          title: msg.response?.reportTitle || activeTitle || 'Scopilot Report',
          content: msg.response?.reply ?? msg.content,
          format,
          conversationId: activeConversationId ?? undefined,
        });
        toast.success(`Server report (.${format}) downloaded.`);
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Server report export failed.');
      }
    },
    [activeConversationId, activeTitle]
  );

  async function handleRenameSubmit(conversationId: string) {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }

    try {
      const updated = await apiClient.renameCopilotConversation(conversationId, trimmed);
      setConversations((prev) =>
        prev.map((c) => (c.conversationId === conversationId ? updated : c))
      );
      if (activeConversationId === conversationId) {
        setActiveTitle(updated.title);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to rename conversation.');
    } finally {
      setEditingId(null);
    }
  }

  async function handleDeleteConversation(conversationId: string) {
    try {
      await apiClient.deleteCopilotConversation(conversationId);
      setConversations((prev) => prev.filter((c) => c.conversationId !== conversationId));
      if (activeConversationId === conversationId) {
        startNewChat();
      }
      toast.success('Conversation deleted.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete conversation.');
    } finally {
      setConfirmDeleteId(null);
    }
  }

  const handleTypingProgress = useCallback(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, []);

  // Auto-dispatch next queued prompt when idle and queue is not paused
  useEffect(() => {
    if (sending || queuePaused || promptQueue.length === 0) return;
    const [next, ...rest] = promptQueue;
    setPromptQueue(rest);
    void sendPrompt(next.content, next.attachment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending, queuePaused, promptQueue]);

  const filteredConversations = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview?.toLowerCase().includes(q) ?? false)
    );
  }, [conversations, historySearch]);

  const roleLabel = ROLE_LABELS[scopeRole] ?? 'User';
  const compactScopeLabel = getCompactScopeLabel(scopeRole);
  const writeAccessActive = settings.writeAccessEnabled && scopeRole !== 'Patient';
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
  const [warmLine, setWarmLine] = useState<string>(() => pickRandomSubtitle());
  const firstName = useMemo(
    () => getFirstName(user?.fullName, user?.email),
    [user?.fullName, user?.email]
  );
  const greetingLine = useMemo(() => getTimeGreeting(firstName), [firstName]);

  return (
    <div className="flex h-[calc(100vh-4rem)] w-full overflow-hidden bg-[var(--canvas)]">
      {/* Chat History Sidebar */}
      <aside
        className={`${
          historyOpen ? 'w-[280px] border-r border-[var(--rule)]' : 'w-0'
        } shrink-0 overflow-hidden transition-[width] duration-200 bg-[var(--surface)] flex flex-col`}
      >
        <div className="w-[280px] flex flex-col h-full">
          <div className="p-3.5 border-b border-[var(--rule)] space-y-2.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={startNewChat}
                className="flex-1 h-9 px-3 flex items-center justify-center gap-2 rounded-sm bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] text-white text-xs font-medium transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                title="Hide chat history"
                aria-label="Hide chat history"
                className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-sm border border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search history..."
                className="w-full h-8 pl-8 pr-7 text-xs rounded-sm border border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)]"
              />
              {historySearch && (
                <button
                  type="button"
                  onClick={() => setHistorySearch('')}
                  aria-label="Clear history search"
                  className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] absolute right-2 top-1/2 -translate-y-1/2 rounded-sm"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Saved History ({conversations.length})
            </div>

            {loadingConversations ? (
              <div className="space-y-1.5 p-1">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 rounded-sm bg-[var(--surface-hover)] animate-pulse" />
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="px-2.5 py-6 text-center text-xs text-[var(--ink-muted)]">
                {historySearch ? 'No matching chats.' : 'No saved chats yet. Ask a question to start.'}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isActive = conv.conversationId === activeConversationId;
                const isEditing = conv.conversationId === editingId;
                const isConfirmingDelete = conv.conversationId === confirmDeleteId;
                return (
                  <div
                    key={conv.conversationId}
                    className={`group rounded-sm transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-tint)] border border-[var(--accent-border)]'
                        : 'hover:bg-[var(--surface-hover)] border border-transparent'
                    }`}
                  >
                    {isEditing ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleRenameSubmit(conv.conversationId);
                        }}
                        className="flex items-center gap-1 p-1.5"
                      >
                        <input
                          autoFocus
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onBlur={() => void handleRenameSubmit(conv.conversationId)}
                          className="flex-1 min-w-0 h-7 px-2 text-xs rounded-sm border border-[var(--accent)] bg-[var(--canvas)] text-[var(--ink)] outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Save title"
                          className="p-1 text-[var(--accent)] hover:opacity-80"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-start gap-1.5 px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => void loadConversation(conv.conversationId)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <MessageSquare
                              className={`w-3 h-3 shrink-0 ${
                                isActive ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                              }`}
                            />
                            <span
                              className={`text-xs font-medium truncate ${
                                isActive ? 'text-[var(--accent)]' : 'text-[var(--ink)]'
                              }`}
                            >
                              {conv.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-[var(--ink-muted)]">
                            <span className="truncate">
                              {conv.messageCount} msg{conv.messageCount === 1 ? '' : 's'}
                            </span>
                            <span className="shrink-0">{formatRelativeDate(conv.updatedAt)}</span>
                          </div>
                        </button>
                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <span className="text-[9px] font-medium text-rose-600 pr-0.5">
                              Confirm?
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleDeleteConversation(conv.conversationId)}
                              title="Confirm delete"
                              aria-label="Confirm delete"
                              className="p-1 rounded-sm text-rose-600 hover:bg-rose-500/10"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              title="Cancel delete"
                              aria-label="Cancel delete"
                              className="p-1 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setEditingId(conv.conversationId);
                                setEditingTitle(conv.title);
                              }}
                              title="Rename"
                              className="p-1 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(conv.conversationId)}
                              title="Delete"
                              className="p-1 rounded-sm text-[var(--ink-muted)] hover:text-rose-600 hover:bg-[var(--surface)]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Compact Sidebar Footer */}
          <div className="h-11 px-3 border-t border-[var(--rule)] bg-[var(--canvas)]/40 flex items-center justify-between gap-2 shrink-0">
            <div
              className="flex items-center gap-2 min-w-0 text-[11px] font-medium text-[var(--ink-secondary)]"
              title={
                writeAccessActive
                  ? `${capabilities?.scopeLabel ?? roleLabel} · Write access enabled`
                  : `${capabilities?.scopeLabel ?? roleLabel} · Read-only`
              }
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span className="truncate">{compactScopeLabel}</span>
              <span
                aria-label={writeAccessActive ? 'Write access enabled' : 'Read-only mode'}
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  writeAccessActive ? 'bg-emerald-500' : 'bg-[var(--ink-muted)]/40'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open Scopilot settings"
              title="Scopilot settings"
              className="p-1.5 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Full-Screen Chat Area */}
      <div className="relative flex-1 flex flex-col min-w-0">
        {!historyOpen && (
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            title="Show chat history"
            aria-label="Show chat history"
            className="absolute top-3 left-3 z-10 h-8 w-8 inline-flex items-center justify-center rounded-sm border border-[var(--rule)] bg-[var(--surface)]/90 backdrop-blur-sm text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] shadow-xs transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 flex flex-col">
          <div
            className={`max-w-4xl w-full mx-auto ${
              !loadingMessages && messages.length === 0
                ? 'flex-1 flex items-center justify-center'
                : 'space-y-5'
            }`}
          >
            {loadingMessages ? (
              <div className="py-20 text-center space-y-2">
                <div className="w-5 h-5 mx-auto rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                <p className="text-xs text-[var(--ink-muted)]">Loading conversation history…</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="text-center space-y-2.5 max-w-lg mx-auto py-10 px-2">
                <p className="text-xs tracking-wide uppercase text-[var(--ink-muted)]">
                  Hello, {firstName}
                </p>
                <h2 className="font-[var(--font-display)] text-3xl sm:text-4xl font-normal tracking-tight text-[var(--ink)]">
                  {greetingLine}
                </h2>
                <p className="text-sm sm:text-[15px] text-[var(--ink-secondary)] leading-relaxed">
                  {warmLine}
                </p>
              </div>
            ) : (
              messages.map((msg) =>
                msg.role === 'user' ? (
                  <div key={msg.id} className="flex flex-col gap-1 items-end">
                    <div className="max-w-[78%] rounded-2xl rounded-br-sm px-4 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap bg-[var(--accent)] text-white shadow-xs">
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
                    isStreaming={streamingMessageId === msg.id}
                    conversationId={activeConversationId}
                    messageId={msg.response?.messageId ?? msg.id}
                    scopeRole={scopeRole}
                    onFollowUp={(f) => void sendPrompt(f)}
                    onTypingProgress={handleTypingProgress}
                    onProposalUpdated={handleProposalUpdated}
                    onBatchUpdated={handleBatchUpdated}
                    onServerExport={(m, fmt) => void handleServerExport(m, fmt)}
                  />
                )
              )
            )}

            {sending && !streamingMessageId && (
              <div className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] px-1 py-2">
                <div className="w-3.5 h-3.5 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                <span>Thinking…</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt();
          }}
          className="border-t border-[var(--rule)] bg-[var(--surface)] px-4 sm:px-8 py-3.5 shrink-0"
        >
          <div className="max-w-4xl mx-auto space-y-2">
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
                <ul className="divide-y divide-[var(--rule)] max-h-36 overflow-y-auto">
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
                          <span className="max-w-[90px] truncate">{item.attachment.name}</span>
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
                  id="scopilot-page-slash-menu"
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
                aria-controls="scopilot-page-slash-menu"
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
                aria-controls={showSlashMenu ? 'scopilot-page-slash-menu' : undefined}
                placeholder={`Ask Scopilot or type / for commands (${roleLabel} access)…`}
                className="min-h-[40px] max-h-32 flex-1 resize-none rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] px-3.5 py-2.5 text-xs sm:text-[13px] leading-5 text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
              />
              {sending && (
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
                title={sending ? 'Queue prompt to run after current response' : 'Send prompt'}
                className="h-10 px-4 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-sm bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-50 text-white text-xs font-medium transition-colors"
              >
                {sending ? <ListPlus className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{sending ? 'Queue' : 'Send'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      <CopilotSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        onResetSettings={resetSettings}
        capabilities={capabilities}
        userRoleLabel={roleLabel}
      />
    </div>
  );
}

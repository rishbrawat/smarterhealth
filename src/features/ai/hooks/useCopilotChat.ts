import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiClient, type CopilotAskPayload } from '../../../shared/api/apiClient';
import type { AppSection, UserRole } from '../../../shared/types/healthcare';
import type {
  CopilotActionProposal,
  CopilotAttachment,
  CopilotCapabilities,
  CopilotMessage,
} from '../types';
import { useCopilotSettings } from '../utils/copilotSettings';
import {
  filterSlashCommands,
  isSlashCommandQuery,
  type SlashCommandDef,
} from '../utils/slashCommands';
import {
  acknowledgeCopilotJob,
  clearCopilotActiveView,
  getRunningJobForChat,
  recordCopilotPrompt,
  setCopilotActiveView,
  startCopilotJob,
  stopCopilotJob,
  subscribeCopilotTurnComplete,
  useCopilotJobs,
  type CopilotJob,
} from './copilotJobStore';

const TEXT_EXTENSIONS = /\.(txt|md|markdown|csv|tsv|json|log)$/i;
const BINARY_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const BINARY_EXT_TO_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_ATTACHMENT_CHARS = 30000;

function resolveBinaryMimeType(file: File): string | null {
  if (BINARY_MIMES.has(file.type)) return file.type;
  const lower = file.name.toLowerCase();
  for (const [ext, mime] of Object.entries(BINARY_EXT_TO_MIME)) {
    if (lower.endsWith(ext)) return mime;
  }
  return null;
}

function resolveTextMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.tsv')) return 'text/tab-separated-values';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown';
  if (lower.endsWith('.json')) return 'application/json';
  return 'text/plain';
}

export interface QueuedCopilotPrompt {
  id: string;
  content: string;
  attachment: CopilotAttachment | null;
}

export interface CopilotConversationMetaUpdate {
  conversationId?: string | null;
  conversationTitle?: string | null;
}

export interface UseCopilotChatOptions {
  mode: 'page' | 'drawer';
  /** User's authenticated role. Used directly in page mode and as initial scope in drawer mode. */
  userRole: UserRole;
  /** Active application section sent with each prompt payload. */
  activeSection: AppSection;
  /** Controls capability fetching, active-view tracking, and queue auto-dispatch. */
  active?: boolean;
  /** Optional initial conversation ID (e.g., from URL query param `?c=...`). */
  initialConversationId?: string | null;
  /** Fallback report title for server-side exports. */
  reportTitleFallback?: string;
  /** Notified whenever the active chat receives conversation metadata (ID/title). */
  onConversationMeta?: (meta: CopilotConversationMetaUpdate) => void;
  /** Notified after ANY assistant turn completes (used by page mode to refresh sidebar history). */
  onTurnComplete?: (conversationId?: string | null) => void;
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

function currentTimestamp(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function makeDraftKey(): string {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function matchesChat(
  job: CopilotJob,
  conversationId: string | null,
  clientChatKey: string
): boolean {
  if (conversationId && job.conversationId === conversationId) return true;
  if (job.clientChatKey === clientChatKey) return true;
  return false;
}

export function useCopilotChat({
  mode,
  userRole,
  activeSection,
  active = true,
  initialConversationId = null,
  reportTitleFallback = 'Scopilot Report',
  onConversationMeta,
  onTurnComplete,
}: UseCopilotChatOptions) {
  const { settings, updateSettings, resetSettings } = useCopilotSettings();
  const { jobs, recentPrompts } = useCopilotJobs();

  const [drawerScopeRole, setDrawerScopeRole] = useState<UserRole>(userRole);
  const scopeRole: UserRole = mode === 'page' ? userRole : drawerScopeRole;

  const [capabilities, setCapabilities] = useState<CopilotCapabilities | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [conversationId, setConversationIdState] = useState<string | null>(initialConversationId);
  const [clientChatKey, setClientChatKey] = useState<string>(
    () => initialConversationId ?? makeDraftKey()
  );
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [attachment, setAttachment] = useState<CopilotAttachment | null>(null);
  const [promptQueuesByChat, setPromptQueuesByChat] = useState<
    Record<string, QueuedCopilotPrompt[]>
  >({});
  const [queuePausedByChat, setQueuePausedByChat] = useState<Record<string, boolean>>({});
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const draftBeforeHistoryRef = useRef('');

  const onConversationMetaRef = useRef(onConversationMeta);
  onConversationMetaRef.current = onConversationMeta;
  const onTurnCompleteRef = useRef(onTurnComplete);
  onTurnCompleteRef.current = onTurnComplete;
  const reportTitleFallbackRef = useRef(reportTitleFallback);
  reportTitleFallbackRef.current = reportTitleFallback;

  const setConversationId = useCallback((nextId: string | null) => {
    setConversationIdState(nextId);
    if (nextId) {
      setClientChatKey(nextId);
    } else {
      setClientChatKey(makeDraftKey());
    }
  }, []);

  const setScopeRole = useCallback(
    (next: UserRole) => {
      if (mode === 'drawer') {
        setDrawerScopeRole(next);
      }
    },
    [mode]
  );

  // Track which chat this view is currently showing so background completions notify properly
  useEffect(() => {
    if (!active) {
      clearCopilotActiveView(mode);
      return;
    }
    setCopilotActiveView(mode, conversationId, clientChatKey);
    return () => {
      clearCopilotActiveView(mode);
    };
  }, [active, mode, conversationId, clientChatKey]);

  // Subscribe to any background turn completion to refresh history sidebar
  useEffect(() => {
    return subscribeCopilotTurnComplete((convId) => {
      onTurnCompleteRef.current?.(convId);
    });
  }, []);

  // Fetch capabilities when active
  useEffect(() => {
    if (!active) return;

    const controller = new AbortController();
    void (async () => {
      try {
        const caps = await apiClient.getCopilotCapabilities(scopeRole, controller.signal);
        setCapabilities(caps);
      } catch {
        // Ignore abort / transient capability fetch errors
      }
    })();
    return () => controller.abort();
  }, [active, scopeRole]);

  // Find jobs belonging to the currently viewed chat
  const activeChatJobs = useMemo(
    () => jobs.filter((job) => matchesChat(job, conversationId, clientChatKey)),
    [jobs, conversationId, clientChatKey]
  );
  const runningJob = useMemo(
    () => activeChatJobs.find((job) => job.status === 'running') ?? null,
    [activeChatJobs]
  );

  const runningJobs = useMemo(
    () => jobs.filter((job) => job.status === 'running'),
    [jobs]
  );

  // Sync finished / errored / stopped jobs belonging to the active chat into visible messages
  useEffect(() => {
    for (const job of activeChatJobs) {
      if (job.status === 'running') {
        if (job.conversationId && !conversationId) {
          setConversationIdState(job.conversationId);
          onConversationMetaRef.current?.({
            conversationId: job.conversationId,
            conversationTitle: job.title,
          });
        }
        continue;
      }

      if (job.status === 'done' && job.finalResponse) {
        const finalResp = job.finalResponse;
        if (finalResp.conversationId && !conversationId) {
          setConversationIdState(finalResp.conversationId);
        }
        if (finalResp.conversationId || finalResp.conversationTitle) {
          onConversationMetaRef.current?.({
            conversationId: finalResp.conversationId,
            conversationTitle: finalResp.conversationTitle,
          });
        }

        setMessages((prev) => {
          const next = [...prev];
          if (!next.some((m) => m.id === job.userMessage.id)) {
            next.push(job.userMessage);
          }
          const finalMsgId = finalResp.messageId ?? job.assistantMessageId;
          const exists = next.some(
            (m) => m.id === finalMsgId || m.id === job.assistantMessageId
          );
          if (!exists) {
            next.push({
              id: finalMsgId,
              role: 'assistant',
              content: finalResp.reply,
              timestamp: job.timestamp,
              response: finalResp,
              isNew: false,
            });
          }
          return next;
        });
        acknowledgeCopilotJob(job.jobId);
      } else if (job.status === 'error') {
        const errMsg = job.errorMessage ?? 'Scopilot request failed.';
        if (active) {
          toast.error(errMsg);
        }
        setMessages((prev) => {
          const next = [...prev];
          if (!next.some((m) => m.id === job.userMessage.id)) {
            next.push(job.userMessage);
          }
          const errId = `e-${job.jobId}`;
          if (!next.some((m) => m.id === errId)) {
            next.push({
              id: errId,
              role: 'assistant',
              content: `Could not complete request: ${errMsg}`,
              timestamp: job.timestamp,
            });
          }
          return next;
        });
        acknowledgeCopilotJob(job.jobId);
      } else if (job.status === 'stopped') {
        setMessages((prev) => {
          const next = [...prev];
          if (!next.some((m) => m.id === job.userMessage.id)) {
            next.push(job.userMessage);
          }
          const stopId = job.assistantMessageId;
          if (!next.some((m) => m.id === stopId)) {
            next.push({
              id: stopId,
              role: 'assistant',
              content: job.assistantContent || 'Generation stopped.',
              timestamp: job.timestamp,
            });
          }
          return next;
        });
        acknowledgeCopilotJob(job.jobId);
      }
    }
  }, [active, activeChatJobs, conversationId]);

  // Visible messages seamlessly include the active chat's running job while it streams
  const visibleMessages = useMemo(() => {
    if (!runningJob) return messages;
    const next = [...messages];
    if (!next.some((m) => m.id === runningJob.userMessage.id)) {
      next.push(runningJob.userMessage);
    }
    if (!next.some((m) => m.id === runningJob.assistantMessageId)) {
      next.push({
        id: runningJob.assistantMessageId,
        role: 'assistant',
        content: runningJob.assistantContent,
        timestamp: runningJob.timestamp,
        isNew: false,
      });
    }
    return next;
  }, [messages, runningJob]);

  const loading = Boolean(runningJob);
  const streamingMessageId = runningJob?.assistantMessageId ?? null;
  const streamMode = runningJob?.streamMode ?? null;

  const promptQueue = promptQueuesByChat[clientChatKey] ?? [];
  const queuePaused = Boolean(queuePausedByChat[clientChatKey]);
  const promptQueueRef = useRef<QueuedCopilotPrompt[]>(promptQueue);
  promptQueueRef.current = promptQueue;

  // Auto-scroll when visible messages or loading state change
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages, loading]);

  // Combined deduplicated prompt history for ArrowUp recall (in-memory only, privacy-safe)
  const promptHistory = useMemo(() => {
    const result: string[] = [];
    const seen = new Set<string>();
    const combined = [
      ...recentPrompts,
      ...messages.filter((m) => m.role === 'user').map((m) => m.content),
    ];
    for (const raw of combined) {
      const clean = raw.trim();
      if (!clean) continue;
      if (seen.has(clean)) {
        const idx = result.indexOf(clean);
        if (idx >= 0) result.splice(idx, 1);
      } else {
        seen.add(clean);
      }
      result.push(clean);
    }
    return result;
  }, [messages, recentPrompts]);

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

  const handlePromptChange = useCallback((value: string) => {
    setPrompt(value);
    setSlashDismissed(false);
    setHistoryIndex(null);
  }, []);

  const openSlashMenu = useCallback(() => {
    setSlashDismissed(false);
    setSlashActiveIndex(0);
    setHistoryIndex(null);
    setPrompt((prev) => (isSlashCommandQuery(prev) ? prev : '/'));
    textareaRef.current?.focus();
  }, []);

  const handleSelectSlashCommand = useCallback((cmd: SlashCommandDef) => {
    setPrompt(cmd.template);
    setSlashDismissed(true);
    setSlashActiveIndex(0);
    setHistoryIndex(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const pos = cmd.template.length;
        el.setSelectionRange(pos, pos);
      }
    });
  }, []);

  const clearAttachment = useCallback(() => {
    setAttachment(null);
  }, []);

  const handleFileSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast.error('Please upload a file smaller than 10 MB.');
      return;
    }

    try {
      const binaryMime = resolveBinaryMimeType(file);
      if (binaryMime) {
        const base64 = await readFileAsBase64(file);
        setAttachment({
          name: file.name,
          mimeType: binaryMime,
          base64,
          sizeBytes: file.size,
        });
        toast.success(`Attached ${file.name}`);
      } else if (TEXT_EXTENSIONS.test(file.name) || file.type.startsWith('text/')) {
        const rawText = await file.text();
        const truncated = rawText.length > MAX_TEXT_ATTACHMENT_CHARS;
        setAttachment({
          name: file.name,
          mimeType: resolveTextMimeType(file),
          text: truncated ? rawText.slice(0, MAX_TEXT_ATTACHMENT_CHARS) : rawText,
          sizeBytes: file.size,
          truncated,
        });
        toast.success(
          truncated
            ? `Attached ${file.name} (first ${MAX_TEXT_ATTACHMENT_CHARS.toLocaleString()} chars)`
            : `Attached ${file.name}`
        );
      } else {
        toast.error('Supported files: PDF, PNG, JPEG, WEBP, CSV, TSV, TXT, MD, JSON.');
      }
    } catch {
      toast.error('Unable to read the selected file.');
    }
  }, []);

  const enqueuePrompt = useCallback(
    (content: string, att: CopilotAttachment | null) => {
      const clean = content.trim();
      if (!clean) return;
      setPromptQueuesByChat((prev) => ({
        ...prev,
        [clientChatKey]: [
          ...(prev[clientChatKey] ?? []),
          {
            id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            content: clean,
            attachment: att,
          },
        ],
      }));
      setPrompt('');
      setAttachment(null);
      setHistoryIndex(null);
    },
    [clientChatKey]
  );

  const toggleQueuePaused = useCallback(() => {
    setQueuePausedByChat((prev) => ({
      ...prev,
      [clientChatKey]: !prev[clientChatKey],
    }));
  }, [clientChatKey]);

  const clearQueue = useCallback(() => {
    setPromptQueuesByChat((prev) => ({
      ...prev,
      [clientChatKey]: [],
    }));
  }, [clientChatKey]);

  const moveQueuedPromptUp = useCallback(
    (index: number) => {
      if (index <= 0) return;
      setPromptQueuesByChat((prev) => {
        const list = prev[clientChatKey] ?? [];
        if (index >= list.length) return prev;
        const copy = [...list];
        [copy[index - 1], copy[index]] = [copy[index], copy[index - 1]];
        return { ...prev, [clientChatKey]: copy };
      });
    },
    [clientChatKey]
  );

  const removeQueuedPrompt = useCallback(
    (id: string) => {
      setPromptQueuesByChat((prev) => ({
        ...prev,
        [clientChatKey]: (prev[clientChatKey] ?? []).filter((item) => item.id !== id),
      }));
    },
    [clientChatKey]
  );

  /** Stops ONLY the currently viewed chat's active generation (does not affect other chats). */
  const stopCurrentGeneration = useCallback(() => {
    if (!runningJob) return;
    stopCopilotJob(runningJob.jobId);
    const hadQueued = promptQueueRef.current.length > 0;
    if (hadQueued) {
      setQueuePausedByChat((prev) => ({ ...prev, [clientChatKey]: true }));
    }
    toast.info(
      hadQueued
        ? 'Stopped. Queue paused so you can review before continuing.'
        : 'Generation stopped.'
    );
  }, [clientChatKey, runningJob]);

  /** Switches to a fresh draft chat while keeping any previous chat's job running in the background. */
  const resetChat = useCallback((options?: { clearAttachment?: boolean }) => {
    setConversationIdState(null);
    setClientChatKey(makeDraftKey());
    setMessages([]);
    setHistoryIndex(null);
    if (options?.clearAttachment) {
      setAttachment(null);
    }
  }, []);

  /** Switches back into an active background draft chat before it has a server conversationId. */
  const focusDraftJob = useCallback((job: CopilotJob) => {
    setConversationIdState(job.conversationId);
    setClientChatKey(job.clientChatKey);
    setMessages([]);
    setHistoryIndex(null);
  }, []);

  const sendPrompt = useCallback(
    (textOverride?: string, attachmentOverride?: CopilotAttachment | null) => {
      const content = (textOverride ?? prompt).trim();
      if (!content) return;

      const currentAttachment = attachmentOverride !== undefined ? attachmentOverride : attachment;
      if (getRunningJobForChat(conversationId, clientChatKey)) {
        enqueuePrompt(content, currentAttachment);
        return;
      }

      const timestamp = currentTimestamp();
      const userMsg: CopilotMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'user',
        content,
        attachmentName: currentAttachment?.name,
        timestamp,
      };

      setMessages((prev) => [...prev, userMsg]);
      setPrompt('');
      setAttachment(null);
      setHistoryIndex(null);
      draftBeforeHistoryRef.current = '';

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

      startCopilotJob({
        clientChatKey,
        conversationId,
        titleFallback:
          reportTitleFallbackRef.current && reportTitleFallbackRef.current !== 'New conversation'
            ? reportTitleFallbackRef.current
            : content.slice(0, 48),
        userMessage: userMsg,
        payload,
        streamingEnabled: settings.streamingEnabled,
        originScopeRole: scopeRole,
        timestamp,
      });
    },
    [activeSection, attachment, clientChatKey, conversationId, enqueuePrompt, prompt, scopeRole, settings]
  );

  const sendPromptRef = useRef(sendPrompt);
  sendPromptRef.current = sendPrompt;

  // Auto-dispatch next queued prompt for the active chat when idle and unpaused
  useEffect(() => {
    if (!active || loading || queuePaused || promptQueue.length === 0) return;
    const [next, ...rest] = promptQueue;
    setPromptQueuesByChat((prev) => ({ ...prev, [clientChatKey]: rest }));
    sendPromptRef.current(next.content, next.attachment);
  }, [active, clientChatKey, loading, queuePaused, promptQueue]);

  const placeCaretAtEnd = useCallback((text: string) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(text.length, text.length);
      }
    });
  }, []);

  const handleComposerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
          const chosen = slashCommands[Math.min(slashActiveIndex, slashCommands.length - 1)];
          if (chosen) {
            handleSelectSlashCommand(chosen);
          }
          return;
        }
      }

      const el = e.currentTarget;
      const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
      const atEnd =
        el.selectionStart === el.value.length && el.selectionEnd === el.value.length;

      // ArrowUp recalls previous sent prompts (from this chat & recent session chats)
      if (
        e.key === 'ArrowUp' &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        promptHistory.length > 0 &&
        (historyIndex !== null || atStart)
      ) {
        e.preventDefault();
        if (historyIndex === null) {
          draftBeforeHistoryRef.current = prompt;
          const nextIdx = promptHistory.length - 1;
          const recalled = promptHistory[nextIdx];
          setHistoryIndex(nextIdx);
          setPrompt(recalled);
          setSlashDismissed(true);
          placeCaretAtEnd(recalled);
        } else if (historyIndex > 0) {
          const nextIdx = historyIndex - 1;
          const recalled = promptHistory[nextIdx];
          setHistoryIndex(nextIdx);
          setPrompt(recalled);
          setSlashDismissed(true);
          placeCaretAtEnd(recalled);
        }
        return;
      }

      // ArrowDown walks forward through prompt history back to the unsent draft
      if (
        e.key === 'ArrowDown' &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        historyIndex !== null &&
        atEnd
      ) {
        e.preventDefault();
        if (historyIndex < promptHistory.length - 1) {
          const nextIdx = historyIndex + 1;
          const recalled = promptHistory[nextIdx];
          setHistoryIndex(nextIdx);
          setPrompt(recalled);
          placeCaretAtEnd(recalled);
        } else {
          const draft = draftBeforeHistoryRef.current;
          setHistoryIndex(null);
          setPrompt(draft);
          placeCaretAtEnd(draft);
        }
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendPrompt();
      }
    },
    [
      handleSelectSlashCommand,
      historyIndex,
      placeCaretAtEnd,
      prompt,
      promptHistory,
      sendPrompt,
      showSlashMenu,
      slashActiveIndex,
      slashCommands,
    ]
  );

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
          title: msg.response?.reportTitle || reportTitleFallbackRef.current || 'Scopilot Report',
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

  /** Remember loaded conversation prompts for ArrowUp recall across chat switches. */
  const seedPromptHistory = useCallback((items: string[]) => {
    for (const item of items) {
      recordCopilotPrompt(item);
    }
  }, []);

  return {
    // Settings & capabilities
    settings,
    updateSettings,
    resetSettings,
    settingsOpen,
    setSettingsOpen,
    scopeRole,
    setScopeRole,
    capabilities,

    // Conversation & messages
    conversationId,
    setConversationId,
    clientChatKey,
    messages: visibleMessages,
    setMessages,
    loading,
    streamingMessageId,
    streamMode,
    runningJobs,

    // Composer & slash commands
    prompt,
    setPrompt,
    handlePromptChange,
    slashCommands,
    showSlashMenu,
    slashActiveIndex,
    setSlashActiveIndex,
    setSlashDismissed,
    openSlashMenu,
    handleSelectSlashCommand,
    handleComposerKeyDown,

    // Attachments
    attachment,
    handleFileSelected,
    clearAttachment,

    // Prompt queue
    promptQueue,
    queuePaused,
    toggleQueuePaused,
    clearQueue,
    moveQueuedPromptUp,
    removeQueuedPrompt,

    // Actions & lifecycle
    sendPrompt,
    stopCurrentGeneration,
    resetChat,
    focusDraftJob,
    seedPromptHistory,
    handleProposalUpdated,
    handleBatchUpdated,
    handleServerExport,
    handleTypingProgress,

    // Refs
    fileInputRef,
    textareaRef,
    scrollEndRef,
  };
}

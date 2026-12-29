import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiClient, isAbortError, type CopilotAskPayload } from '../../../shared/api/apiClient';
import type { AppSection, UserRole } from '../../../shared/types/healthcare';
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

const TEXT_EXTENSIONS = /\.(txt|md|csv|json|log)$/i;
const BINARY_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_ATTACHMENT_CHARS = 30000;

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
  /** Controls capability fetching and queue auto-dispatch (always true for page; drawer `open`). */
  active?: boolean;
  /** Optional initial conversation ID (e.g., from URL query param `?c=...`). */
  initialConversationId?: string | null;
  /** Fallback report title for server-side exports. */
  reportTitleFallback?: string;
  /** Notified whenever streaming meta, completion, or fallback responses update conversation info. */
  onConversationMeta?: (meta: CopilotConversationMetaUpdate) => void;
  /** Notified after an assistant turn finishes (used by page mode to refresh sidebar history). */
  onTurnComplete?: () => void;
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

function readStreamMode(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || !('streamMode' in payload)) {
    return null;
  }
  const value = (payload as { streamMode?: unknown }).streamMode;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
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

  const [drawerScopeRole, setDrawerScopeRole] = useState<UserRole>(userRole);
  const scopeRole: UserRole = mode === 'page' ? userRole : drawerScopeRole;

  const [capabilities, setCapabilities] = useState<CopilotCapabilities | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(initialConversationId);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActiveIndex, setSlashActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [streamMode, setStreamMode] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<CopilotAttachment | null>(null);
  const [promptQueue, setPromptQueue] = useState<QueuedCopilotPrompt[]>([]);
  const [queuePaused, setQueuePaused] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const stoppedManuallyRef = useRef(false);
  const promptQueueRef = useRef<QueuedCopilotPrompt[]>(promptQueue);
  promptQueueRef.current = promptQueue;

  const onConversationMetaRef = useRef(onConversationMeta);
  onConversationMetaRef.current = onConversationMeta;
  const onTurnCompleteRef = useRef(onTurnComplete);
  onTurnCompleteRef.current = onTurnComplete;
  const reportTitleFallbackRef = useRef(reportTitleFallback);
  reportTitleFallbackRef.current = reportTitleFallback;

  const setScopeRole = useCallback(
    (next: UserRole) => {
      if (mode === 'drawer') {
        setDrawerScopeRole(next);
      }
    },
    [mode]
  );

  // Cleanup any in-flight request on unmount
  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
    };
  }, []);

  // Fetch capabilities when active & handle drawer close abort/pause
  useEffect(() => {
    if (!active) {
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
        streamAbortRef.current = null;
      }
      setStreamingMessageId((prev) => (prev === null ? prev : null));
      setStreamMode((prev) => (prev === null ? prev : null));
      setLoading((prev) => (prev ? false : prev));
      if (promptQueueRef.current.length > 0) {
        setQueuePaused(true);
      }
      return;
    }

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

  // Auto-scroll when messages or loading state change
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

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
  }, []);

  const openSlashMenu = useCallback(() => {
    setSlashDismissed(false);
    setSlashActiveIndex(0);
    setPrompt((prev) => (isSlashCommandQuery(prev) ? prev : '/'));
    textareaRef.current?.focus();
  }, []);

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
        const text = (await file.text()).slice(0, MAX_TEXT_ATTACHMENT_CHARS);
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
  }, []);

  const enqueuePrompt = useCallback((content: string, att: CopilotAttachment | null) => {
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
  }, []);

  const toggleQueuePaused = useCallback(() => {
    setQueuePaused((prev) => !prev);
  }, []);

  const clearQueue = useCallback(() => {
    setPromptQueue([]);
  }, []);

  const moveQueuedPromptUp = useCallback((index: number) => {
    if (index <= 0) return;
    setPromptQueue((prev) => {
      if (index >= prev.length) return prev;
      const copy = [...prev];
      [copy[index - 1], copy[index]] = [copy[index], copy[index - 1]];
      return copy;
    });
  }, []);

  const removeQueuedPrompt = useCallback((id: string) => {
    setPromptQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const abortActiveStream = useCallback(() => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    stoppedManuallyRef.current = false;
    setStreamingMessageId(null);
    setStreamMode(null);
    setLoading(false);
    setPromptQueue([]);
    setQueuePaused(false);
  }, []);

  const resetChat = useCallback(
    (options?: { clearAttachment?: boolean }) => {
      abortActiveStream();
      setConversationId(null);
      setMessages([]);
      if (options?.clearAttachment) {
        setAttachment(null);
      }
    },
    [abortActiveStream]
  );

  const stopCurrentGeneration = useCallback(() => {
    if (!loading) return;
    stoppedManuallyRef.current = true;
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    const hadQueued = promptQueueRef.current.length > 0;
    if (hadQueued) {
      setQueuePaused(true);
    }
    const activeStreamId = streamingMessageId;
    setStreamingMessageId(null);
    setStreamMode(null);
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
      hadQueued
        ? 'Stopped. Queue paused so you can review before continuing.'
        : 'Generation stopped.'
    );
  }, [loading, streamingMessageId]);

  const sendPrompt = useCallback(
    async (textOverride?: string, attachmentOverride?: CopilotAttachment | null) => {
      const content = (textOverride ?? prompt).trim();
      if (!content) return;

      const currentAttachment = attachmentOverride !== undefined ? attachmentOverride : attachment;
      if (loading) {
        enqueuePrompt(content, currentAttachment);
        return;
      }

      stoppedManuallyRef.current = false;
      setStreamMode(null);

      const userMsg: CopilotMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content,
        attachmentName: currentAttachment?.name,
        timestamp: currentTimestamp(),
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

      const applyConversationMeta = (meta: CopilotConversationMetaUpdate) => {
        if (meta.conversationId) {
          setConversationId(meta.conversationId);
        }
        onConversationMetaRef.current?.(meta);
      };

      const appendNonStreamFallback = async () => {
        streamAbortRef.current?.abort();
        const controller = new AbortController();
        activeController = controller;
        streamAbortRef.current = controller;
        const response = await apiClient.askGlobalCopilot(payload, controller.signal);
        if (controller.signal.aborted || stoppedManuallyRef.current) return;

        applyConversationMeta({
          conversationId: response.conversationId,
          conversationTitle: response.conversationTitle,
        });

        const assistantMsg: CopilotMessage = {
          id: response.messageId ?? `a-${Date.now()}`,
          role: 'assistant',
          content: response.reply,
          timestamp: currentTimestamp(),
          response,
          isNew: true,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        onTurnCompleteRef.current?.();
      };

      let activeController: AbortController | null = null;
      try {
        if (settings.streamingEnabled) {
          streamAbortRef.current?.abort();
          const controller = new AbortController();
          activeController = controller;
          streamAbortRef.current = controller;

          const streamId = `stream-${Date.now()}`;
          const streamTime = currentTimestamp();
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
                const nextMode = readStreamMode(meta);
                if (nextMode) {
                  setStreamMode(nextMode);
                }
                applyConversationMeta({
                  conversationId: meta.conversationId,
                  conversationTitle: meta.conversationTitle,
                });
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
                const finalMode = readStreamMode(finalResponse);
                if (finalMode) {
                  setStreamMode(finalMode);
                }
                applyConversationMeta({
                  conversationId: finalResponse.conversationId,
                  conversationTitle: finalResponse.conversationTitle,
                });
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
                onTurnCompleteRef.current?.();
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
        if (
          stoppedManuallyRef.current ||
          activeController?.signal.aborted ||
          streamAbortRef.current?.signal.aborted ||
          isAbortError(err)
        ) {
          return;
        }
        const message = err instanceof Error ? err.message : 'Scopilot request failed.';
        toast.error(message);
        setStreamingMessageId(null);
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content: `Could not complete request: ${message}`,
            timestamp: currentTimestamp(),
          },
        ]);
      } finally {
        if (!activeController || streamAbortRef.current === activeController) {
          setLoading(false);
        }
      }
    },
    [activeSection, attachment, conversationId, enqueuePrompt, loading, prompt, scopeRole, settings]
  );

  const sendPromptRef = useRef(sendPrompt);
  sendPromptRef.current = sendPrompt;

  // Auto-dispatch next queued prompt when active, idle, and queue is not paused
  useEffect(() => {
    if (!active || loading || queuePaused || promptQueue.length === 0) return;
    const [next, ...rest] = promptQueue;
    setPromptQueue(rest);
    void sendPromptRef.current(next.content, next.attachment);
  }, [active, loading, queuePaused, promptQueue]);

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
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void sendPrompt();
      }
    },
    [handleSelectSlashCommand, sendPrompt, showSlashMenu, slashActiveIndex, slashCommands]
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
    messages,
    setMessages,
    loading,
    streamingMessageId,
    streamMode,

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
    abortActiveStream,
    resetChat,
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

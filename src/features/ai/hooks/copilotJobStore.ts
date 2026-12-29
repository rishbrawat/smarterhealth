import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { apiClient, isAbortError, type CopilotAskPayload } from '../../../shared/api/apiClient';
import type { UserRole } from '../../../shared/types/healthcare';
import type { CopilotMessage, CopilotResponse } from '../types';

export type CopilotJobStatus = 'running' | 'done' | 'error' | 'stopped';

export interface CopilotJob {
  jobId: string;
  /** Stable key identifying the logical chat before and after a server conversationId exists. */
  clientChatKey: string;
  conversationId: string | null;
  title: string;
  userMessage: CopilotMessage;
  assistantMessageId: string;
  assistantContent: string;
  status: CopilotJobStatus;
  streamMode: string | null;
  finalResponse?: CopilotResponse;
  errorMessage?: string;
  timestamp: string;
  originScopeRole: UserRole;
  createdAt: number;
  controller: AbortController;
}

export interface CopilotJobSnapshot {
  jobs: CopilotJob[];
  recentPrompts: string[];
}

type Listener = () => void;
type OpenConversationHandler = (conversationId: string) => void;
type TurnCompleteListener = (conversationId: string | null) => void;

const MAX_RECENT_PROMPTS = 50;
const FINISHED_JOB_RETENTION_MS = 10 * 60 * 1000;

const jobs = new Map<string, CopilotJob>();
const recentPrompts: string[] = [];
const listeners = new Set<Listener>();
const turnCompleteListeners = new Set<TurnCompleteListener>();
const activeViews = new Map<string, { conversationId: string | null; clientChatKey: string | null }>();

let openConversationHandler: OpenConversationHandler | null = null;
let cachedSnapshot: CopilotJobSnapshot = { jobs: [], recentPrompts: [] };

function emit() {
  pruneStaleJobs();
  cachedSnapshot = {
    jobs: Array.from(jobs.values()).sort((a, b) => a.createdAt - b.createdAt),
    recentPrompts: [...recentPrompts],
  };
  for (const listener of listeners) {
    listener();
  }
}

function pruneStaleJobs() {
  const cutoff = Date.now() - FINISHED_JOB_RETENTION_MS;
  for (const [id, job] of jobs) {
    if (job.status !== 'running' && job.createdAt < cutoff) {
      jobs.delete(id);
    }
  }
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CopilotJobSnapshot {
  return cachedSnapshot;
}

function readStreamMode(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || !('streamMode' in payload)) {
    return null;
  }
  const value = (payload as { streamMode?: unknown }).streamMode;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isJobCurrentlyViewed(job: CopilotJob): boolean {
  for (const view of activeViews.values()) {
    if (job.conversationId && view.conversationId === job.conversationId) {
      return true;
    }
    if (view.clientChatKey && view.clientChatKey === job.clientChatKey) {
      return true;
    }
  }
  return false;
}

function notifyTurnComplete(conversationId: string | null) {
  for (const listener of turnCompleteListeners) {
    listener(conversationId);
  }
}

function truncatePreview(text: string, maxLen = 90): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen).trimEnd()}…`;
}

export function setCopilotOpenConversationHandler(handler: OpenConversationHandler | null): void {
  openConversationHandler = handler;
}

export function subscribeCopilotTurnComplete(listener: TurnCompleteListener): () => void {
  turnCompleteListeners.add(listener);
  return () => {
    turnCompleteListeners.delete(listener);
  };
}

export function setCopilotActiveView(
  viewKey: string,
  conversationId: string | null,
  clientChatKey: string | null
): void {
  activeViews.set(viewKey, { conversationId, clientChatKey });
}

export function clearCopilotActiveView(viewKey: string): void {
  activeViews.delete(viewKey);
}

export function recordCopilotPrompt(content: string): void {
  const clean = content.trim();
  if (!clean) return;
  if (recentPrompts[recentPrompts.length - 1] === clean) return;
  const existingIdx = recentPrompts.lastIndexOf(clean);
  if (existingIdx >= 0) {
    recentPrompts.splice(existingIdx, 1);
  }
  recentPrompts.push(clean);
  if (recentPrompts.length > MAX_RECENT_PROMPTS) {
    recentPrompts.splice(0, recentPrompts.length - MAX_RECENT_PROMPTS);
  }
  emit();
}

export function acknowledgeCopilotJob(jobId: string): void {
  if (jobs.delete(jobId)) {
    emit();
  }
}

export function stopCopilotJob(jobId: string): boolean {
  const job = jobs.get(jobId);
  if (!job || job.status !== 'running') return false;
  job.status = 'stopped';
  job.controller.abort();
  if (!job.assistantContent.trim()) {
    job.assistantContent = 'Generation stopped.';
  }
  emit();
  return true;
}

export function clearAllCopilotJobs(): void {
  for (const job of jobs.values()) {
    if (job.status === 'running') {
      job.controller.abort();
    }
  }
  jobs.clear();
  recentPrompts.length = 0;
  emit();
}

export function getRunningJobForChat(
  conversationId: string | null,
  clientChatKey: string
): CopilotJob | null {
  for (const job of jobs.values()) {
    if (job.status !== 'running') continue;
    if (conversationId && job.conversationId === conversationId) return job;
    if (job.clientChatKey === clientChatKey) return job;
  }
  return null;
}

export interface StartCopilotJobInput {
  clientChatKey: string;
  conversationId: string | null;
  titleFallback: string;
  userMessage: CopilotMessage;
  payload: CopilotAskPayload;
  streamingEnabled: boolean;
  originScopeRole: UserRole;
  timestamp: string;
}

export function startCopilotJob(input: StartCopilotJobInput): CopilotJob {
  const now = Date.now();
  const jobId = `job-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const controller = new AbortController();
  const job: CopilotJob = {
    jobId,
    clientChatKey: input.clientChatKey,
    conversationId: input.conversationId,
    title: input.titleFallback,
    userMessage: input.userMessage,
    assistantMessageId: `stream-${now}`,
    assistantContent: '',
    status: 'running',
    streamMode: null,
    timestamp: input.timestamp,
    originScopeRole: input.originScopeRole,
    createdAt: now,
    controller,
  };

  jobs.set(jobId, job);
  recordCopilotPrompt(input.userMessage.content);
  emit();

  void runJob(job, input.payload, input.streamingEnabled);
  return job;
}

function maybeNotifyCompletion(job: CopilotJob): void {
  if (isJobCurrentlyViewed(job)) return;

  const targetConvId = job.conversationId;
  const openAction =
    targetConvId && openConversationHandler
      ? {
          label: 'Open',
          onClick: () => openConversationHandler?.(targetConvId),
        }
      : undefined;

  if (job.status === 'done') {
    toast.success(`Scopilot replied in "${job.title}"`, {
      description: truncatePreview(job.finalResponse?.reply ?? job.assistantContent),
      duration: 6000,
      action: openAction,
    });
  } else if (job.status === 'error') {
    toast.error(`Scopilot failed in "${job.title}"`, {
      description: truncatePreview(job.errorMessage ?? 'Request failed.'),
      duration: 6000,
      action: openAction,
    });
  }
}

function isJobStopped(jobId: string): boolean {
  const current = jobs.get(jobId);
  return !current || current.status === 'stopped';
}

async function runJob(
  job: CopilotJob,
  payload: CopilotAskPayload,
  streamingEnabled: boolean
): Promise<void> {
  try {
    if (streamingEnabled) {
      let receivedAnyText = false;
      let finished = false;
      let streamError: Error | null = null;

      await apiClient.streamGlobalCopilot(
        payload,
        {
          onMeta: (meta) => {
            if (isJobStopped(job.jobId)) return;
            const nextMode = readStreamMode(meta);
            if (nextMode) job.streamMode = nextMode;
            if (meta.conversationId) job.conversationId = meta.conversationId;
            if (meta.conversationTitle) job.title = meta.conversationTitle;
            emit();
          },
          onDelta: (delta) => {
            if (!delta || isJobStopped(job.jobId)) return;
            receivedAnyText = true;
            job.assistantContent += delta;
            emit();
          },
          onDone: (finalResponse: CopilotResponse) => {
            if (isJobStopped(job.jobId)) return;
            finished = true;
            const finalMode = readStreamMode(finalResponse);
            if (finalMode) job.streamMode = finalMode;
            if (finalResponse.conversationId) job.conversationId = finalResponse.conversationId;
            if (finalResponse.conversationTitle) job.title = finalResponse.conversationTitle;
            job.assistantMessageId = finalResponse.messageId ?? job.assistantMessageId;
            job.assistantContent = finalResponse.reply;
            job.finalResponse = finalResponse;
            job.status = 'done';
            emit();
            notifyTurnComplete(job.conversationId);
            maybeNotifyCompletion(job);
          },
          onError: (err) => {
            streamError = err;
          },
        },
        job.controller.signal
      );

      if (job.controller.signal.aborted || isJobStopped(job.jobId)) {
        return;
      }

      if (!finished) {
        const message =
          (streamError as Error | null)?.message ??
          (receivedAnyText
            ? 'Connection closed before response finished.'
            : 'Scopilot request failed.');
        job.status = 'error';
        job.errorMessage = message;
        emit();
        notifyTurnComplete(job.conversationId);
        maybeNotifyCompletion(job);
      }
      return;
    }

    const response = await apiClient.askGlobalCopilot(payload, job.controller.signal);
    if (job.controller.signal.aborted || isJobStopped(job.jobId)) return;

    if (response.conversationId) job.conversationId = response.conversationId;
    if (response.conversationTitle) job.title = response.conversationTitle;
    job.assistantMessageId = response.messageId ?? job.assistantMessageId;
    job.assistantContent = response.reply;
    job.finalResponse = response;
    job.status = 'done';
    emit();
    notifyTurnComplete(job.conversationId);
    maybeNotifyCompletion(job);
  } catch (err: unknown) {
    if (job.controller.signal.aborted || isJobStopped(job.jobId) || isAbortError(err)) {
      return;
    }
    const message = err instanceof Error ? err.message : 'Scopilot request failed.';
    job.status = 'error';
    job.errorMessage = message;
    emit();
    notifyTurnComplete(job.conversationId);
    maybeNotifyCompletion(job);
  }
}

export function useCopilotJobs(): CopilotJobSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

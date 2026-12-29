import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  FileDown,
  FileSpreadsheet,
  FileText,
  Lock,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pencil,
  Plus,
  Presentation,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient } from '../../../shared/api/apiClient';
import type { UserRole } from '../../../shared/types/healthcare';
import { RoleScopeBadgeSwitcher } from '../../../shared/ui/RoleBadge';
import { ROLE_LABELS } from '../../../shared/utils/formatters';
import { useAuth } from '../../auth/AuthContext';
import { AiChartCard } from '../components/AiChartCard';
import type {
  CopilotAttachment,
  CopilotCapabilities,
  CopilotConversationSummary,
  CopilotMessage,
} from '../types';
import {
  exportCopilotCsv,
  exportCopilotPdf,
  exportCopilotPptx,
  exportCopilotXlsx,
} from '../utils/aiExporters';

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

function formatMessageTime(isoOrText: string): string {
  const date = new Date(isoOrText);
  if (Number.isNaN(date.getTime())) return isoOrText;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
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

function slugifyFilename(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'conversation';
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function buildTranscriptMarkdown(
  title: string,
  roleLabel: string,
  messages: CopilotMessage[]
): string {
  const lines: string[] = [
    `# ${title || 'Scopilot Conversation'}`,
    '',
    `> Exported from Scopilot · Scope: ${roleLabel} · ${new Date().toLocaleString()}`,
    '',
    '---',
  ];

  for (const msg of messages) {
    const speaker = msg.role === 'user' ? 'You' : 'Scopilot';
    lines.push('', `## ${speaker} (${msg.timestamp})`, '');
    if (msg.attachmentName) {
      lines.push(`_Attachment: \`${msg.attachmentName}\`_`, '');
    }
    lines.push(msg.content);

    if (msg.response?.sources?.length) {
      const sourceSummary = msg.response.sources
        .map((src) => `${src.label}: ${src.count}`)
        .join(', ');
      lines.push('', `**Sources:** ${sourceSummary}`);
    }

    if (msg.response?.table && msg.response.table.columns.length > 0) {
      lines.push('', `### ${msg.response.table.title}`, '');
      const header = `| ${msg.response.table.columns.map(escapeMarkdownCell).join(' | ')} |`;
      const sep = `| ${msg.response.table.columns.map(() => '---').join(' | ')} |`;
      lines.push(header, sep);
      for (const row of msg.response.table.rows) {
        lines.push(`| ${row.map((cell) => escapeMarkdownCell(String(cell))).join(' | ')} |`);
      }
    }

    if (msg.response?.slides?.length) {
      lines.push('', '### Slide Outline', '');
      msg.response.slides.forEach((slide, idx) => {
        lines.push(`${idx + 1}. **${slide.title}**`);
        for (const bullet of slide.bullets) {
          lines.push(`   - ${bullet}`);
        }
      });
    }
  }

  return `${lines.join('\n')}\n`;
}

export function ScopilotPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const actualRole: UserRole = user?.role ?? 'Patient';
  const [scopeRole, setScopeRole] = useState<UserRole>(actualRole);
  const [capabilities, setCapabilities] = useState<CopilotCapabilities | null>(null);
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
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<CopilotAttachment | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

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
    setActiveConversationId(null);
    setActiveTitle('New conversation');
    setMessages([]);
    setAttachment(null);
    setSearchParams({}, { replace: true });
    textareaRef.current?.focus();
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

  async function sendPrompt(textOverride?: string) {
    const content = (textOverride ?? prompt).trim();
    if (!content || sending) return;

    const currentAttachment = attachment;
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

    try {
      const response = await apiClient.askGlobalCopilot({
        prompt: content,
        conversationId: activeConversationId ?? undefined,
        activeSection: 'scopilot',
        scopeRole,
        attachmentName: currentAttachment?.name,
        attachmentMimeType: currentAttachment?.mimeType,
        attachmentBase64: currentAttachment?.base64,
        attachmentText: currentAttachment?.text,
      });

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
      };
      setMessages((prev) => [...prev, assistantMsg]);
      void refreshConversations();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Scopilot request failed.';
      toast.error(message);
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

  function handleExportMarkdown() {
    if (messages.length === 0) return;
    const md = buildTranscriptMarkdown(activeTitle, roleLabel, messages);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `scopilot-${slugifyFilename(activeTitle)}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success('Markdown transcript downloaded.');
  }

  async function handleExportPptx(msg: CopilotMessage) {
    if (!msg.response) return;
    try {
      await exportCopilotPptx(msg.response);
      toast.success('PowerPoint (.pptx) downloaded.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate PPTX.');
    }
  }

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
  const starterPrompts = capabilities?.starterPrompts ?? [];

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
            <button
              type="button"
              onClick={startNewChat}
              className="w-full h-9 px-3 flex items-center justify-center gap-2 rounded-sm bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] text-white text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>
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

          {/* Role Access Summary */}
          {capabilities && (
            <div className="p-3 border-t border-[var(--rule)] bg-[var(--canvas)]/60 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="truncate">{capabilities.scopeLabel}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {capabilities.allowedScopes.map((scope) => (
                  <span
                    key={scope}
                    className="px-1.5 py-0.5 rounded-sm bg-[var(--accent-tint)] text-[var(--accent)] text-[9px] font-medium"
                  >
                    {scope}
                  </span>
                ))}
              </div>
              {capabilities.restrictedScopes.length > 0 && (
                <div className="flex items-center gap-1 text-[10px] text-[var(--ink-muted)] pt-0.5">
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">
                    Restricted: {capabilities.restrictedScopes.join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Main Full-Screen Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sub-header */}
        <div className="h-12 px-4 sm:px-6 border-b border-[var(--rule)] bg-[var(--surface)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              title={historyOpen ? 'Hide chat history' : 'Show chat history'}
              className="p-1.5 rounded-sm text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors"
            >
              {historyOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
            <div className="w-6 h-6 rounded-md bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <h1 className="text-sm font-semibold text-[var(--ink)] truncate">{activeTitle}</h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleExportMarkdown}
                title="Download conversation transcript as Markdown"
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)] transition-colors"
              >
                <FileDown className="w-3.5 h-3.5 text-[var(--ink-secondary)]" />
                <span>Export .md</span>
              </button>
            )}
            <RoleScopeBadgeSwitcher
              actualRole={actualRole}
              activeRole={scopeRole}
              onChange={(next) => {
                setScopeRole(next);
                toast.info(`Scopilot scope set to ${ROLE_LABELS[next]}.`);
              }}
            />
          </div>
        </div>

        {/* Preview Scope Banner */}
        {scopeRole !== actualRole && (
          <div className="px-4 sm:px-6 py-1.5 border-b border-violet-500/25 bg-violet-500/10 text-violet-800 dark:text-violet-200 text-xs flex items-center justify-between gap-3 shrink-0">
            <span className="truncate">
              Previewing Scopilot as <strong>{ROLE_LABELS[scopeRole]}</strong> (narrowed from {ROLE_LABELS[actualRole]}).
            </span>
            <button
              type="button"
              onClick={() => {
                setScopeRole(actualRole);
                toast.info(`Returned to ${ROLE_LABELS[actualRole]} scope.`);
              }}
              className="px-2.5 py-0.5 rounded-sm bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 font-medium whitespace-nowrap transition-colors"
            >
              Exit Preview
            </button>
          </div>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          <div className="max-w-4xl mx-auto space-y-5">
            {loadingMessages ? (
              <div className="py-20 text-center space-y-2">
                <div className="w-5 h-5 mx-auto rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                <p className="text-xs text-[var(--ink-muted)]">Loading conversation history…</p>
              </div>
            ) : messages.length === 0 ? (
              <div className="py-8 sm:py-14 space-y-6">
                <div className="text-center space-y-2 max-w-xl mx-auto">
                  <div className="w-11 h-11 mx-auto rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)]">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <h2 className="font-[var(--font-display)] text-2xl font-medium text-[var(--ink)]">
                    Scopilot Workspace
                  </h2>
                  <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
                    Role-scoped AI assistant for <strong className="text-[var(--ink)]">{roleLabel}</strong>. Every conversation is securely saved to your account history and grounded strictly in the data your role is authorized to access.
                  </p>
                </div>

                {capabilities && (
                  <div className="max-w-2xl mx-auto grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Authorized Data Sources</span>
                      </div>
                      <ul className="space-y-1 text-[var(--ink-secondary)]">
                        {capabilities.allowedScopes.map((s) => (
                          <li key={s}>• {s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="p-3.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                        <Lock className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                        <span>Access Boundaries</span>
                      </div>
                      {capabilities.restrictedScopes.length === 0 ? (
                        <p className="text-[var(--ink-secondary)]">
                          Administrator has full visibility across patients, pre-authorizations, and HRMS.
                        </p>
                      ) : (
                        <ul className="space-y-1 text-[var(--ink-secondary)]">
                          {capabilities.restrictedScopes.map((s) => (
                            <li key={s}>• {s} (restricted)</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {starterPrompts.length > 0 && (
                  <div className="max-w-2xl mx-auto space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Suggested for {roleLabel}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {starterPrompts.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => void sendPrompt(q)}
                          className="text-left p-3 rounded-md border border-[var(--rule)] bg-[var(--surface)] hover:border-[var(--accent)] hover:bg-[var(--accent-tint)]/40 text-xs text-[var(--ink)] transition-colors leading-relaxed"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1.5 ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`rounded-md px-4 py-3 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'max-w-[82%] bg-[var(--accent)] text-white'
                        : 'w-full bg-[var(--surface)] border border-[var(--rule)] text-[var(--ink)]'
                    }`}
                  >
                    {msg.attachmentName && (
                      <div className="mb-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-white/15 text-[10px] font-mono">
                        <Paperclip className="w-3 h-3" />
                        <span>{msg.attachmentName}</span>
                      </div>
                    )}
                    <div>{msg.content}</div>

                    {msg.response && (
                      <div className="mt-4 space-y-3.5">
                        {/* Sources */}
                        {msg.response.sources.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {msg.response.sources.map((src, i) => (
                              <span
                                key={`${src.kind}-${i}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--rule)] text-[10px] text-[var(--ink-secondary)] font-mono"
                              >
                                <Database className="w-2.5 h-2.5" />
                                {src.label}: {src.count}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Charts */}
                        {msg.response.charts.length > 0 && (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {msg.response.charts.map((chart, i) => (
                              <AiChartCard key={`${chart.title}-${i}`} chart={chart} />
                            ))}
                          </div>
                        )}

                        {/* Table */}
                        {msg.response.table && msg.response.table.columns.length > 0 && (
                          <div className="rounded-md border border-[var(--rule)] overflow-hidden bg-[var(--canvas)]">
                            <div className="px-3.5 py-2 border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold text-[var(--ink)]">
                              {msg.response.table.title}
                            </div>
                            <div className="overflow-x-auto max-h-72">
                              <table className="w-full text-left text-[11px]">
                                <thead className="bg-[var(--surface-subtle)]/60 text-[var(--ink-muted)]">
                                  <tr>
                                    {msg.response.table.columns.map((col, ci) => (
                                      <th key={ci} className="px-3 py-2 font-medium whitespace-nowrap">
                                        {col}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--rule)]">
                                  {msg.response.table.rows.map((row, ri) => (
                                    <tr key={ri}>
                                      {row.map((cell, ci) => (
                                        <td key={ci} className="px-3 py-1.5 text-[var(--ink-secondary)] whitespace-nowrap">
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {/* Slides */}
                        {msg.response.slides.length > 0 && (
                          <div className="rounded-md border border-[var(--rule)] bg-[var(--canvas)] p-3.5 space-y-2.5">
                            <div className="text-[11px] font-semibold text-[var(--ink)] flex items-center gap-1.5">
                              <Presentation className="w-3.5 h-3.5 text-[var(--accent)]" />
                              <span>Slide Outline ({msg.response.slides.length})</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {msg.response.slides.slice(0, 6).map((s, si) => (
                                <div
                                  key={`${s.title}-${si}`}
                                  className="p-2.5 rounded-sm border border-[var(--rule)] bg-[var(--surface)] text-[10px]"
                                >
                                  <div className="font-semibold text-[var(--ink)] truncate">
                                    {si + 1}. {s.title}
                                  </div>
                                  <div className="text-[var(--ink-muted)] truncate mt-0.5">
                                    {s.bullets[0] ?? ''}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Exports */}
                        {(msg.response.charts.length > 0 ||
                          msg.response.table ||
                          msg.response.slides.length > 0 ||
                          msg.response.sources.length > 0) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--rule)]">
                            <button
                              type="button"
                              onClick={() => {
                                exportCopilotPdf(msg.response!);
                                toast.success('PDF report downloaded.');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                            >
                              <FileText className="w-3 h-3 text-rose-600" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleExportPptx(msg)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                            >
                              <Presentation className="w-3 h-3 text-amber-600" />
                              PPTX
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                exportCopilotXlsx(msg.response!);
                                toast.success('Excel (.xlsx) workbook downloaded.');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                            >
                              <FileSpreadsheet className="w-3 h-3 text-emerald-700" />
                              Excel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                exportCopilotCsv(msg.response!);
                                toast.success('CSV downloaded.');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                            >
                              <FileDown className="w-3 h-3 text-[var(--ink-secondary)]" />
                              CSV
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(msg.response!.reply);
                                toast.success('Copied to clipboard.');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                            >
                              <Copy className="w-3 h-3 text-[var(--ink-secondary)]" />
                              Copy
                            </button>
                          </div>
                        )}

                        {/* Follow-ups */}
                        {msg.response.suggestedFollowUps.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {msg.response.suggestedFollowUps.map((f) => (
                              <button
                                key={f}
                                type="button"
                                onClick={() => void sendPrompt(f)}
                                className="px-2.5 py-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-tint)]/50 hover:bg-[var(--accent-tint)] text-[10px] font-medium text-[var(--accent)] transition-colors"
                              >
                                {f}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] text-[var(--ink-muted)] px-1">{msg.timestamp}</span>
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] px-1 py-2">
                <div className="w-3.5 h-3.5 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                <span>Analyzing authorized data…</span>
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
            <div className="flex items-end gap-2">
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
              <textarea
                ref={textareaRef}
                rows={1}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendPrompt();
                  }
                }}
                placeholder={`Ask Scopilot (${roleLabel} access)…`}
                className="min-h-[40px] max-h-32 flex-1 resize-none rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] px-3.5 py-2.5 text-xs sm:text-[13px] leading-5 text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
              />
              <button
                type="submit"
                disabled={sending || !prompt.trim()}
                className="h-10 px-4 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-sm bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-50 text-white text-xs font-medium transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Database,
  FileDown,
  FileSpreadsheet,
  FileText,
  Maximize2,
  Paperclip,
  Presentation,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient } from '../../../shared/api/apiClient';
import { SECTION_PATHS } from '../../../shared/routing/routes';
import type { AppSection, AuthUser, UserRole } from '../../../shared/types/healthcare';
import { RoleScopeBadgeSwitcher } from '../../../shared/ui/RoleBadge';
import { ROLE_LABELS } from '../../../shared/utils/formatters';
import type { CopilotAttachment, CopilotMessage } from '../types';
import {
  exportCopilotCsv,
  exportCopilotPdf,
  exportCopilotPptx,
  exportCopilotXlsx,
} from '../utils/aiExporters';
import { AiChartCard } from './AiChartCard';

interface GlobalAiCopilotProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  activeSection: AppSection;
}

const SECTION_PROMPTS: Record<AppSection, string[]> = {
  dashboard: [
    'Summarize our clinic KPIs with a chart and executive PPTX deck',
    'Show pre-authorization status breakdown and exportable table',
    'Draft a shift handoff report ready for PDF download',
  ],
  registration: [
    'Summarize patient registration sources (AI vs Manual) with a chart',
    'Create a quick intake checklist slide deck (PPTX)',
    'Which insurance providers appear most in our patient records?',
  ],
  demographics: [
    'Chart active patients by gender and summarize demographics',
    'Export a summary report of patients with allergies or coverage info',
    'Prepare a 4-slide patient overview deck (PPTX)',
  ],
  'pre-authorization': [
    'Analyze pending and urgent pre-authorizations with a bar chart',
    'Create an Excel-ready table of recent pre-authorization requests',
    'Draft a payer review briefing deck (PPTX)',
  ],
  'doctor-panel': [
    'Summarize all pending pre-authorizations awaiting review',
    'Create a clinical review deck (PPTX) with charts',
    'Export recent pre-auth cases as a spreadsheet',
  ],
  hrms: [
    'Show monthly payroll by department in USD ($) with a chart',
    'Create an executive HR & payroll briefing deck (PPTX)',
    'Summarize active staff, shifts, and pending leave requests',
  ],
  'admin-users': [
    'Create an executive report covering patients, pre-auths, and HRMS',
    'Build a 5-slide leadership presentation (PPTX) from live SQL data',
    'Show clinic & workforce charts and export to Excel',
  ],
  'patient-portal': [
    'Summarize my health profile and pre-authorization statuses',
    'Create a PDF summary I can download for my records',
    'Show a chart of my pre-authorization request statuses',
  ],
  scopilot: [
    'Summarize data available to my role with a chart',
    'Create a PDF briefing report from live SQL data',
    'Build a slide deck (PPTX) of key metrics',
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
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [scopeRole, setScopeRole] = useState<UserRole>(user.role);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [attachment, setAttachment] = useState<CopilotAttachment | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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

  async function sendPrompt(textOverride?: string) {
    const content = (textOverride ?? prompt).trim();
    if (!content || loading) return;

    const currentAttachment = attachment;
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

    try {
      const response = await apiClient.askGlobalCopilot({
        prompt: content,
        conversationId: conversationId ?? undefined,
        activeSection,
        scopeRole,
        attachmentName: currentAttachment?.name,
        attachmentMimeType: currentAttachment?.mimeType,
        attachmentBase64: currentAttachment?.base64,
        attachmentText: currentAttachment?.text,
      });

      if (response.conversationId) {
        setConversationId(response.conversationId);
      }

      const assistantMsg: CopilotMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: response.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        response,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'AI Copilot request failed.';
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
      setLoading(false);
    }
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
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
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

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`rounded-md px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'max-w-[85%] bg-[var(--accent)] text-white'
                    : msg.response && (msg.response.charts.length > 0 || msg.response.table || msg.response.slides.length > 0)
                      ? 'w-full bg-[var(--canvas)] border border-[var(--rule)] text-[var(--ink)]'
                      : 'max-w-[92%] bg-[var(--canvas)] border border-[var(--rule)] text-[var(--ink)]'
                }`}
              >
                {msg.attachmentName && (
                  <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-white/15 text-[10px] font-mono">
                    <Paperclip className="w-3 h-3" />
                    <span>{msg.attachmentName}</span>
                  </div>
                )}
                <div>{msg.content}</div>

                {msg.response && (
                  <div className="mt-3 space-y-3">
                    {/* Source citations */}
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

                    {/* Interactive Charts */}
                    {msg.response.charts.length > 0 && (
                      <div className="space-y-2.5">
                        {msg.response.charts.map((chart, i) => (
                          <AiChartCard key={`${chart.title}-${i}`} chart={chart} />
                        ))}
                      </div>
                    )}

                    {/* Structured Table */}
                    {msg.response.table && msg.response.table.columns.length > 0 && (
                      <div className="rounded-md border border-[var(--rule)] overflow-hidden bg-[var(--surface)]">
                        <div className="px-3 py-2 border-b border-[var(--rule)] bg-[var(--surface-subtle)] text-[11px] font-semibold text-[var(--ink)]">
                          {msg.response.table.title}
                        </div>
                        <div className="overflow-x-auto max-h-56">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-[var(--surface-subtle)]/60 text-[var(--ink-muted)]">
                              <tr>
                                {msg.response.table.columns.map((col, ci) => (
                                  <th key={ci} className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--rule)]">
                              {msg.response.table.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="px-2.5 py-1.5 text-[var(--ink-secondary)] whitespace-nowrap">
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

                    {/* Slide Outline Preview */}
                    {msg.response.slides.length > 0 && (
                      <div className="rounded-md border border-[var(--rule)] bg-[var(--surface)] p-3 space-y-2">
                        <div className="text-[11px] font-semibold text-[var(--ink)] flex items-center gap-1.5">
                          <Presentation className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span>Slides ({msg.response.slides.length})</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {msg.response.slides.slice(0, 6).map((s, si) => (
                            <div
                              key={`${s.title}-${si}`}
                              className="p-2 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] text-[10px]"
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

                    {/* Export Toolbar */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--rule)]">
                      <button
                        type="button"
                        onClick={() => {
                          exportCopilotPdf(msg.response!);
                          toast.success('PDF report downloaded.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                      >
                        <FileText className="w-3 h-3 text-rose-600" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportPptx(msg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[var(--rule-strong)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)]"
                      >
                        <Copy className="w-3 h-3 text-[var(--ink-secondary)]" />
                        Copy
                      </button>
                    </div>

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
          ))}

          {loading && (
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
          <div className="flex items-center gap-2">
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
              rows={1}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt();
                }
              }}
              placeholder="Ask a question…"
              className="h-10 flex-1 resize-none rounded-sm border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 py-2.5 text-xs leading-5 text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20"
            />
            <button
              type="submit"
              disabled={loading || !prompt.trim()}
              className="h-10 px-4 shrink-0 inline-flex items-center justify-center gap-1.5 rounded-sm bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-50 text-white text-xs font-medium transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}

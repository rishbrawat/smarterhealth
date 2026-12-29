import { useEffect, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  Copy,
  Database,
  Eye,
  FileCode2,
  FileDown,
  FileJson,
  FileSpreadsheet,
  FileText,
  Presentation,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '../../../shared/api/apiClient';
import { emitDataChangedForActions } from '../../../shared/utils/dataEvents';
import type { CopilotActionProposal, CopilotMessage } from '../types';
import { AiChartCard } from './AiChartCard';
import { CopilotActionBatchCard, CopilotActionCard } from './CopilotActionCard';
import { CopilotMessageBody } from './CopilotMessageBody';
import { CsvTableRenderer, DraggablePreviewModal, PdfPreviewRenderer } from './renderers';

interface CopilotAssistantTurnProps {
  message: CopilotMessage;
  compact?: boolean;
  isStreaming?: boolean;
  streamMode?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  scopeRole?: string;
  onFollowUp?: (prompt: string) => void;
  onTypingProgress?: () => void;
  onProposalUpdated?: (messageId: string, updated: CopilotActionProposal) => void;
  onBatchUpdated?: (messageId: string, updated: CopilotActionProposal[]) => void;
  onServerExport?: (msg: CopilotMessage, format: 'md' | 'json') => void;
}

export function CopilotAssistantTurn({
  message,
  compact = false,
  isStreaming = false,
  streamMode = null,
  conversationId,
  messageId,
  scopeRole,
  onFollowUp,
  onTypingProgress,
  onProposalUpdated,
  onBatchUpdated,
  onServerExport,
}: CopilotAssistantTurnProps) {
  const [typingDone, setTypingDone] = useState(!message.isNew && !isStreaming);
  const [copied, setCopied] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<{ blob: Blob; filename: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    if (!exportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exportOpen]);

  useEffect(() => {
    if (isStreaming) {
      setTypingDone(false);
    } else if (!message.isNew) {
      setTypingDone(true);
    }
  }, [isStreaming, message.isNew]);

  const response = message.response;
  const showExtras = !isStreaming && typingDone;
  const hasCharts = Boolean(response && response.charts.length > 0);
  const hasTable = Boolean(response?.table && response.table.columns.length > 0);
  const hasSlides = Boolean(response && response.slides.length > 0);
  const hasSources = Boolean(response && response.sources.length > 0);
  const canExportPdf = Boolean(response);
  const canExportSpreadsheet = Boolean(
    response && (hasTable || hasCharts || Boolean(response.reply?.trim()))
  );
  const canExportPptx = Boolean(response && (hasSlides || hasCharts));
  const canExportServer = Boolean(onServerExport);
  const hasClientExports = canExportPdf || canExportSpreadsheet || canExportPptx;
  const hasExportMenu = hasClientExports || canExportServer;
  const effectiveMessageId = messageId ?? response?.messageId ?? message.id;
  const effectiveConversationId = conversationId ?? response?.conversationId ?? undefined;

  async function handleCopy() {
    const text = response?.reply ?? message.content;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Copied to clipboard.');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error('Unable to copy text.');
    }
  }

  async function handleExportPdf() {
    if (!response) return;
    setExportOpen(false);
    try {
      const { exportCopilotPdf } = await import('../utils/aiExporters');
      exportCopilotPdf(response);
      toast.success('PDF report downloaded.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate PDF.');
    }
  }

  async function handlePreviewPdf() {
    if (!response) return;
    setExportOpen(false);
    try {
      const { buildCopilotPdfBlob } = await import('../utils/aiExporters');
      const generated = buildCopilotPdfBlob(response);
      setPdfPreview(generated);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to preview PDF.');
    }
  }

  async function handleExportXlsx() {
    if (!response) return;
    setExportOpen(false);
    try {
      const { exportCopilotXlsx } = await import('../utils/aiExporters');
      exportCopilotXlsx(response);
      toast.success('Excel (.xlsx) downloaded.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate XLSX.');
    }
  }

  async function handleExportCsv() {
    if (!response) return;
    setExportOpen(false);
    try {
      const { exportCopilotCsv } = await import('../utils/aiExporters');
      exportCopilotCsv(response);
      toast.success('CSV downloaded.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate CSV.');
    }
  }

  async function handleExportPptx() {
    if (!response) return;
    setExportOpen(false);
    try {
      const { exportCopilotPptx } = await import('../utils/aiExporters');
      await exportCopilotPptx(response);
      toast.success('PowerPoint (.pptx) downloaded.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate PPTX.');
    }
  }

  async function handleConfirmAction(proposal: CopilotActionProposal) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const result = await apiClient.executeCopilotAction({
        conversationId: effectiveConversationId,
        messageId: effectiveMessageId,
        scopeRole,
        proposal,
      });

      if (result.ok) {
        toast.success(result.message || 'Action executed.');
        emitDataChangedForActions([proposal.actionType]);
      } else {
        toast.error(result.message || 'Action could not be completed.');
      }

      const updated: CopilotActionProposal = result.updatedProposal ?? {
        ...proposal,
        status: result.ok ? 'Executed' : 'Failed',
        auditId: result.auditId ?? proposal.auditId,
        resultMessage: result.message,
        resolvedAt: new Date().toISOString(),
      };
      onProposalUpdated?.(effectiveMessageId, updated);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Failed to execute action.';
      toast.error(errMsg);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelAction(proposal: CopilotActionProposal) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const result = await apiClient.cancelCopilotAction({
        conversationId: effectiveConversationId,
        messageId: effectiveMessageId,
        scopeRole,
        proposal,
      });

      toast.info(result.message || 'Action cancelled.');
      const updated: CopilotActionProposal = result.updatedProposal ?? {
        ...proposal,
        status: 'Cancelled',
        auditId: result.auditId ?? proposal.auditId,
        resultMessage: result.message || 'Cancelled by user.',
        resolvedAt: new Date().toISOString(),
      };
      onProposalUpdated?.(effectiveMessageId, updated);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Failed to cancel action.';
      toast.error(errMsg);
    } finally {
      setActionBusy(false);
    }
  }

  const batchProposals =
    response?.proposedActions && response.proposedActions.length > 1
      ? response.proposedActions
      : null;
  const singleProposal = !batchProposals
    ? response?.proposedAction ??
      (response?.proposedActions && response.proposedActions.length === 1
        ? response.proposedActions[0]
        : null)
    : null;

  async function handleConfirmBatch(proposals: CopilotActionProposal[]) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const result = await apiClient.executeCopilotBatch({
        conversationId: effectiveConversationId,
        messageId: effectiveMessageId,
        scopeRole,
        proposals,
      });

      if (result.ok) {
        toast.success(result.message || `Completed ${result.completedCount} of ${result.totalCount} steps.`);
      } else {
        toast.error(result.message || 'One or more steps could not be completed.');
      }

      const executedTypes = result.updatedProposals
        .filter((p) => p.status === 'Executed')
        .map((p) => p.actionType);
      if (executedTypes.length > 0) {
        emitDataChangedForActions(executedTypes);
      }

      onBatchUpdated?.(effectiveMessageId, result.updatedProposals);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Failed to run workflow.';
      toast.error(errMsg);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelBatch(proposals: CopilotActionProposal[]) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const result = await apiClient.cancelCopilotBatch({
        conversationId: effectiveConversationId,
        messageId: effectiveMessageId,
        scopeRole,
        proposals,
      });

      toast.info(result.message || 'Workflow cancelled.');
      onBatchUpdated?.(effectiveMessageId, result.updatedProposals);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Failed to cancel workflow.';
      toast.error(errMsg);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="flex items-start gap-3 group w-full">
      {/* Assistant Avatar */}
      <div className="w-7 h-7 mt-0.5 rounded-full bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent)] shrink-0">
        <Sparkles className="w-3.5 h-3.5" />
      </div>

      {/* Main Conversational Body */}
      <div className="flex-1 min-w-0 space-y-3">
        <CopilotMessageBody
          text={message.content}
          animate={Boolean(message.isNew) && !isStreaming}
          isStreaming={isStreaming}
          streamMode={streamMode}
          compact={compact}
          onTypingProgress={onTypingProgress}
          onTypingComplete={() => setTypingDone(true)}
        />

        {/* Multi-step or single-step Action Card */}
        {showExtras && batchProposals && (
          <div className="pt-0.5">
            <CopilotActionBatchCard
              proposals={batchProposals}
              onConfirmAll={handleConfirmBatch}
              onCancelAll={handleCancelBatch}
              busy={actionBusy}
              conversationId={effectiveConversationId}
            />
          </div>
        )}
        {showExtras && singleProposal && (
          <div className="pt-0.5">
            <CopilotActionCard
              proposal={singleProposal}
              onConfirm={handleConfirmAction}
              onCancel={handleCancelAction}
              busy={actionBusy}
              conversationId={effectiveConversationId}
            />
          </div>
        )}

        {/* Optional on-demand visuals & structured attachments (fade in after typing) */}
        {showExtras && response && (hasCharts || hasTable || hasSlides) && (
          <div className="space-y-3 pt-1">
            {hasCharts && (
              <div
                className={
                  compact || response.charts.length === 1
                    ? 'space-y-2.5'
                    : 'grid grid-cols-1 lg:grid-cols-2 gap-3'
                }
              >
                {response.charts.map((chart, i) => (
                  <AiChartCard key={`${chart.title}-${i}`} chart={chart} />
                ))}
              </div>
            )}

            {hasTable && response.table && (
              <CsvTableRenderer
                columns={response.table.columns}
                rows={response.table.rows}
                title={response.table.title}
                compact={compact}
                maxBodyHeightClass="max-h-72"
              />
            )}

            {hasSlides && (
              <div className="rounded-lg border border-[var(--rule)] bg-[var(--surface)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[12px] font-semibold text-[var(--ink)] flex items-center gap-1.5">
                    <Presentation className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Presentation Outline ({response.slides.length} slides)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExportPptx()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)] transition-colors"
                  >
                    <FileDown className="w-3 h-3" />
                    Download .pptx
                  </button>
                </div>
                <div
                  className={
                    compact
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-2'
                      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2'
                  }
                >
                  {response.slides.slice(0, 6).map((s, si) => (
                    <div
                      key={`${s.title}-${si}`}
                      className="p-2.5 rounded-md border border-[var(--rule)] bg-[var(--canvas)] text-[11px] space-y-1"
                    >
                      <div className="font-semibold text-[var(--ink)] truncate">
                        {si + 1}. {s.title}
                      </div>
                      {s.bullets[0] && (
                        <div className="text-[var(--ink-muted)] line-clamp-2 leading-snug">
                          {s.bullets[0]}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Subtle Footer Action Row */}
        {showExtras && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-0.5 text-[11px] text-[var(--ink-muted)]">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-sm hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors"
              title="Copy response"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {hasExportMenu && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExportOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-sm hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Export</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {exportOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setExportOpen(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute left-0 top-full mt-1 z-20 w-52 rounded-md border border-[var(--rule-strong)] bg-[var(--surface)] shadow-lg py-1 text-[12px]">
                      {canExportPdf && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handlePreviewPdf()}
                            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span>Preview PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExportPdf()}
                            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span>PDF Report</span>
                          </button>
                        </>
                      )}
                      {canExportSpreadsheet && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleExportXlsx()}
                            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Excel (.xlsx)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExportCsv()}
                            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                          >
                            <FileDown className="w-3.5 h-3.5 text-[var(--ink-secondary)] shrink-0" />
                            <span>CSV</span>
                          </button>
                        </>
                      )}
                      {canExportPptx && (
                        <button
                          type="button"
                          onClick={() => void handleExportPptx()}
                          className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                        >
                          <Presentation className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>PowerPoint (.pptx)</span>
                        </button>
                      )}
                      {canExportServer && onServerExport && (
                        <>
                          {hasClientExports && (
                            <div className="my-1 border-t border-[var(--rule)]" />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setExportOpen(false);
                              onServerExport(message, 'md');
                            }}
                            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                          >
                            <FileCode2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                            <span>Server Report (.md)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setExportOpen(false);
                              onServerExport(message, 'json');
                            }}
                            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-[var(--ink)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
                          >
                            <FileJson className="w-3.5 h-3.5 text-[var(--ink-secondary)] shrink-0" />
                            <span>Server Report (.json)</span>
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {hasSources && response && (
              <button
                type="button"
                onClick={() => setSourcesOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-sm hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors"
              >
                <Database className="w-3 h-3" />
                <span>Sources ({response.sources.length})</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${sourcesOpen ? 'rotate-180' : ''}`}
                />
              </button>
            )}

            {response?.memorySaved && (
              <span
                title={response.memorySaved}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-subtle)] border border-[var(--rule)] text-[10px] text-[var(--ink-secondary)]"
              >
                <Brain className="w-2.5 h-2.5 text-[var(--accent)]" />
                <span>Memory saved</span>
              </span>
            )}

            <span className="ml-auto text-[10px] opacity-70">{message.timestamp}</span>
          </div>
        )}

        {/* Draggable PDF Report Preview */}
        {pdfPreview && (
          <DraggablePreviewModal
            open
            onClose={() => setPdfPreview(null)}
            title={response?.reportTitle || 'PDF Report Preview'}
            icon={<FileText className="w-4 h-4 text-rose-500" />}
            widthClass="max-w-3xl"
            heightClass="h-[620px]"
            flushBody
          >
            <PdfPreviewRenderer
              blob={pdfPreview.blob}
              filename={pdfPreview.filename}
              title={response?.reportTitle || 'PDF Report Preview'}
              heightClass="flex-1 min-h-0"
              frameless
            />
          </DraggablePreviewModal>
        )}

        {/* Collapsible Sources */}
        {showExtras && sourcesOpen && response && hasSources && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {response.sources.map((src, i) => (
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

        {/* Subtle Follow-up Suggestions */}
        {showExtras && response && response.suggestedFollowUps.length > 0 && onFollowUp && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {response.suggestedFollowUps.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onFollowUp(f)}
                className="px-2.5 py-1 rounded-full border border-[var(--rule)] bg-[var(--surface)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-tint)]/50 text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink)] transition-colors"
              >
                {f}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

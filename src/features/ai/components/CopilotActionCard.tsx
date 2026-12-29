import { useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Loader2,
  MinusCircle,
  ShieldAlert,
  ShieldCheck,
  ShieldEllipsis,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '../../../shared/api/apiClient';
import type { CopilotActionProposal } from '../types';

export interface CopilotActionCardProps {
  proposal: CopilotActionProposal;
  onConfirm: (proposal: CopilotActionProposal) => Promise<void> | void;
  onCancel: (proposal: CopilotActionProposal) => Promise<void> | void;
  busy?: boolean;
  conversationId?: string | null;
}

export interface CopilotActionBatchCardProps {
  proposals: CopilotActionProposal[];
  onConfirmAll: (proposals: CopilotActionProposal[]) => Promise<void> | void;
  onCancelAll: (proposals: CopilotActionProposal[]) => Promise<void> | void;
  busy?: boolean;
  conversationId?: string | null;
}

const RISK_META: Record<
  CopilotActionProposal['riskLevel'],
  { label: string; style: React.CSSProperties; Icon: typeof ShieldCheck }
> = {
  low: {
    label: 'Low risk',
    Icon: ShieldCheck,
    style: {
      backgroundColor: 'var(--alert-success-bg)',
      borderColor: 'var(--alert-success-border)',
      color: 'var(--alert-success-ink)',
    },
  },
  medium: {
    label: 'Medium risk',
    Icon: ShieldEllipsis,
    style: {
      backgroundColor: 'var(--alert-warn-bg)',
      borderColor: 'var(--alert-warn-border)',
      color: 'var(--alert-warn-ink)',
    },
  },
  high: {
    label: 'High risk',
    Icon: ShieldAlert,
    style: {
      backgroundColor: 'var(--alert-error-bg)',
      borderColor: 'var(--alert-error-border)',
      color: 'var(--alert-error-ink)',
    },
  },
};

function formatShortAuditId(auditId: string): string {
  const clean = auditId.trim();
  return clean.length > 10 ? clean.slice(0, 8) : clean;
}

function parseUtcDate(iso: string): Date {
  const trimmed = iso.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  return new Date(hasOffset ? trimmed : `${trimmed}Z`);
}

function formatResolvedTime(iso?: string | null): string | null {
  if (!iso) return null;
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function StatusBadge({ status }: { status: CopilotActionProposal['status'] }) {
  if (status === 'Executed') {
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium shrink-0"
        style={{
          backgroundColor: 'var(--alert-success-bg)',
          borderColor: 'var(--alert-success-border)',
          color: 'var(--alert-success-ink)',
        }}
      >
        <CheckCircle2 className="w-3 h-3" />
        <span>Done</span>
      </span>
    );
  }
  if (status === 'Cancelled') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink-muted)] text-[10.5px] font-medium shrink-0">
        <Ban className="w-3 h-3" />
        <span>Cancelled</span>
      </span>
    );
  }
  if (status === 'Failed') {
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium shrink-0"
        style={{
          backgroundColor: 'var(--alert-error-bg)',
          borderColor: 'var(--alert-error-border)',
          color: 'var(--alert-error-ink)',
        }}
      >
        <AlertCircle className="w-3 h-3" />
        <span>Failed</span>
      </span>
    );
  }
  if (status === 'Skipped') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink-muted)] text-[10.5px] font-medium shrink-0">
        <MinusCircle className="w-3 h-3" />
        <span>Skipped</span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium shrink-0"
      style={{
        backgroundColor: 'var(--alert-warn-bg)',
        borderColor: 'var(--alert-warn-border)',
        color: 'var(--alert-warn-ink)',
      }}
    >
      <Clock className="w-3 h-3" />
      <span>Pending</span>
    </span>
  );
}

function getBulkExportParams(proposal: CopilotActionProposal): {
  dataset: string;
  format: 'csv' | 'json' | 'xlsx' | 'pdf';
} | null {
  if (proposal.actionType !== 'export.bulk') return null;
  const dataset = proposal.parameters?.dataset?.trim();
  if (!dataset) return null;
  const rawFormat = (proposal.parameters?.format ?? '').trim().toLowerCase().replace(/^\./, '');
  const format: 'csv' | 'json' | 'xlsx' | 'pdf' =
    rawFormat === 'json'
      ? 'json'
      : rawFormat === 'xlsx' || rawFormat === 'xls' || rawFormat === 'excel' || rawFormat === 'spreadsheet'
        ? 'xlsx'
        : rawFormat === 'pdf'
          ? 'pdf'
          : 'csv';
  return { dataset, format };
}

function BulkExportDownloadButton({
  proposal,
  conversationId,
  disabled = false,
}: {
  proposal: CopilotActionProposal;
  conversationId?: string | null;
  disabled?: boolean;
}) {
  const [downloading, setDownloading] = useState(false);
  const exportParams = getBulkExportParams(proposal);
  if (!exportParams || proposal.status !== 'Executed') return null;

  async function handleDownload() {
    if (!exportParams || downloading || disabled) return;
    setDownloading(true);
    try {
      const result = await apiClient.exportCopilotBulkData({
        dataset: exportParams.dataset,
        format: exportParams.format,
        conversationId: conversationId ?? undefined,
      });
      const countLabel =
        result.rowCount !== null && result.rowCount !== undefined
          ? ` (${result.rowCount.toLocaleString()} rows)`
          : '';
      toast.success(`Downloaded ${result.filename}${countLabel}.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleDownload()}
      disabled={downloading || disabled}
      aria-label={`Download ${exportParams.dataset} as .${exportParams.format}`}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-tint)] hover:bg-[var(--accent-tint-hover)] text-[11.5px] font-medium text-[var(--accent)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0"
    >
      {downloading ? (
        <Loader2 className="w-3 h-3 animate-spin" />
      ) : (
        <Download className="w-3 h-3" />
      )}
      <span>{downloading ? 'Downloading…' : `Download .${exportParams.format}`}</span>
    </button>
  );
}

export function CopilotActionCard({
  proposal,
  onConfirm,
  onCancel,
  busy = false,
  conversationId,
}: CopilotActionCardProps) {
  const [pendingAction, setPendingAction] = useState<'confirm' | 'cancel' | null>(null);
  const isBusy = busy || pendingAction !== null;
  const risk = RISK_META[proposal.riskLevel] ?? RISK_META.medium;
  const RiskIcon = risk.Icon;

  const isProposed = proposal.status === 'Proposed';
  const isExecuted = proposal.status === 'Executed';
  const isFailed = proposal.status === 'Failed';
  const isHighRisk = proposal.riskLevel === 'high';
  const resolvedTime = formatResolvedTime(proposal.resolvedAt);
  const showBulkDownload =
    isExecuted && proposal.actionType === 'export.bulk' && Boolean(getBulkExportParams(proposal));

  async function handleConfirmClick() {
    if (isBusy || !isProposed) return;
    setPendingAction('confirm');
    try {
      await onConfirm(proposal);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleCancelClick() {
    if (isBusy || !isProposed) return;
    setPendingAction('cancel');
    try {
      await onCancel(proposal);
    } finally {
      setPendingAction(null);
    }
  }

  const cardAccentBorder = isHighRisk && isProposed
    ? 'var(--alert-error-border)'
    : isExecuted
      ? 'var(--alert-success-border)'
      : isFailed
        ? 'var(--alert-error-border)'
        : 'var(--rule-strong)';

  return (
    <div
      className="rounded-lg border bg-[var(--surface)] overflow-hidden"
      style={{ borderColor: cardAccentBorder }}
      role="region"
      aria-label={`Action: ${proposal.title}`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <StatusBadge status={proposal.status} />
          <h4 className="text-[13px] font-semibold text-[var(--ink)] truncate">
            {proposal.title}
          </h4>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(isProposed || isHighRisk) && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium"
              style={risk.style}
            >
              <RiskIcon className="w-3 h-3 shrink-0" />
              <span>{risk.label}</span>
            </span>
          )}
          {proposal.requiredScope && (
            <span className="px-2 py-0.5 rounded-md bg-[var(--canvas)] border border-[var(--rule)] text-[10px] font-mono text-[var(--ink-muted)]">
              {proposal.requiredScope}
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="p-3.5 space-y-3">
        <p className="text-[12.5px] text-[var(--ink-secondary)] leading-relaxed">
          {proposal.summary}
        </p>

        {proposal.fields.length > 0 && (
          <div className="rounded-md border border-[var(--rule)] bg-[var(--canvas)] overflow-hidden">
            <dl className="divide-y divide-[var(--rule)] text-[12px]">
              {proposal.fields.map((field) => (
                <div
                  key={field.key}
                  className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-0.5 sm:gap-3 px-3 py-2"
                >
                  <dt className="text-[var(--ink-muted)] font-medium truncate">
                    {field.label}
                  </dt>
                  <dd className="text-[var(--ink)] font-mono text-[11.5px] break-words tabular-nums">
                    {field.value || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2.5 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/40">
        {isProposed ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--ink-muted)]">
              {isHighRisk
                ? 'Please review before confirming.'
                : 'Nothing changes until you confirm.'}
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => void handleCancelClick()}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {pendingAction === 'cancel' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmClick()}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-[12px] font-medium text-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                style={{
                  backgroundColor: isHighRisk
                    ? 'var(--status-denied)'
                    : 'var(--accent-cta)',
                }}
              >
                {pendingAction === 'confirm' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>
                  {pendingAction === 'confirm'
                    ? proposal.actionType === 'export.bulk'
                      ? 'Preparing…'
                      : 'Saving…'
                    : 'Confirm'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {proposal.resultMessage && (
                <span className="text-[var(--ink-secondary)] break-words">
                  {proposal.resultMessage}
                </span>
              )}
              {showBulkDownload && (
                <BulkExportDownloadButton
                  proposal={proposal}
                  conversationId={conversationId}
                />
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto shrink-0 text-[10.5px] text-[var(--ink-muted)]">
              {proposal.auditId && (
                <span
                  className="font-mono px-1.5 py-0.5 rounded bg-[var(--canvas)] border border-[var(--rule)]"
                  title={`Audit ID: ${proposal.auditId}`}
                >
                  #{formatShortAuditId(proposal.auditId)}
                </span>
              )}
              {resolvedTime && <span className="tabular-nums">{resolvedTime}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function CopilotActionBatchCard({
  proposals,
  onConfirmAll,
  onCancelAll,
  busy = false,
  conversationId,
}: CopilotActionBatchCardProps) {
  const [pendingAction, setPendingAction] = useState<'confirm' | 'cancel' | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});
  const [downloadingAll, setDownloadingAll] = useState(false);
  const isBusy = busy || pendingAction !== null;

  const hasProposed = proposals.some((p) => p.status === 'Proposed');
  const activeProposals = proposals.filter((p) => {
    const key = p.actionId || `${p.actionType}-${p.title}`;
    return p.status !== 'Proposed' || !excludedIds[key];
  });
  const selectedPendingCount = activeProposals.filter((p) => p.status === 'Proposed').length;
  const hasExcluded = proposals.some((p) => {
    const key = p.actionId || `${p.actionType}-${p.title}`;
    return p.status === 'Proposed' && excludedIds[key];
  });
  const executedExports = proposals.filter(
    (p) => p.status === 'Executed' && getBulkExportParams(p) !== null
  );
  const hasHighRisk = activeProposals.some((p) => p.status === 'Proposed' && p.riskLevel === 'high');
  const executedCount = proposals.filter((p) => p.status === 'Executed').length;
  const failedCount = proposals.filter((p) => p.status === 'Failed').length;
  const cancelledCount = proposals.filter((p) => p.status === 'Cancelled').length;
  const allDone = proposals.length > 0 && executedCount === proposals.length;
  const allCancelled = proposals.length > 0 && cancelledCount === proposals.length;

  const batchStatus: CopilotActionProposal['status'] = hasProposed
    ? 'Proposed'
    : allDone
      ? 'Executed'
      : allCancelled
        ? 'Cancelled'
        : failedCount > 0
          ? 'Failed'
          : executedCount > 0
            ? 'Executed'
            : 'Skipped';

  async function handleConfirmAllClick() {
    if (isBusy || !hasProposed || selectedPendingCount === 0) return;
    setPendingAction('confirm');
    try {
      await onConfirmAll(hasExcluded ? activeProposals.filter((p) => p.status === 'Proposed') : proposals);
    } finally {
      setPendingAction(null);
    }
  }

  async function handleDownloadAllExports() {
    if (downloadingAll || executedExports.length === 0) return;
    setDownloadingAll(true);
    let ok = 0;
    let failed = 0;
    let lastError = '';
    try {
      for (const step of executedExports) {
        const params = getBulkExportParams(step);
        if (!params) continue;
        try {
          await apiClient.exportCopilotBulkData({
            dataset: params.dataset,
            format: params.format,
            conversationId: conversationId ?? undefined,
          });
          ok += 1;
        } catch (err: unknown) {
          failed += 1;
          lastError = err instanceof Error ? err.message : 'Download failed.';
        }
      }
      if (ok > 0 && failed === 0) {
        toast.success(`Downloaded ${ok} export file${ok === 1 ? '' : 's'}.`);
      } else if (ok > 0 && failed > 0) {
        toast.warning(`Downloaded ${ok} file${ok === 1 ? '' : 's'}; ${failed} failed (${lastError}).`);
      } else if (failed > 0) {
        toast.error(lastError || 'Batch download failed.');
      }
    } finally {
      setDownloadingAll(false);
    }
  }

  async function handleCancelAllClick() {
    if (isBusy || !hasProposed) return;
    setPendingAction('cancel');
    try {
      await onCancelAll(proposals);
    } finally {
      setPendingAction(null);
    }
  }

  function toggleStep(id: string) {
    setExpandedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const cardAccentBorder = hasHighRisk
    ? 'var(--alert-error-border)'
    : allDone
      ? 'var(--alert-success-border)'
      : !hasProposed && failedCount > 0
        ? 'var(--alert-error-border)'
        : 'var(--rule-strong)';

  return (
    <div
      className="rounded-lg border bg-[var(--surface)] overflow-hidden"
      style={{ borderColor: cardAccentBorder }}
      role="region"
      aria-label={`Action batch with ${proposals.length} steps`}
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <StatusBadge status={batchStatus} />
          <h4 className="text-[13px] font-semibold text-[var(--ink)]">
            {proposals.length} actions
          </h4>
        </div>

        <span className="text-[11px] font-mono text-[var(--ink-muted)] tabular-nums shrink-0">
          {hasProposed
            ? `${proposals.filter((p) => p.status === 'Proposed').length} pending`
            : `${executedCount}/${proposals.length} done`}
        </span>
      </div>

      {/* Numbered Steps */}
      <ol className="divide-y divide-[var(--rule)]">
        {proposals.map((step, idx) => {
          const stepKey = step.actionId || `${step.actionType}-${idx}`;
          const excludeKey = step.actionId || `${step.actionType}-${step.title}`;
          const isExcluded = step.status === 'Proposed' && Boolean(excludedIds[excludeKey]);
          const risk = RISK_META[step.riskLevel] ?? RISK_META.medium;
          const RiskIcon = risk.Icon;
          const hasFields = step.fields.length > 0;
          const defaultExpanded = step.status === 'Proposed' && step.fields.length <= 5;
          const isExpanded = expandedSteps[stepKey] ?? defaultExpanded;
          const resolvedTime = formatResolvedTime(step.resolvedAt);

          return (
            <li
              key={stepKey}
              className={`px-3.5 py-3 space-y-2 transition-opacity ${isExcluded ? 'opacity-45' : ''}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <span className="mt-0.5 w-5 h-5 rounded-full bg-[var(--canvas)] border border-[var(--rule-strong)] inline-flex items-center justify-center text-[10.5px] font-mono font-medium text-[var(--ink-secondary)] shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[12.5px] font-semibold text-[var(--ink)] leading-snug">
                        {step.title}
                      </span>
                      {step.riskLevel === 'high' && step.status === 'Proposed' && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border text-[10px] font-medium"
                          style={risk.style}
                        >
                          <RiskIcon className="w-2.5 h-2.5" />
                          <span>{risk.label}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--ink-secondary)] leading-snug">
                      {step.summary}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <StatusBadge status={isExcluded ? 'Skipped' : step.status} />
                  {step.status === 'Proposed' && proposals.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExcludedIds((prev) => ({ ...prev, [excludeKey]: !prev[excludeKey] }))
                      }
                      title={isExcluded ? 'Include this step' : 'Skip this step'}
                      aria-label={isExcluded ? 'Include this step' : 'Skip this step'}
                      className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {hasFields && (
                    <button
                      type="button"
                      onClick={() => toggleStep(stepKey)}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? 'Hide step details' : 'Show step details'}
                      className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {hasFields && isExpanded && (
                <div className="ml-7 rounded-md border border-[var(--rule)] bg-[var(--canvas)] overflow-hidden">
                  <dl className="divide-y divide-[var(--rule)] text-[11.5px]">
                    {step.fields.map((field) => (
                      <div
                        key={field.key}
                        className="grid grid-cols-1 sm:grid-cols-[128px_1fr] gap-0.5 sm:gap-3 px-2.5 py-1.5"
                      >
                        <dt className="text-[var(--ink-muted)] font-medium truncate">
                          {field.label}
                        </dt>
                        <dd className="text-[var(--ink)] font-mono text-[11px] break-words tabular-nums">
                          {field.value || '—'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {step.status !== 'Proposed' &&
                (step.resultMessage || step.auditId || (step.status === 'Executed' && getBulkExportParams(step) !== null)) && (
                  <div className="ml-7 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {step.resultMessage && (
                        <span
                          className="break-words"
                          style={{
                            color:
                              step.status === 'Failed'
                                ? 'var(--alert-error-ink)'
                                : 'var(--ink-muted)',
                          }}
                        >
                          {step.resultMessage}
                        </span>
                      )}
                      {step.status === 'Executed' && getBulkExportParams(step) !== null && (
                        <BulkExportDownloadButton
                          proposal={step}
                          conversationId={conversationId}
                          disabled={downloadingAll}
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-2 ml-auto shrink-0 text-[10px] text-[var(--ink-muted)]">
                      {step.auditId && (
                        <span className="font-mono" title={`Audit ID: ${step.auditId}`}>
                          #{formatShortAuditId(step.auditId)}
                        </span>
                      )}
                      {resolvedTime && <span className="tabular-nums">{resolvedTime}</span>}
                    </div>
                  </div>
                )}
            </li>
          );
        })}
      </ol>

      {/* Footer */}
      <div className="px-3.5 py-2.5 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/40">
        {hasProposed ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--ink-muted)]">
              {hasHighRisk
                ? 'Includes high-risk changes. Review each step first.'
                : 'Steps run in order after you confirm.'}
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => void handleCancelAllClick()}
                disabled={isBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {pendingAction === 'cancel' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmAllClick()}
                disabled={isBusy || selectedPendingCount === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-[12px] font-medium text-white disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                style={{
                  backgroundColor: hasHighRisk
                    ? 'var(--status-denied)'
                    : 'var(--accent-cta)',
                }}
              >
                {pendingAction === 'confirm' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>
                  {pendingAction === 'confirm'
                    ? 'Running…'
                    : hasExcluded
                      ? `Confirm selected (${selectedPendingCount})`
                      : `Confirm all (${proposals.length})`}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--ink-muted)] tabular-nums">
            <span>
              {allDone
                ? `All ${proposals.length} actions completed.`
                : allCancelled
                  ? 'Batch cancelled.'
                  : `Completed ${executedCount} of ${proposals.length} actions.`}
            </span>
            {executedExports.length > 1 && (
              <button
                type="button"
                onClick={() => void handleDownloadAllExports()}
                disabled={downloadingAll}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-tint)] hover:bg-[var(--accent-tint-hover)] text-[11.5px] font-medium text-[var(--accent)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0"
              >
                {downloadingAll ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>
                  {downloadingAll ? 'Downloading…' : `Download all (${executedExports.length})`}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

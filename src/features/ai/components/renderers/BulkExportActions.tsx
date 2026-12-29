import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '../../../../shared/api/apiClient';
import type { CopilotActionProposal } from '../../types';
import { CsvTableRenderer } from './CsvTableRenderer';
import { DraggablePreviewModal } from './DraggablePreviewModal';
import { PdfPreviewRenderer } from './PdfPreviewRenderer';

export type BulkExportFormat = 'csv' | 'json' | 'xlsx' | 'pdf';

export function getBulkExportParams(proposal: CopilotActionProposal): {
  dataset: string;
  format: BulkExportFormat;
} | null {
  if (proposal.actionType !== 'export.bulk') return null;
  const dataset = proposal.parameters?.dataset?.trim();
  if (!dataset) return null;
  const rawFormat = (proposal.parameters?.format ?? '').trim().toLowerCase().replace(/^\./, '');
  const format: BulkExportFormat =
    rawFormat === 'json'
      ? 'json'
      : rawFormat === 'xlsx' || rawFormat === 'xls' || rawFormat === 'excel' || rawFormat === 'spreadsheet'
        ? 'xlsx'
        : rawFormat === 'pdf'
          ? 'pdf'
          : 'csv';
  return { dataset, format };
}

type PreviewPayload = Awaited<ReturnType<typeof apiClient.fetchCopilotBulkDataPreview>>;

interface BulkExportActionsProps {
  proposal: CopilotActionProposal;
  conversationId?: string | null;
  disabled?: boolean;
}

function formatIcon(format: BulkExportFormat) {
  switch (format) {
    case 'pdf':
      return <FileText className="w-4 h-4 text-rose-500" />;
    case 'xlsx':
    case 'csv':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600" />;
    case 'json':
      return <FileJson className="w-4 h-4 text-[var(--accent)]" />;
  }
}

export function BulkExportActions({
  proposal,
  conversationId,
  disabled = false,
}: BulkExportActionsProps) {
  const [downloading, setDownloading] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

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

  async function handlePreview() {
    if (!exportParams || loadingPreview || disabled) return;
    setLoadingPreview(true);
    try {
      const data = await apiClient.fetchCopilotBulkDataPreview({
        dataset: exportParams.dataset,
        format: exportParams.format,
        conversationId: conversationId ?? undefined,
      });
      setPreview(data);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleDownloadXlsxFromPreview() {
    if (!preview || preview.kind !== 'xlsx') return;
    try {
      const exporters = await import('../../utils/aiExporters');
      const filename = exporters.exportBulkDatasetXlsx(preview.rawPayload);
      toast.success(`Downloaded ${filename}.`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Download failed.');
    }
  }

  function handleDownloadJsonFromPreview() {
    if (!preview || preview.kind !== 'json') return;
    const blob = new Blob([preview.text], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = preview.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Downloaded ${preview.filename}.`);
  }

  async function handleCopyJson() {
    if (!preview || preview.kind !== 'json') return;
    try {
      await navigator.clipboard.writeText(preview.text);
      setCopiedJson(true);
      toast.success('JSON copied to clipboard.');
      window.setTimeout(() => setCopiedJson(false), 1500);
    } catch {
      toast.error('Unable to copy JSON.');
    }
  }

  const rowSubtitle =
    preview && preview.rowCount !== null
      ? `${preview.rowCount.toLocaleString()} row${preview.rowCount === 1 ? '' : 's'}`
      : undefined;

  return (
    <>
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void handlePreview()}
          disabled={loadingPreview || disabled}
          aria-label={`Preview ${exportParams.dataset} .${exportParams.format}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11.5px] font-medium text-[var(--ink)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0"
        >
          {loadingPreview ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Eye className="w-3 h-3 text-[var(--accent)]" />
          )}
          <span>{loadingPreview ? 'Loading…' : 'Preview'}</span>
        </button>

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
      </div>

      {preview && (
        <DraggablePreviewModal
          open
          onClose={() => setPreview(null)}
          title={preview.filename}
          subtitle={rowSubtitle}
          icon={formatIcon(exportParams.format)}
          widthClass={preview.kind === 'csv' || preview.kind === 'xlsx' ? 'max-w-4xl' : 'max-w-3xl'}
          heightClass="h-[600px]"
          flushBody={preview.kind === 'pdf'}
          headerActions={
            preview.kind === 'xlsx' ? (
              <button
                type="button"
                onClick={() => void handleDownloadXlsxFromPreview()}
                className="h-6 px-2 rounded-sm border border-[var(--accent-border)] bg-[var(--accent-tint)] hover:bg-[var(--accent-tint-hover)] text-[10.5px] font-medium text-[var(--accent)] inline-flex items-center gap-1 transition-colors"
              >
                <Download className="w-3 h-3" />
                <span>.xlsx</span>
              </button>
            ) : preview.kind === 'json' ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyJson()}
                  className="h-6 px-2 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[10.5px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
                >
                  {copiedJson ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedJson ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJsonFromPreview}
                  className="h-6 px-2 rounded-sm border border-[var(--accent-border)] bg-[var(--accent-tint)] hover:bg-[var(--accent-tint-hover)] text-[10.5px] font-medium text-[var(--accent)] inline-flex items-center gap-1 transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>.json</span>
                </button>
              </div>
            ) : undefined
          }
        >
          {preview.kind === 'pdf' && (
            <PdfPreviewRenderer
              blob={preview.blob}
              filename={preview.filename}
              title={preview.filename}
              heightClass="flex-1 min-h-0"
              frameless
            />
          )}

          {preview.kind === 'csv' && (
            <CsvTableRenderer
              csvText={preview.text}
              title={preview.filename}
              pageSize={25}
              maxBodyHeightClass="max-h-none"
            />
          )}

          {preview.kind === 'xlsx' && (
            <CsvTableRenderer
              columns={preview.columns}
              rows={preview.rows}
              title={preview.filename}
              pageSize={25}
              maxBodyHeightClass="max-h-none"
            />
          )}

          {preview.kind === 'json' && (
            <pre className="p-3.5 rounded-md border border-[var(--rule)] bg-[var(--canvas)] overflow-auto text-[12px] font-mono leading-relaxed text-[var(--ink-secondary)]">
              <code>{preview.text}</code>
            </pre>
          )}
        </DraggablePreviewModal>
      )}
    </>
  );
}

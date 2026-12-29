import { useState } from 'react';
import {
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Paperclip,
  X,
} from 'lucide-react';
import type { CopilotAttachment } from '../../types';
import { CsvTableRenderer } from './CsvTableRenderer';
import { DraggablePreviewModal } from './DraggablePreviewModal';
import { MarkdownRenderer } from './MarkdownRenderer';
import { PdfPreviewRenderer } from './PdfPreviewRenderer';

interface AttachmentPreviewBarProps {
  attachment: CopilotAttachment;
  onClear: () => void;
  compact?: boolean;
}

type PreviewKind = 'pdf' | 'csv' | 'markdown' | 'image' | 'text' | null;

function detectPreviewKind(attachment: CopilotAttachment): PreviewKind {
  const lower = attachment.name.toLowerCase();
  if ((attachment.mimeType === 'application/pdf' || lower.endsWith('.pdf')) && attachment.base64) {
    return 'pdf';
  }
  if (
    (attachment.mimeType.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lower)) &&
    attachment.base64
  ) {
    return 'image';
  }
  if (attachment.text !== undefined) {
    if (
      lower.endsWith('.csv') ||
      lower.endsWith('.tsv') ||
      attachment.mimeType === 'text/csv' ||
      attachment.mimeType === 'text/tab-separated-values'
    ) {
      return 'csv';
    }
    if (/\.(md|markdown)$/i.test(lower) || attachment.mimeType === 'text/markdown') {
      return 'markdown';
    }
    return 'text';
  }
  return null;
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderKindIcon(kind: PreviewKind) {
  switch (kind) {
    case 'pdf':
      return <FileText className="w-4 h-4 text-rose-500" />;
    case 'csv':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600" />;
    case 'markdown':
      return <FileCode2 className="w-4 h-4 text-[var(--accent)]" />;
    case 'image':
      return <ImageIcon className="w-4 h-4 text-sky-500" />;
    default:
      return <Paperclip className="w-4 h-4 text-[var(--ink-muted)]" />;
  }
}

export function AttachmentPreviewBar({
  attachment,
  onClear,
}: AttachmentPreviewBarProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const kind = detectPreviewKind(attachment);
  const sizeLabel = formatSize(attachment.sizeBytes);

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-sm bg-[var(--accent-tint)] border border-[var(--accent-border)] text-xs text-[var(--accent)]">
        <button
          type="button"
          onClick={() => kind && setPreviewOpen(true)}
          disabled={!kind}
          className={`inline-flex items-center gap-1.5 min-w-0 text-left ${
            kind ? 'hover:opacity-85 cursor-pointer' : 'cursor-default'
          }`}
          title={kind ? `Preview ${attachment.name}` : attachment.name}
        >
          <Paperclip className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate font-medium">{attachment.name}</span>
          {sizeLabel && (
            <span className="text-[10px] font-mono opacity-75 shrink-0">{sizeLabel}</span>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {kind && (
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              aria-label="Preview attachment"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm hover:bg-[var(--accent)]/15 text-[10.5px] font-medium transition-colors"
            >
              <Eye className="w-3 h-3" />
              <span>Preview</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPreviewOpen(false);
              onClear();
            }}
            aria-label="Remove attachment"
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <DraggablePreviewModal
        open={previewOpen && Boolean(kind)}
        onClose={() => setPreviewOpen(false)}
        title={attachment.name}
        subtitle={sizeLabel || undefined}
        icon={renderKindIcon(kind)}
        widthClass={kind === 'csv' ? 'max-w-4xl' : 'max-w-3xl'}
        heightClass={kind === 'image' ? 'h-[520px]' : 'h-[600px]'}
        flushBody={kind === 'pdf'}
      >
        {attachment.truncated && (kind === 'markdown' || kind === 'text') && (
          <div className="mb-3 px-3 py-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300">
            Showing a preview of the first 30,000 characters of this file.
          </div>
        )}

        {kind === 'pdf' && attachment.base64 && (
          <PdfPreviewRenderer
            base64={attachment.base64}
            filename={attachment.name}
            title={attachment.name}
            heightClass="flex-1 min-h-0"
            frameless
          />
        )}

        {kind === 'csv' && attachment.text !== undefined && (
          <CsvTableRenderer
            csvText={attachment.text}
            delimiter={
              attachment.name.toLowerCase().endsWith('.tsv') ||
              attachment.mimeType === 'text/tab-separated-values'
                ? '\t'
                : undefined
            }
            title={attachment.name}
            pageSize={25}
            maxBodyHeightClass="max-h-none"
            inputTruncated={attachment.truncated}
          />
        )}

        {kind === 'markdown' && attachment.text !== undefined && (
          <MarkdownRenderer markdown={attachment.text} />
        )}

        {kind === 'image' && attachment.base64 && (
          <div className="flex-1 flex items-center justify-center min-h-0">
            <img
              src={`data:${attachment.mimeType || 'image/png'};base64,${attachment.base64}`}
              alt={attachment.name}
              className="max-w-full max-h-full rounded object-contain"
            />
          </div>
        )}

        {kind === 'text' && attachment.text !== undefined && (
          <pre className="p-3 rounded-md border border-[var(--rule)] bg-[var(--canvas)] overflow-auto text-[12px] font-mono leading-relaxed text-[var(--ink-secondary)]">
            <code>{attachment.text}</code>
          </pre>
        )}
      </DraggablePreviewModal>
    </>
  );
}

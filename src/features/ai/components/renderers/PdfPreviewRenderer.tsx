import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Download, ExternalLink, FileText, X } from 'lucide-react';

interface PdfPreviewRendererProps {
  /** Pre-built PDF Blob (e.g. from jsPDF output). */
  blob?: Blob | null;
  /** Raw base64-encoded PDF content (without `data:` prefix). */
  base64?: string | null;
  title?: string;
  filename?: string;
  heightClass?: string;
  /** Removes the outer card border and toolbar when embedded inside DraggablePreviewModal. */
  frameless?: boolean;
  onClose?: () => void;
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function decodeBase64ToPdfBlob(base64: string): Blob {
  const clean = base64.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'application/pdf' });
}

export function PdfPreviewRenderer({
  blob,
  base64,
  title,
  filename = 'document.pdf',
  heightClass = 'h-[420px]',
  frameless = false,
  onClose,
}: PdfPreviewRendererProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  const resolved = useMemo<{ blob: Blob | null; error: string | null }>(() => {
    if (blob) {
      return blob.size > 0
        ? { blob: blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' }), error: null }
        : { blob: null, error: 'PDF content is empty.' };
    }
    if (base64) {
      try {
        const decoded = decodeBase64ToPdfBlob(base64);
        return decoded.size > 0
          ? { blob: decoded, error: null }
          : { blob: null, error: 'PDF content is empty.' };
      } catch {
        return { blob: null, error: 'Unable to decode PDF data.' };
      }
    }
    return { blob: null, error: 'No PDF data provided.' };
  }, [blob, base64]);

  useEffect(() => {
    if (!resolved.blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(resolved.blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [resolved.blob]);

  function handleDownload() {
    if (!objectUrl) return;
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const sizeLabel = resolved.blob ? formatByteSize(resolved.blob.size) : '';

  const toolbarActions = objectUrl ? (
    <>
      <a
        href={objectUrl}
        target="_blank"
        rel="noopener noreferrer"
        title="Open PDF in new tab"
        aria-label="Open PDF in new tab"
        className="h-6 px-1.5 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[10.5px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
      >
        <ExternalLink className="w-3 h-3" />
        <span className="hidden sm:inline">Open</span>
      </a>
      <button
        type="button"
        onClick={handleDownload}
        title="Download PDF"
        aria-label="Download PDF"
        className="h-6 px-1.5 rounded-sm border border-[var(--rule)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[10.5px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
      >
        <Download className="w-3 h-3" />
        <span className="hidden sm:inline">Download</span>
      </button>
    </>
  ) : null;

  const body = resolved.error ? (
    <div className="px-4 py-6 flex-1 flex items-center justify-center gap-2 text-xs text-rose-600 dark:text-rose-400">
      <AlertCircle className="w-4 h-4 shrink-0" />
      <span>{resolved.error}</span>
    </div>
  ) : objectUrl ? (
    <object
      data={objectUrl}
      type="application/pdf"
      aria-label={title || filename}
      className={`w-full ${heightClass} bg-[var(--canvas)] block`}
    >
      <div className="px-4 py-6 text-center space-y-2 text-xs text-[var(--ink-secondary)]">
        <p>Inline PDF preview is not available in this browser.</p>
        <div className="flex items-center justify-center gap-2">
          <a
            href={objectUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--rule-strong)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[var(--ink)]"
          >
            <ExternalLink className="w-3 h-3" />
            Open in new tab
          </a>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-cta)] text-white hover:bg-[var(--accent-cta-hover)]"
          >
            <Download className="w-3 h-3" />
            Download PDF
          </button>
        </div>
      </div>
    </object>
  ) : (
    <div className={`w-full ${heightClass} flex items-center justify-center text-xs text-[var(--ink-muted)]`}>
      Preparing PDF preview…
    </div>
  );

  if (frameless) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        {toolbarActions && (
          <div className="shrink-0 px-3 py-1.5 border-b border-[var(--rule)] bg-[var(--canvas)]/60 flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-mono text-[var(--ink-muted)] truncate">
              {filename}
              {sizeLabel ? ` · ${sizeLabel}` : ''}
            </span>
            <div className="flex items-center gap-1 shrink-0">{toolbarActions}</div>
          </div>
        )}
        <div className="flex-1 min-h-0 flex flex-col">{body}</div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--rule)] overflow-hidden bg-[var(--surface)]">
      {/* Toolbar */}
      <div className="px-3 py-2 border-b border-[var(--rule)] bg-[var(--surface-subtle)]/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
          <span className="text-[12px] font-semibold text-[var(--ink)] truncate">
            {title || filename}
          </span>
          {sizeLabel && (
            <span className="text-[10px] font-mono text-[var(--ink-muted)] shrink-0">
              {sizeLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {toolbarActions}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close PDF preview"
              aria-label="Close PDF preview"
              className="h-6 w-6 rounded-sm text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {body}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Check, Code2, Copy, Eye, Table2 } from 'lucide-react';
import { toast } from 'sonner';
import { looksLikeCsv } from '../../utils/csvParser';
import { CsvTableRenderer } from './CsvTableRenderer';

interface CodeBlockCardProps {
  lang: string;
  code: string;
  /** False while the assistant is still streaming an unterminated fence. */
  closed?: boolean;
  /** Optional override to render markdown code blocks via parent renderer without circular imports. */
  renderMarkdownPreview?: (markdown: string) => React.ReactNode;
}

const CSV_LANGS = new Set(['csv', 'tsv']);
const MD_LANGS = new Set(['md', 'markdown']);

export function CodeBlockCard({
  lang,
  code,
  closed = true,
  renderMarkdownPreview,
}: CodeBlockCardProps) {
  const normalizedLang = lang.trim().toLowerCase();
  const isCsvCandidate = useMemo(
    () => closed && CSV_LANGS.has(normalizedLang) && looksLikeCsv(code),
    [closed, normalizedLang, code]
  );
  const isMdCandidate = useMemo(
    () => closed && MD_LANGS.has(normalizedLang) && Boolean(renderMarkdownPreview) && code.trim().length > 0,
    [closed, normalizedLang, renderMarkdownPreview, code]
  );

  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [copied, setCopied] = useState(false);

  const showCsvTable = isCsvCandidate && viewMode === 'preview';
  const showMdPreview = isMdCandidate && viewMode === 'preview';

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success('Code copied.');
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Unable to copy code.');
    }
  }

  return (
    <div className="my-2 rounded-md border border-[var(--rule)] bg-[var(--canvas)] overflow-hidden">
      <div className="px-3 py-1 border-b border-[var(--rule)] bg-[var(--surface-subtle)] flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase tracking-wide text-[var(--ink-muted)] truncate">
          {normalizedLang || 'text'}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {(isCsvCandidate || isMdCandidate) && (
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'preview' ? 'raw' : 'preview'))}
              className="px-1.5 py-0.5 rounded-sm hover:bg-[var(--surface-hover)] text-[10px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
            >
              {viewMode === 'preview' ? (
                <>
                  <Code2 className="w-3 h-3" />
                  <span>Raw</span>
                </>
              ) : isCsvCandidate ? (
                <>
                  <Table2 className="w-3 h-3" />
                  <span>Table</span>
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" />
                  <span>Preview</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Copy code"
            aria-label="Copy code"
            className="px-1.5 py-0.5 rounded-sm hover:bg-[var(--surface-hover)] text-[10px] text-[var(--ink-secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {showCsvTable ? (
        <div className="p-2 bg-[var(--surface)]">
          <CsvTableRenderer
            csvText={code}
            delimiter={normalizedLang === 'tsv' ? '\t' : undefined}
            title={normalizedLang === 'tsv' ? 'TSV Data' : 'CSV Data'}
            pageSize={15}
            maxBodyHeightClass="max-h-64"
          />
        </div>
      ) : showMdPreview && renderMarkdownPreview ? (
        <div className="p-3 bg-[var(--surface)]">{renderMarkdownPreview(code)}</div>
      ) : (
        <pre className="p-3 overflow-x-auto text-[12px] font-mono leading-relaxed text-[var(--ink-secondary)]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

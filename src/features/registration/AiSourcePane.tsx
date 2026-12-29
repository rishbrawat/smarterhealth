import { useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FileText,
  FileUp,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { AiExtractedPatient } from '../../shared/types/healthcare';
import { AlertBanner, TextareaField } from '../../shared/ui/Primitives';
import { REQUIRED_FIELD_TARGETS } from './patientFormModel';

export interface AttachedDocument {
  name: string;
  mimeType: string;
  base64: string;
  previewUrl: string | null;
}

interface AiSourcePaneProps {
  intakeNotes: string;
  onIntakeNotesChange: (value: string) => void;
  attachedFile: AttachedDocument | null;
  onAttachFile: (doc: AttachedDocument | null) => void;
  extracting: boolean;
  extractError: string | null;
  onClearError: () => void;
  onRunExtraction: () => void;
  report: AiExtractedPatient | null;
  extractedCount: number;
}

export function AiSourcePane({
  intakeNotes,
  onIntakeNotesChange,
  attachedFile,
  onAttachFile,
  extracting,
  extractError,
  onClearError,
  onRunExtraction,
  report,
  extractedCount,
}: AiSourcePaneProps) {
  const [notesOpen, setNotesOpen] = useState(true);
  const [docOpen, setDocOpen] = useState(true);
  const [fileError, setFileError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    setFileError(null);
    onClearError();
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setFileError('Upload a JPEG, PNG, WEBP, or PDF intake document.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setFileError('Document must be smaller than 8 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      onAttachFile({
        name: file.name,
        mimeType: file.type,
        base64,
        previewUrl: file.type.startsWith('image/') ? dataUrl : null,
      });
    };
    reader.readAsDataURL(file);
  }

  function focusMissingField(label: string) {
    const target = REQUIRED_FIELD_TARGETS[label.trim().toLowerCase()];
    if (!target) return;
    const el = document.getElementById(target.domId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.focus();
    }
  }

  return (
    <aside className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 flex flex-col gap-5 lg:sticky lg:top-24">
      <div className="pb-4 border-b border-[var(--rule)]">
        <div className="text-xs font-mono text-[var(--accent)]">Source Material</div>
        <h2 className="mt-1 text-lg font-medium text-[var(--ink)]">AI Document &amp; Notes Extraction</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
          Provide referral text, phone intake notes, or an intake form / insurance card. Extracted
          values populate the review form on the right.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <section className="border border-[var(--rule)] rounded-sm bg-[var(--canvas)]/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setNotesOpen((prev) => !prev)}
            aria-expanded={notesOpen}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left bg-[var(--surface-subtle)]/60 hover:bg-[var(--surface-hover)] transition-colors"
          >
            <span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
              {notesOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
              )}
              <span>Clinical Notes</span>
            </span>
            {intakeNotes.trim().length > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[var(--accent)]">
                {intakeNotes.trim().length} chars
              </span>
            )}
          </button>

          {notesOpen && (
            <div className="p-3 border-t border-[var(--rule)] bg-[var(--surface)]">
              <TextareaField
                id="ai-source-notes"
                label="Referral Text or Phone Intake Transcript"
                rows={5}
                value={intakeNotes}
                onChange={(e) => onIntakeNotesChange(e.target.value)}
                placeholder="Paste raw referral notes, patient intake transcript, contact details, residential address, emergency contact, allergies, and insurance coverage..."
              />
            </div>
          )}
        </section>

        <section className="border border-[var(--rule)] rounded-sm bg-[var(--canvas)]/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setDocOpen((prev) => !prev)}
            aria-expanded={docOpen}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left bg-[var(--surface-subtle)]/60 hover:bg-[var(--surface-hover)] transition-colors"
          >
            <span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
              {docOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
              )}
              <span>Uploaded Document</span>
            </span>
            {attachedFile ? (
              <span className="text-[11px] font-mono text-[var(--accent)]">1 attached</span>
            ) : (
              <span className="text-[11px] text-[var(--ink-muted)]">Optional</span>
            )}
          </button>

          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={handleFileSelected}
            className="hidden"
          />

          {docOpen && (
            <div className="p-3 border-t border-[var(--rule)] bg-[var(--surface)]">
              <span className="block text-xs font-medium text-[var(--ink-secondary)]">
                Intake Form or Insurance Card (JPEG, PNG, WEBP, PDF)
              </span>

              {!attachedFile ? (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="mt-2 w-full h-28 px-4 border border-dashed border-[var(--rule-strong)] hover:border-[var(--accent)] bg-[var(--canvas)] hover:bg-[var(--accent-tint)]/60 rounded-sm flex flex-col items-center justify-center gap-1.5 text-center transition-colors"
                >
                  <FileUp className="w-4 h-4 text-[var(--accent)]" />
                  <span className="text-xs font-medium text-[var(--ink)]">
                    Select intake sheet or insurance card
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    JPEG, PNG, WEBP, or PDF up to 8 MB
                  </span>
                </button>
              ) : (
                <div className="mt-2 border border-[var(--rule)] rounded-sm bg-[var(--canvas)] p-2.5 space-y-2.5">
                  {attachedFile.previewUrl ? (
                    <img
                      src={attachedFile.previewUrl}
                      alt="Uploaded intake document preview"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-44 object-contain bg-[var(--surface)] border border-[var(--rule)] rounded-sm"
                    />
                  ) : (
                    <div className="flex items-center gap-2 px-3 py-2.5 bg-[var(--surface)] border border-[var(--rule)] rounded-sm text-xs text-[var(--ink-secondary)]">
                      <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span>PDF attached — ready for AI extraction</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[var(--ink)] truncate">
                      {attachedFile.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="text-xs font-medium text-[var(--accent)] hover:underline"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAttachFile(null);
                          if (inputRef.current) inputRef.current.value = '';
                        }}
                        aria-label="Remove document"
                        className="p-1 text-[var(--ink-muted)] hover:text-[var(--status-denied)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {(fileError || extractError) && (
        <AlertBanner
          tone="error"
          message={fileError ?? extractError ?? ''}
          onDismiss={() => {
            setFileError(null);
            onClearError();
          }}
        />
      )}

      <button
        type="button"
        disabled={extracting}
        onClick={onRunExtraction}
        className="w-full h-11 px-4 flex items-center justify-center gap-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm transition-colors whitespace-nowrap"
      >
        {extracting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Extracting Structured Demographics...</span>
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4" />
            <span>Extract Patient Fields</span>
          </>
        )}
      </button>

      {report && (
        <div className="pt-5 border-t border-[var(--rule)] space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--accent)]">Verification Summary</span>
            <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
              {extractedCount} fields populated
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
            {report.extractionNotes}
          </p>

          {report.missingFields.length > 0 && (
            <div className="pt-2">
              <div className="text-xs font-medium text-[var(--status-pending)]">
                Missing required fields — click to jump:
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
                {report.missingFields.map((fieldLabel) => (
                  <button
                    key={fieldLabel}
                    type="button"
                    onClick={() => focusMissingField(fieldLabel)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--status-pending)] hover:text-[var(--ink)] underline underline-offset-4"
                  >
                    <span>{fieldLabel}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

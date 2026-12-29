import { useEffect, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import { Printer, Sparkles } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient } from '../../shared/api/apiClient';
import {
  PREAUTH_STATUS_OPTIONS,
  type PreAuthorizationRecord,
} from '../../shared/types/healthcare';
import { CopyButton } from '../../shared/ui/CopyButton';
import {
  AlertBanner,
  DrawerPanel,
  SelectField,
  TextareaField,
  TextField,
} from '../../shared/ui/Primitives';
import {
  formatEditorialDate,
  preAuthStatusInk,
  urgencyInk,
} from '../../shared/utils/formatters';
import {
  updatePreAuthStatusSchema,
  type UpdatePreAuthStatusFormValues,
} from '../../shared/validation/schemas';

interface PreAuthDecisionDrawerProps {
  record: PreAuthorizationRecord | null;
  canUpdateStatus: boolean;
  onClose: () => void;
  onUpdated: (updated: PreAuthorizationRecord) => void;
}

export function PreAuthDecisionDrawer({
  record,
  canUpdateStatus,
  onClose,
  onUpdated,
}: PreAuthDecisionDrawerProps) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<UpdatePreAuthStatusFormValues>({
    resolver: yupResolver(updatePreAuthStatusSchema),
    defaultValues: {
      status: 'Submitted',
      payerAuthorizationCode: '',
      reviewerNotes: '',
    },
    mode: 'onTouched',
  });

  const selectedStatus = watch('status');
  const authCodeRequired = selectedStatus === 'Approved';
  const notesRequired =
    selectedStatus === 'Denied' || selectedStatus === 'More Info Required';

  useEffect(() => {
    if (record) {
      reset({
        status: record.status,
        payerAuthorizationCode: record.payerAuthorizationCode ?? '',
        reviewerNotes: record.reviewerNotes ?? '',
      });
      setError(null);
      setSavedNotice(null);
    }
  }, [record, reset]);

  async function onStatusSubmit(values: UpdatePreAuthStatusFormValues) {
    if (!record) return;
    setError(null);
    setSavedNotice(null);
    try {
      const updated = await apiClient.updatePreAuthStatus(record.preAuthId, {
        status: values.status,
        payerAuthorizationCode: values.payerAuthorizationCode.trim() || undefined,
        reviewerNotes: values.reviewerNotes.trim() || undefined,
      });
      setSavedNotice('Authorization status updated and logged.');
      toast.success(`Updated ${record.referenceNumber} status to ${updated.status}.`);
      onUpdated(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update pre-authorization status.');
    }
  }

  const formattedCost =
    record && record.estimatedCost !== null
      ? `$${record.estimatedCost.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : '—';

  const scopilotPrompt = record
    ? `Review pre-authorization ${record.referenceNumber} for ${record.patientName} (MRN ${record.patientMRN}, ${record.insuranceProvider}, status: ${record.status}, CPT ${record.procedureCode}, ICD-10 ${record.diagnosisCode}) and suggest next steps.`
    : '';

  return (
    <>
      <DrawerPanel
        open={Boolean(record)}
        onClose={onClose}
        eyebrow={record ? `${record.referenceNumber} · ${record.patientMRN}` : undefined}
        title={record ? record.patientName : ''}
        widthClass="max-w-2xl"
        headerActions={
          record ? (
            <>
              <button
                type="button"
                onClick={() => navigate(`/scopilot?prompt=${encodeURIComponent(scopilotPrompt)}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--surface-hover)] bg-[var(--surface)] border border-[var(--rule-strong)] rounded-sm transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Ask Scopilot</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Summary</span>
              </button>
            </>
          ) : undefined
        }
      >
        {record && (
          <div className="space-y-6">
            {savedNotice && (
              <AlertBanner
                tone="success"
                message={savedNotice}
                onDismiss={() => setSavedNotice(null)}
              />
            )}
            {error && (
              <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />
            )}

            {/* Status & Urgency Summary Strip */}
            <div className="pb-5 border-b border-[var(--rule)] grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-[11px] font-medium text-[var(--ink-muted)]">Status</div>
                <div className={`mt-1 text-sm font-semibold ${preAuthStatusInk(record.status)}`}>
                  {record.status}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-[var(--ink-muted)]">Urgency</div>
                <div className={`mt-1 text-sm font-medium ${urgencyInk(record.urgencyLevel)}`}>
                  {record.urgencyLevel}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-[var(--ink-muted)]">Service Date</div>
                <div className="mt-1 text-sm font-mono tabular-nums text-[var(--ink)]">
                  {formatEditorialDate(record.requestedServiceDate)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-[var(--ink-muted)]">
                  Estimated Cost
                </div>
                <div className="mt-1 text-sm font-mono tabular-nums text-[var(--ink)]">
                  {formattedCost}
                </div>
              </div>
            </div>

            {/* Structured Payer & Coding Details */}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Reference Number</dt>
                <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-[var(--ink)]">
                  <span>{record.referenceNumber}</span>
                  <CopyButton value={record.referenceNumber} label="reference number" />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Insurance Payer</dt>
                <dd className="mt-0.5 font-medium text-[var(--ink)]">
                  {record.insuranceProvider}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Policy / Group</dt>
                <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-[var(--ink)]">
                  <span>
                    {record.policyNumber}
                    {record.groupNumber ? ` · Grp ${record.groupNumber}` : ''}
                  </span>
                  {record.policyNumber && (
                    <CopyButton value={record.policyNumber} label="policy number" />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Requesting Physician</dt>
                <dd className="mt-0.5 text-[var(--ink)]">{record.requestingPhysician}</dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Service Facility</dt>
                <dd className="mt-0.5 text-[var(--ink)]">{record.facilityName}</dd>
              </div>
              <div className="sm:col-span-2 pt-3 border-t border-[var(--rule)]">
                <dt className="text-xs text-[var(--ink-muted)]">Diagnosis (ICD-10)</dt>
                <dd className="mt-1 text-[var(--ink)]">
                  <span className="font-mono text-xs font-medium text-[var(--accent)] mr-2">
                    {record.diagnosisCode}
                  </span>
                  <span>{record.diagnosisDescription}</span>
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[var(--ink-muted)]">Procedure (CPT / HCPCS)</dt>
                <dd className="mt-1 text-[var(--ink)]">
                  <span className="font-mono text-xs font-medium text-[var(--accent)] mr-2">
                    {record.procedureCode}
                  </span>
                  <span>{record.procedureDescription}</span>
                </dd>
              </div>
              <div className="sm:col-span-2 pt-3 border-t border-[var(--rule)]">
                <dt className="text-xs text-[var(--ink-muted)]">Clinical Justification</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-[var(--ink-secondary)] whitespace-pre-wrap bg-[var(--surface-subtle)] border border-[var(--rule)] rounded-sm p-3.5">
                  {record.clinicalJustification}
                </dd>
              </div>
              {record.payerAuthorizationCode && (
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Payer Authorization Code</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-sm font-medium text-[var(--accent)]">
                    <span>{record.payerAuthorizationCode}</span>
                    <CopyButton
                      value={record.payerAuthorizationCode}
                      label="authorization code"
                    />
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-[var(--ink-muted)]">Submitted</dt>
                <dd className="mt-0.5 font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                  {formatEditorialDate(record.createdAt)}
                </dd>
              </div>
            </dl>

            {/* Status Update Panel */}
            {canUpdateStatus && (
              <form
                noValidate
                onSubmit={handleSubmit(onStatusSubmit)}
                className="pt-6 border-t border-[var(--rule)] space-y-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-[var(--ink)]">
                    Payer Determination &amp; Status Update
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    Record payer review milestones, authorization codes, or additional documentation
                    notes.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <SelectField
                    id="pa-drawer-status"
                    label="Authorization Status *"
                    required
                    error={errors.status?.message}
                    {...register('status')}
                  >
                    {PREAUTH_STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </SelectField>

                  <TextField
                    id="pa-drawer-code"
                    label={
                      authCodeRequired
                        ? 'Payer Authorization Code *'
                        : 'Payer Authorization Code'
                    }
                    required={authCodeRequired}
                    maxLength={100}
                    mono
                    placeholder="Issued payer approval reference"
                    error={errors.payerAuthorizationCode?.message}
                    {...register('payerAuthorizationCode')}
                  />
                </div>

                <TextareaField
                  id="pa-drawer-notes"
                  label={
                    notesRequired ? 'Reviewer / Payer Notes *' : 'Reviewer / Payer Notes'
                  }
                  required={notesRequired}
                  maxLength={1000}
                  rows={3}
                  placeholder="Document payer determination notes or requested follow-up records..."
                  error={errors.reviewerNotes?.message}
                  {...register('reviewerNotes')}
                />

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-[var(--ink-secondary)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm whitespace-nowrap"
                  >
                    {isSubmitting ? 'Updating...' : 'Save Determination'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </DrawerPanel>

      {/* Printable Pre-Authorization Clinical Summary Sheet */}
      {record && (
        <article className="hidden print:block print-dossier-sheet text-black bg-white">
          <header className="pb-4 border-b-2 border-black flex items-baseline justify-between gap-4">
            <div>
              <div className="text-xs font-mono uppercase tracking-wider text-neutral-600">
                SmarterHealth · Pre-Authorization Clinical Summary
              </div>
              <h1 className="mt-1 text-2xl font-semibold text-black">{record.patientName}</h1>
              <div className="mt-0.5 font-mono text-xs text-neutral-700">
                MRN {record.patientMRN}
              </div>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <div className="font-semibold text-sm">{record.referenceNumber}</div>
              <div className="text-neutral-700">
                Status: {record.status} · Urgency: {record.urgencyLevel}
              </div>
              <div className="text-neutral-600">
                Submitted {formatEditorialDate(record.createdAt)}
              </div>
            </div>
          </header>

          <section className="mt-5 pb-4 border-b border-neutral-300">
            <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-600">
              Payer Coverage &amp; Scheduling
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-neutral-600">Insurance Payer</dt>
                <dd className="mt-0.5 font-medium">{record.insuranceProvider}</dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Policy / Group Number</dt>
                <dd className="mt-0.5 font-mono tabular-nums">
                  {record.policyNumber}
                  {record.groupNumber ? ` · Grp ${record.groupNumber}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Requesting Physician</dt>
                <dd className="mt-0.5">{record.requestingPhysician}</dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Service Facility</dt>
                <dd className="mt-0.5">{record.facilityName}</dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Requested Service Date</dt>
                <dd className="mt-0.5 font-mono tabular-nums">
                  {formatEditorialDate(record.requestedServiceDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Estimated Cost</dt>
                <dd className="mt-0.5 font-mono tabular-nums">{formattedCost}</dd>
              </div>
            </dl>
          </section>

          <section className="mt-5 pb-4 border-b border-neutral-300">
            <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-600">
              Clinical Coding &amp; Medical Necessity
            </h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-neutral-600">Diagnosis (ICD-10)</dt>
                <dd className="mt-0.5">
                  <span className="font-mono font-semibold mr-2">{record.diagnosisCode}</span>
                  <span>{record.diagnosisDescription}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Procedure (CPT / HCPCS)</dt>
                <dd className="mt-0.5">
                  <span className="font-mono font-semibold mr-2">{record.procedureCode}</span>
                  <span>{record.procedureDescription}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Clinical Justification</dt>
                <dd className="mt-1 p-3 border border-neutral-300 text-sm leading-relaxed whitespace-pre-wrap">
                  {record.clinicalJustification}
                </dd>
              </div>
            </dl>
          </section>

          <section className="mt-5 pb-4 border-b border-neutral-300">
            <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-600">
              Payer Determination Record
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-neutral-600">Determination Status</dt>
                <dd className="mt-0.5 font-semibold">{record.status}</dd>
              </div>
              <div>
                <dt className="text-xs text-neutral-600">Payer Authorization Code</dt>
                <dd className="mt-0.5 font-mono">
                  {record.payerAuthorizationCode ?? 'Pending issuance'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-neutral-600">Reviewer / Payer Notes</dt>
                <dd className="mt-0.5 whitespace-pre-wrap">
                  {record.reviewerNotes ?? 'No reviewer notes recorded.'}
                </dd>
              </div>
            </dl>
          </section>

          <footer className="mt-6 flex items-center justify-between text-[11px] font-mono text-neutral-500">
            <span>Confidential Pre-Authorization Summary · SmarterHealth</span>
            <span>Printed {new Date().toLocaleString()}</span>
          </footer>
        </article>
      )}
    </>
  );
}

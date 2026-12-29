import { useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import { FileCheck2, Pencil, Printer, Sparkles, Trash2 } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient } from '../../shared/api/apiClient';
import type { PatientRecord } from '../../shared/types/healthcare';
import { CopyButton } from '../../shared/ui/CopyButton';
import { AlertBanner, DrawerPanel } from '../../shared/ui/Primitives';
import { formatEditorialDate } from '../../shared/utils/formatters';
import {
  patientDemographicsSchema,
  type PatientFormValues,
} from '../../shared/validation/schemas';
import { PatientFormSections } from '../registration/PatientFormSections';
import { createEmptyPatientForm, patientRecordToUpsert } from '../registration/patientFormModel';

interface PatientDossierDrawerProps {
  patient: PatientRecord | null;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: (updated: PatientRecord) => void;
  onArchived: (patientId: string) => void;
  onStartPreAuth: (patient: PatientRecord) => void;
}

export function PatientDossierDrawer({
  patient,
  canEdit,
  onClose,
  onUpdated,
  onArchived,
  onStartPreAuth,
}: PatientDossierDrawerProps) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<PatientFormValues>({
    resolver: yupResolver(patientDemographicsSchema),
    defaultValues: createEmptyPatientForm('Manual'),
    mode: 'onTouched',
  });

  const watchedValues = useWatch({ control });

  if (!patient) return null;

  const fullName = `${patient.firstName}${patient.middleName ? ` ${patient.middleName}` : ''} ${patient.lastName}`;
  const scopilotPrompt = `Summarize the patient record for ${fullName} (MRN ${patient.mrn}) and highlight any missing demographics or insurance coverage details.`;

  function beginEdit() {
    if (!patient) return;
    reset(patientRecordToUpsert(patient));
    setEditing(true);
    setConfirmArchive(false);
    setError(null);
  }

  function handleClose() {
    setEditing(false);
    setConfirmArchive(false);
    setError(null);
    onClose();
  }

  async function onSave(values: PatientFormValues) {
    if (!patient) return;
    setError(null);
    try {
      const updated = await apiClient.updatePatient(patient.patientId, values);
      setEditing(false);
      toast.success(`Updated demographics for ${updated.firstName} ${updated.lastName}.`);
      onUpdated(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save demographic updates.');
    }
  }

  async function handleArchive() {
    if (!patient) return;
    setArchiving(true);
    setError(null);
    try {
      await apiClient.deactivatePatient(patient.patientId);
      setConfirmArchive(false);
      toast.success(`Archived patient record ${patient.mrn}.`);
      onArchived(patient.patientId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to archive patient record.');
    } finally {
      setArchiving(false);
    }
  }

  return (
    <>
      <DrawerPanel
        open={Boolean(patient)}
        onClose={handleClose}
        eyebrow={`${patient.mrn} · ${patient.registrationSource === 'AI' ? 'AI Registration' : 'Manual Entry'}`}
        title={fullName}
        widthClass="max-w-2xl"
        headerActions={
          !editing ? (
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
        {error && (
          <div className="mb-5">
            <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />
          </div>
        )}

        {!editing ? (
          <div className="space-y-7">
            {canEdit && (
              <div className="pb-5 border-b border-[var(--rule)] flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={beginEdit}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--ink)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm transition-colors whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Demographics</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartPreAuth(patient)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm transition-colors whitespace-nowrap"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>Initiate Pre-Authorization</span>
                </button>

                {!confirmArchive ? (
                  <button
                    type="button"
                    onClick={() => setConfirmArchive(true)}
                    className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--status-denied)] hover:bg-[var(--alert-error-bg)] rounded-sm transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Archive</span>
                  </button>
                ) : (
                  <div className="ml-auto flex items-center gap-2">
                    <span className="text-xs text-[var(--alert-error-ink)]">Archive record?</span>
                    <button
                      type="button"
                      disabled={archiving}
                      onClick={() => void handleArchive()}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#A62626] hover:bg-[#8F1D1D] rounded-sm"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmArchive(false)}
                      className="px-2 py-1.5 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
                Identity &amp; Clinical Profile
              </h3>
              <dl className="mt-3.5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
                <div className="col-span-2">
                  <dt className="text-xs text-[var(--ink-muted)]">Medical Record Number (MRN)</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--ink)]">
                    <span>{patient.mrn}</span>
                    <CopyButton value={patient.mrn} label="MRN" />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Date of Birth / Age</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink)]">
                    {patient.dateOfBirth} ({patient.age} yrs)
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Gender</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">{patient.gender}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Blood Group</dt>
                  <dd className="mt-0.5 font-mono text-[var(--ink)]">
                    {patient.bloodGroup ?? 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Marital Status</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {patient.maritalStatus ?? 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Preferred Language</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {patient.preferredLanguage ?? 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Known Allergies</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {patient.allergies ?? 'None recorded'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="pt-5 border-t border-[var(--rule)]">
              <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
                Contact &amp; Residential Address
              </h3>
              <dl className="mt-3.5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Primary Phone</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--ink)]">
                    <span>{patient.phone}</span>
                    {patient.phone && <CopyButton value={patient.phone} label="phone number" />}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Alternate Phone</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink)]">
                    {patient.alternatePhone ?? 'None'}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-[var(--ink-muted)]">Email Address</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1.5 text-[var(--ink)]">
                    <span>{patient.email ?? 'Not recorded'}</span>
                    {patient.email && <CopyButton value={patient.email} label="email address" />}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-[var(--ink-muted)]">Address</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {patient.addressLine1}
                    {patient.addressLine2 ? `, ${patient.addressLine2}` : ''}
                    <br />
                    {patient.city}, {patient.stateProvince} {patient.postalCode}, {patient.country}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="pt-5 border-t border-[var(--rule)]">
              <h3 className="text-xs font-semibold text-[var(--ink-secondary)]">
                Emergency Contact &amp; Insurance Coverage
              </h3>
              <dl className="mt-3.5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Emergency Contact</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {patient.emergencyContactName ?? 'Not recorded'}
                    {patient.emergencyContactRelation
                      ? ` (${patient.emergencyContactRelation})`
                      : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Emergency Phone</dt>
                  <dd className="mt-0.5 font-mono tabular-nums text-[var(--ink)]">
                    {patient.emergencyContactPhone ?? 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Primary Insurer</dt>
                  <dd className="mt-0.5 text-[var(--ink)]">
                    {patient.primaryInsuranceProvider ?? 'Self-Pay / Unspecified'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--ink-muted)]">Policy / Group</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--ink)]">
                    <span>
                      {patient.insurancePolicyNumber ?? '—'}
                      {patient.insuranceGroupNumber ? ` / Grp ${patient.insuranceGroupNumber}` : ''}
                    </span>
                    {patient.insurancePolicyNumber && (
                      <CopyButton value={patient.insurancePolicyNumber} label="policy number" />
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit(onSave)} className="space-y-6">
            <PatientFormSections
              register={register}
              errors={errors}
              values={watchedValues}
              compactGrid
              idPrefix="edit"
            />
            <div className="pt-5 border-t border-[var(--rule)] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 text-xs font-medium text-[var(--ink-secondary)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm"
              >
                {isSubmitting ? 'Saving...' : 'Save Demographics'}
              </button>
            </div>
          </form>
        )}
      </DrawerPanel>

      {/* Printable Patient Demographic Summary Sheet */}
      <article className="hidden print:block print-dossier-sheet text-black bg-white">
        <header className="pb-4 border-b-2 border-black flex items-baseline justify-between gap-4">
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-neutral-600">
              SmarterHealth · Patient Demographic Summary
            </div>
            <h1 className="mt-1 text-2xl font-semibold text-black">{fullName}</h1>
          </div>
          <div className="text-right font-mono text-xs tabular-nums">
            <div className="font-semibold text-sm">{patient.mrn}</div>
            <div className="text-neutral-600">
              Registered {formatEditorialDate(patient.createdAt)} ·{' '}
              {patient.registrationSource === 'AI' ? 'AI Registration' : 'Manual'}
            </div>
          </div>
        </header>

        <section className="mt-5 pb-4 border-b border-neutral-300">
          <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-600">
            Identity &amp; Clinical Profile
          </h2>
          <dl className="mt-3 grid grid-cols-3 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-neutral-600">Date of Birth / Age</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {patient.dateOfBirth} ({patient.age} yrs)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Gender</dt>
              <dd className="mt-0.5">{patient.gender}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Blood Group</dt>
              <dd className="mt-0.5 font-mono">{patient.bloodGroup ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Marital Status</dt>
              <dd className="mt-0.5">{patient.maritalStatus ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Preferred Language</dt>
              <dd className="mt-0.5">{patient.preferredLanguage ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Known Allergies</dt>
              <dd className="mt-0.5 font-medium">{patient.allergies ?? 'None recorded'}</dd>
            </div>
          </dl>
        </section>

        <section className="mt-5 pb-4 border-b border-neutral-300">
          <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-600">
            Contact &amp; Residential Address
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-neutral-600">Primary Phone</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{patient.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Alternate Phone</dt>
              <dd className="mt-0.5 font-mono tabular-nums">{patient.alternatePhone ?? 'None'}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Email Address</dt>
              <dd className="mt-0.5">{patient.email ?? 'Not recorded'}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Residential Address</dt>
              <dd className="mt-0.5">
                {patient.addressLine1}
                {patient.addressLine2 ? `, ${patient.addressLine2}` : ''}, {patient.city},{' '}
                {patient.stateProvince} {patient.postalCode}, {patient.country}
              </dd>
            </div>
          </dl>
        </section>

        <section className="mt-5 pb-4 border-b border-neutral-300">
          <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-600">
            Emergency Contact &amp; Insurance Coverage
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-neutral-600">Emergency Contact</dt>
              <dd className="mt-0.5">
                {patient.emergencyContactName ?? 'Not recorded'}
                {patient.emergencyContactRelation ? ` (${patient.emergencyContactRelation})` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Emergency Phone</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {patient.emergencyContactPhone ?? 'Not recorded'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Primary Insurer</dt>
              <dd className="mt-0.5">
                {patient.primaryInsuranceProvider ?? 'Self-Pay / Unspecified'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-600">Policy / Group Number</dt>
              <dd className="mt-0.5 font-mono tabular-nums">
                {patient.insurancePolicyNumber ?? '—'}
                {patient.insuranceGroupNumber ? ` / Grp ${patient.insuranceGroupNumber}` : ''}
              </dd>
            </div>
          </dl>
        </section>

        <footer className="mt-6 flex items-center justify-between text-[11px] font-mono text-neutral-500">
          <span>Confidential Clinical Record · SmarterHealth Operations</span>
          <span>Printed {new Date().toLocaleString()}</span>
        </footer>
      </article>
    </>
  );
}

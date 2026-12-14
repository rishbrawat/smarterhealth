import { useEffect, useMemo, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm, useWatch } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { apiClient } from '../../shared/api/apiClient';
import type {
  AiExtractedPatient,
  PatientRecord,
  RegistrationSource,
} from '../../shared/types/healthcare';
import { AlertBanner, PageHeader, SegmentedControl } from '../../shared/ui/Primitives';
import {
  patientDemographicsSchema,
  type PatientFormValues,
} from '../../shared/validation/schemas';
import { AiSourcePane, type AttachedDocument } from './AiSourcePane';
import { PatientFormSections } from './PatientFormSections';
import {
  createEmptyPatientForm,
  mergeAiExtraction,
  REQUIRED_FIELD_TARGETS,
} from './patientFormModel';

interface PatientRegistrationPageProps {
  onOpenPreAuthForPatient: (patient: PatientRecord) => void;
}

export function PatientRegistrationPage({
  onOpenPreAuthForPatient,
}: PatientRegistrationPageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const mode: 'manual' | 'ai' = searchParams.get('mode') === 'manual' ? 'manual' : 'ai';

  const [source, setSource] = useState<RegistrationSource>(mode === 'ai' ? 'AI' : 'Manual');
  const [intakeNotes, setIntakeNotes] = useState('');
  const [attachedFile, setAttachedFile] = useState<AttachedDocument | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<AiExtractedPatient | null>(null);
  const [extractedFields, setExtractedFields] = useState<Set<keyof PatientFormValues>>(
    () => new Set()
  );

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdPatient, setCreatedPatient] = useState<PatientRecord | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    control,
    formState: { errors, isSubmitting },
  } = useForm<PatientFormValues>({
    resolver: yupResolver(patientDemographicsSchema),
    defaultValues: createEmptyPatientForm(mode === 'ai' ? 'AI' : 'Manual'),
    mode: 'onTouched',
  });

  const watchedValues = useWatch({ control });

  useEffect(() => {
    if (mode === 'ai') {
      setSource('AI');
    } else if (!aiReport) {
      setSource('Manual');
    }
  }, [mode, aiReport]);

  const missingFieldKeys = useMemo(() => {
    const keys = new Set<keyof PatientFormValues>();
    if (!aiReport) return keys;
    for (const label of aiReport.missingFields) {
      const target = REQUIRED_FIELD_TARGETS[label.trim().toLowerCase()];
      if (target) keys.add(target.field);
    }
    return keys;
  }, [aiReport]);

  function handleModeChange(nextMode: 'manual' | 'ai') {
    setSearchParams({ mode: nextMode }, { replace: true });
    if (nextMode === 'ai') setSource('AI');
    else if (!aiReport) setSource('Manual');
  }

  async function handleRunExtraction() {
    setExtractError(null);
    if (!intakeNotes.trim() && !attachedFile) {
      setExtractError('Paste clinical intake notes or attach an intake document first.');
      return;
    }

    setExtracting(true);
    try {
      const extracted = await apiClient.aiExtractPatient({
        intakeNotes: intakeNotes.trim() || undefined,
        documentBase64: attachedFile?.base64,
        documentMimeType: attachedFile?.mimeType,
      });

      const { nextForm, extractedKeys } = mergeAiExtraction(getValues(), extracted);
      reset(nextForm);
      setExtractedFields(extractedKeys);
      setAiReport(extracted);
      setSource('AI');
      toast.success(`Extracted ${extractedKeys.size} patient fields for review.`);
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'AI extraction failed.');
    } finally {
      setExtracting(false);
    }
  }

  async function onSubmit(values: PatientFormValues) {
    setSubmitError(null);
    try {
      const created = await apiClient.createPatient({
        ...values,
        registrationSource: source,
      });
      setCreatedPatient(created);
      toast.success(`Registered ${created.firstName} ${created.lastName} (${created.mrn}).`);
      reset(createEmptyPatientForm(mode === 'ai' ? 'AI' : 'Manual'));
      setIntakeNotes('');
      setAttachedFile(null);
      setAiReport(null);
      setExtractedFields(new Set());
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to register patient.');
    }
  }

  function handleReset() {
    reset(createEmptyPatientForm(mode === 'ai' ? 'AI' : 'Manual'));
    setIntakeNotes('');
    setAttachedFile(null);
    setAiReport(null);
    setExtractedFields(new Set());
    setExtractError(null);
    setSubmitError(null);
    setCreatedPatient(null);
    setSource(mode === 'ai' ? 'AI' : 'Manual');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={mode === 'ai' ? 'AI-Assisted Registration' : 'Manual Registration'}
        title="Patient Registration"
        subtitle="Register patients manually or extract and verify patient information from clinical notes or uploaded documents."
        actions={
          <SegmentedControl
            ariaLabel="Registration workflow mode"
            value={mode}
            onChange={handleModeChange}
            options={[
              { value: 'ai', label: 'AI Registration' },
              { value: 'manual', label: 'Manual Entry' },
            ]}
          />
        }
      />

      {createdPatient && (
        <div className="bg-[var(--alert-success-bg)] border border-[var(--alert-success-border)] rounded-md px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-[var(--alert-success-ink)]">
              Registered {createdPatient.firstName} {createdPatient.lastName}
            </div>
            <div className="mt-0.5 text-xs font-mono tabular-nums text-[var(--ink-secondary)]">
              MRN {createdPatient.mrn} ·{' '}
              {createdPatient.registrationSource === 'AI' ? 'AI Registration' : 'Manual Entry'}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenPreAuthForPatient(createdPatient)}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm whitespace-nowrap"
            >
              Initiate Pre-Authorization
            </button>
            <button
              type="button"
              onClick={() => setCreatedPatient(null)}
              className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div
        className={
          mode === 'ai' ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : 'block'
        }
      >
        {mode === 'ai' && (
          <div className="lg:col-span-5">
            <AiSourcePane
              intakeNotes={intakeNotes}
              onIntakeNotesChange={setIntakeNotes}
              attachedFile={attachedFile}
              onAttachFile={setAttachedFile}
              extracting={extracting}
              extractError={extractError}
              onClearError={() => setExtractError(null)}
              onRunExtraction={() => void handleRunExtraction()}
              report={aiReport}
              extractedCount={extractedFields.size}
            />
          </div>
        )}

        <form
          noValidate
          onSubmit={handleSubmit(onSubmit)}
          className={`${
            mode === 'ai' ? 'lg:col-span-7' : ''
          } bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 sm:p-8 space-y-6`}
        >
          <div className="pb-4 border-b border-[var(--rule)] flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-medium text-[var(--ink)]">
                {mode === 'ai' ? 'Patient Information Review' : 'New Patient Demographic Record'}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {mode === 'ai'
                  ? 'Verify extracted patient information before saving the registration.'
                  : 'Fields marked with * are required to issue a Medical Record Number (MRN).'}
              </p>
            </div>
            <span className="text-xs font-mono text-[var(--ink-muted)]">
              Source: {source === 'AI' ? 'AI Registration' : 'Manual'}
            </span>
          </div>

          {submitError && (
            <AlertBanner
              tone="error"
              message={submitError}
              onDismiss={() => setSubmitError(null)}
            />
          )}

          <PatientFormSections
            register={register}
            errors={errors}
            values={watchedValues}
            extractedFields={mode === 'ai' ? extractedFields : undefined}
            missingFieldKeys={mode === 'ai' ? missingFieldKeys : undefined}
            compactGrid={mode === 'ai'}
          />

          <div className="pt-6 border-t border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <span className="text-xs text-[var(--ink-muted)]">
              An audit entry and sequential MRN will be assigned upon saving.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2.5 text-xs font-medium text-[var(--ink-secondary)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm transition-colors whitespace-nowrap"
              >
                Clear Form
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2.5 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm transition-colors whitespace-nowrap"
              >
                {isSubmitting ? 'Registering Patient...' : 'Confirm & Register Patient'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

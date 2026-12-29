import { useEffect, useState } from 'react';
import { yupResolver } from '@hookform/resolvers/yup';
import { useForm } from 'react-hook-form';
import { apiClient } from '../../shared/api/apiClient';
import {
  URGENCY_OPTIONS,
  type PatientRecord,
  type PreAuthorizationRecord,
} from '../../shared/types/healthcare';
import {
  AlertBanner,
  EmptyLedger,
  SelectField,
  TextareaField,
  TextField,
} from '../../shared/ui/Primitives';
import {
  createPreAuthSchema,
  type CreatePreAuthFormValues,
} from '../../shared/validation/schemas';

interface PreAuthComposerFormProps {
  patients: PatientRecord[];
  initialPatient?: PatientRecord | null;
  onCancel: () => void;
  onCreated: (record: PreAuthorizationRecord) => void;
  onGoToRegistration: () => void;
}

function buildDefaultValues(patient?: PatientRecord | null): CreatePreAuthFormValues {
  return {
    patientId: patient?.patientId ?? '',
    insuranceProvider: patient?.primaryInsuranceProvider ?? '',
    policyNumber: patient?.insurancePolicyNumber ?? '',
    groupNumber: patient?.insuranceGroupNumber ?? '',
    requestingPhysician: '',
    facilityName: '',
    diagnosisCode: '',
    diagnosisDescription: '',
    procedureCode: '',
    procedureDescription: '',
    requestedServiceDate: '',
    urgencyLevel: 'Routine',
    estimatedCostText: '',
    clinicalJustification: '',
  };
}

export function PreAuthComposerForm({
  patients,
  initialPatient,
  onCancel,
  onCreated,
  onGoToRegistration,
}: PreAuthComposerFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreatePreAuthFormValues>({
    resolver: yupResolver(createPreAuthSchema),
    defaultValues: buildDefaultValues(initialPatient),
    mode: 'onTouched',
  });

  const clinicalJustificationLength = (watch('clinicalJustification') ?? '').length;

  useEffect(() => {
    if (initialPatient) {
      setValue('patientId', initialPatient.patientId, { shouldValidate: true });
      if (initialPatient.primaryInsuranceProvider) {
        setValue('insuranceProvider', initialPatient.primaryInsuranceProvider, {
          shouldValidate: true,
        });
      }
      if (initialPatient.insurancePolicyNumber) {
        setValue('policyNumber', initialPatient.insurancePolicyNumber, { shouldValidate: true });
      }
      if (initialPatient.insuranceGroupNumber) {
        setValue('groupNumber', initialPatient.insuranceGroupNumber, { shouldValidate: true });
      }
    }
  }, [initialPatient, setValue]);

  const patientRegistration = register('patientId');

  async function onSubmit(values: CreatePreAuthFormValues) {
    setServerError(null);
    const parsedCost =
      values.estimatedCostText.trim() !== '' ? Number(values.estimatedCostText.trim()) : null;

    try {
      const created = await apiClient.createPreAuthorization({
        patientId: values.patientId,
        insuranceProvider: values.insuranceProvider.trim(),
        policyNumber: values.policyNumber.trim(),
        groupNumber: values.groupNumber.trim() || undefined,
        requestingPhysician: values.requestingPhysician.trim(),
        facilityName: values.facilityName.trim(),
        diagnosisCode: values.diagnosisCode.trim().toUpperCase(),
        diagnosisDescription: values.diagnosisDescription.trim(),
        procedureCode: values.procedureCode.trim().toUpperCase(),
        procedureDescription: values.procedureDescription.trim(),
        requestedServiceDate: values.requestedServiceDate,
        urgencyLevel: values.urgencyLevel,
        estimatedCost: parsedCost,
        clinicalJustification: values.clinicalJustification.trim(),
      });
      onCreated(created);
    } catch (err: unknown) {
      setServerError(
        err instanceof Error ? err.message : 'Unable to submit pre-authorization request.'
      );
    }
  }

  if (patients.length === 0) {
    return (
      <section className="bg-[var(--surface)] border border-[var(--rule)] rounded-md">
        <EmptyLedger
          title="Register a patient before initiating pre-authorization"
          description="Pre-authorization requests must be linked to an active patient MRN and demographic record."
          actions={
            <>
              <button
                type="button"
                onClick={onGoToRegistration}
                className="px-4 py-2 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] rounded-sm whitespace-nowrap"
              >
                Go to Patient Registration
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-xs font-medium text-[var(--ink-secondary)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm whitespace-nowrap"
              >
                Close
              </button>
            </>
          }
        />
      </section>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 sm:p-8 space-y-6"
    >
      <div className="pb-4 border-b border-[var(--rule)] flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium text-[var(--ink)]">
            Initiate Pre-Authorization Request
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            Select an active patient to populate coverage details, then capture payer, clinical
            coding, and medical necessity.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
        >
          Cancel
        </button>
      </div>

      {serverError && (
        <AlertBanner
          tone="error"
          message={serverError}
          onDismiss={() => setServerError(null)}
        />
      )}

      {/* Patient & Coverage */}
      <fieldset className="space-y-4">
        <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
          Patient &amp; Payer Coverage
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SelectField
            id="pa-patient"
            label="Patient *"
            required
            className="sm:col-span-2"
            error={errors.patientId?.message}
            {...patientRegistration}
            onChange={(e) => {
              void patientRegistration.onChange(e);
              const match = patients.find((p) => p.patientId === e.target.value);
              setValue('insuranceProvider', match?.primaryInsuranceProvider ?? '', {
                shouldValidate: true,
              });
              setValue('policyNumber', match?.insurancePolicyNumber ?? '', {
                shouldValidate: true,
              });
              setValue('groupNumber', match?.insuranceGroupNumber ?? '');
            }}
          >
            <option value="">Select active patient...</option>
            {patients.map((p) => (
              <option key={p.patientId} value={p.patientId}>
                {p.mrn} — {p.firstName} {p.lastName} ({p.dateOfBirth})
              </option>
            ))}
          </SelectField>
          <TextField
            id="pa-insurer"
            label="Insurance Provider *"
            required
            maxLength={150}
            placeholder="e.g. BlueCross BlueShield"
            error={errors.insuranceProvider?.message}
            {...register('insuranceProvider')}
          />
          <TextField
            id="pa-policy"
            label="Policy Number *"
            required
            maxLength={100}
            mono
            placeholder="Member / Policy ID"
            error={errors.policyNumber?.message}
            {...register('policyNumber')}
          />
          <TextField
            id="pa-group"
            label="Group Number"
            maxLength={100}
            mono
            placeholder="Optional group ID"
            error={errors.groupNumber?.message}
            {...register('groupNumber')}
          />
          <TextField
            id="pa-physician"
            label="Requesting Physician *"
            required
            maxLength={150}
            placeholder="Ordering provider full name"
            error={errors.requestingPhysician?.message}
            {...register('requestingPhysician')}
          />
          <TextField
            id="pa-facility"
            label="Service Facility *"
            required
            maxLength={150}
            className="sm:col-span-2"
            placeholder="Hospital, imaging center, or clinic name"
            error={errors.facilityName?.message}
            {...register('facilityName')}
          />
        </div>
      </fieldset>

      {/* Clinical Coding & Scheduling */}
      <fieldset className="pt-5 border-t border-[var(--rule)] space-y-4">
        <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)]">
          Clinical Coding &amp; Service Schedule
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <TextField
            id="pa-icd"
            label="Diagnosis Code (ICD-10) *"
            required
            maxLength={32}
            mono
            placeholder="e.g. M54.5"
            error={errors.diagnosisCode?.message}
            {...register('diagnosisCode', {
              onChange: (e) => {
                e.target.value = String(e.target.value).toUpperCase();
              },
            })}
          />
          <TextField
            id="pa-icd-desc"
            label="Diagnosis Description *"
            required
            maxLength={300}
            className="sm:col-span-3"
            placeholder="Primary clinical diagnosis"
            error={errors.diagnosisDescription?.message}
            {...register('diagnosisDescription')}
          />
          <TextField
            id="pa-cpt"
            label="Procedure Code (CPT/HCPCS) *"
            required
            maxLength={32}
            mono
            placeholder="e.g. 72148"
            error={errors.procedureCode?.message}
            {...register('procedureCode', {
              onChange: (e) => {
                e.target.value = String(e.target.value).toUpperCase();
              },
            })}
          />
          <TextField
            id="pa-cpt-desc"
            label="Procedure Description *"
            required
            maxLength={300}
            className="sm:col-span-3"
            placeholder="Requested procedure or diagnostic study"
            error={errors.procedureDescription?.message}
            {...register('procedureDescription')}
          />
          <TextField
            id="pa-service-date"
            label="Requested Service Date *"
            required
            type="date"
            mono
            error={errors.requestedServiceDate?.message}
            {...register('requestedServiceDate')}
          />
          <SelectField
            id="pa-urgency"
            label="Clinical Urgency *"
            required
            error={errors.urgencyLevel?.message}
            {...register('urgencyLevel')}
          >
            {URGENCY_OPTIONS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </SelectField>
          <TextField
            id="pa-cost"
            label="Estimated Cost (USD)"
            type="number"
            min="0"
            max="10000000"
            step="0.01"
            mono
            placeholder="0.00"
            error={errors.estimatedCostText?.message}
            {...register('estimatedCostText')}
          />
        </div>

        <div>
          <TextareaField
            id="pa-justification"
            label="Clinical Justification & Medical Necessity *"
            required
            maxLength={4000}
            rows={4}
            placeholder="Document relevant clinical findings, conservative treatments attempted, and medical necessity supporting payer authorization..."
            error={errors.clinicalJustification?.message}
            {...register('clinicalJustification')}
          />
          <div className="mt-1 text-right text-[11px] font-mono tabular-nums text-[var(--ink-muted)]">
            {clinicalJustificationLength}/4000
          </div>
        </div>
      </fieldset>

      <div className="pt-5 border-t border-[var(--rule)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <span className="text-xs text-[var(--ink-muted)]">
          A sequential reference number (PA-YYYY-XXXXX) will be assigned upon submission.
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 text-xs font-medium text-[var(--ink-secondary)] bg-[var(--surface)] border border-[var(--rule-strong)] hover:bg-[var(--surface-hover)] rounded-sm transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-5 py-2.5 text-xs font-medium text-white bg-[var(--accent-cta)] hover:bg-[var(--accent-cta-hover)] disabled:opacity-60 rounded-sm transition-colors whitespace-nowrap"
          >
            {isSubmitting ? 'Submitting Request...' : 'Submit Pre-Authorization'}
          </button>
        </div>
      </div>
    </form>
  );
}

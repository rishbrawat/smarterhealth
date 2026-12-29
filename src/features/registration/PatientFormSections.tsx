import type { FocusEvent } from 'react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import {
  BLOOD_GROUP_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_STATUS_OPTIONS,
} from '../../shared/types/healthcare';
import { SelectField, TextField } from '../../shared/ui/Primitives';
import { smartTitleCase } from '../../shared/utils/formatters';
import type { PatientFormValues } from '../../shared/validation/schemas';

const trimLower = (value: string) => value.trim().toLowerCase();
const trimUpper = (value: string) => value.trim().toUpperCase();

function computeAgeYears(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month, day));
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

interface PatientFormSectionsProps {
  register: UseFormRegister<PatientFormValues>;
  errors: FieldErrors<PatientFormValues>;
  values?: Partial<PatientFormValues>;
  extractedFields?: ReadonlySet<keyof PatientFormValues>;
  missingFieldKeys?: ReadonlySet<keyof PatientFormValues>;
  compactGrid?: boolean;
  idPrefix?: string;
}

export function PatientFormSections({
  register,
  errors,
  values,
  extractedFields,
  missingFieldKeys,
  compactGrid = false,
  idPrefix = 'reg',
}: PatientFormSectionsProps) {
  const isExtracted = (key: keyof PatientFormValues) =>
    extractedFields?.has(key) ? ('extracted' as const) : null;

  const isMissing = (key: keyof PatientFormValues) =>
    Boolean(missingFieldKeys?.has(key) && !String(values?.[key] ?? '').trim());

  const gridCols4 = compactGrid
    ? 'grid-cols-1 sm:grid-cols-2'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
  const gridCols3 = compactGrid
    ? 'grid-cols-1 sm:grid-cols-2'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  const registerNormalized = (
    name: keyof PatientFormValues,
    transform: (value: string) => string
  ) => {
    const registered = register(name);
    return {
      ...registered,
      onBlur: (event: FocusEvent<HTMLInputElement>) => {
        const next = transform(event.target.value);
        if (next !== event.target.value) {
          event.target.value = next;
          void registered.onChange(event);
        }
        return registered.onBlur(event);
      },
    };
  };

  const computedAge = computeAgeYears(values?.dateOfBirth ?? '');
  const emergencyNameRequired = Boolean(values?.emergencyContactPhone?.trim());
  const insuranceProviderRequired = Boolean(values?.insurancePolicyNumber?.trim());

  return (
    <div className="space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-[var(--ink)]">Identity &amp; Demographics</h3>
        <div className={`mt-4 grid ${gridCols4} gap-4`}>
          <TextField
            id={`${idPrefix}-firstName`}
            label="First Name *"
            required
            maxLength={100}
            provenance={isExtracted('firstName')}
            missingHighlight={isMissing('firstName')}
            error={errors.firstName?.message}
            {...registerNormalized('firstName', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-middleName`}
            label="Middle Name"
            maxLength={100}
            provenance={isExtracted('middleName')}
            error={errors.middleName?.message}
            {...registerNormalized('middleName', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-lastName`}
            label="Last Name *"
            required
            maxLength={100}
            provenance={isExtracted('lastName')}
            missingHighlight={isMissing('lastName')}
            error={errors.lastName?.message}
            {...registerNormalized('lastName', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-dateOfBirth`}
            label={
              computedAge !== null
                ? `Date of Birth * · Age: ${computedAge} ${computedAge === 1 ? 'yr' : 'yrs'}`
                : 'Date of Birth *'
            }
            type="date"
            required
            mono
            min="1900-01-01"
            max={new Date().toISOString().slice(0, 10)}
            provenance={isExtracted('dateOfBirth')}
            missingHighlight={isMissing('dateOfBirth')}
            error={errors.dateOfBirth?.message}
            {...register('dateOfBirth')}
          />
          <SelectField
            id={`${idPrefix}-gender`}
            label="Gender *"
            required
            provenance={isExtracted('gender')}
            error={errors.gender?.message}
            {...register('gender')}
          >
            <option value="">Select gender</option>
            {GENDER_OPTIONS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </SelectField>
          <SelectField
            id={`${idPrefix}-bloodGroup`}
            label="Blood Group"
            provenance={isExtracted('bloodGroup')}
            error={errors.bloodGroup?.message}
            {...register('bloodGroup')}
          >
            <option value="">Not specified</option>
            {BLOOD_GROUP_OPTIONS.map((bg) => (
              <option key={bg} value={bg}>
                {bg}
              </option>
            ))}
          </SelectField>
          <SelectField
            id={`${idPrefix}-maritalStatus`}
            label="Marital Status"
            provenance={isExtracted('maritalStatus')}
            error={errors.maritalStatus?.message}
            {...register('maritalStatus')}
          >
            <option value="">Not specified</option>
            {MARITAL_STATUS_OPTIONS.map((ms) => (
              <option key={ms} value={ms}>
                {ms}
              </option>
            ))}
          </SelectField>
          <TextField
            id={`${idPrefix}-preferredLanguage`}
            label="Preferred Language"
            maxLength={64}
            placeholder="e.g. English"
            provenance={isExtracted('preferredLanguage')}
            error={errors.preferredLanguage?.message}
            {...register('preferredLanguage')}
          />
        </div>
      </div>

      <div className="pt-6 border-t border-[var(--rule)]">
        <h3 className="text-sm font-semibold text-[var(--ink)]">Contact Details &amp; Address</h3>
        <div className={`mt-4 grid ${gridCols3} gap-4`}>
          <TextField
            id={`${idPrefix}-phone`}
            label="Primary Phone *"
            type="tel"
            required
            maxLength={32}
            mono
            placeholder="(555) 234-5678"
            provenance={isExtracted('phone')}
            missingHighlight={isMissing('phone')}
            error={errors.phone?.message}
            {...register('phone')}
          />
          <TextField
            id={`${idPrefix}-alternatePhone`}
            label="Alternate Phone"
            type="tel"
            maxLength={32}
            mono
            provenance={isExtracted('alternatePhone')}
            error={errors.alternatePhone?.message}
            {...register('alternatePhone')}
          />
          <TextField
            id={`${idPrefix}-email`}
            label="Email Address"
            type="email"
            maxLength={256}
            placeholder="patient@example.com"
            provenance={isExtracted('email')}
            error={errors.email?.message}
            {...registerNormalized('email', trimLower)}
          />
          <TextField
            id={`${idPrefix}-addressLine1`}
            label="Street Address *"
            required
            maxLength={200}
            className="sm:col-span-2"
            provenance={isExtracted('addressLine1')}
            missingHighlight={isMissing('addressLine1')}
            error={errors.addressLine1?.message}
            {...registerNormalized('addressLine1', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-addressLine2`}
            label="Apartment / Suite"
            maxLength={200}
            provenance={isExtracted('addressLine2')}
            error={errors.addressLine2?.message}
            {...registerNormalized('addressLine2', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-city`}
            label="City *"
            required
            maxLength={100}
            provenance={isExtracted('city')}
            missingHighlight={isMissing('city')}
            error={errors.city?.message}
            {...registerNormalized('city', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-stateProvince`}
            label="State / Province *"
            required
            maxLength={100}
            provenance={isExtracted('stateProvince')}
            missingHighlight={isMissing('stateProvince')}
            error={errors.stateProvince?.message}
            {...registerNormalized('stateProvince', smartTitleCase)}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id={`${idPrefix}-postalCode`}
              label="Postal Code *"
              required
              maxLength={24}
              mono
              provenance={isExtracted('postalCode')}
              missingHighlight={isMissing('postalCode')}
              error={errors.postalCode?.message}
              {...registerNormalized('postalCode', trimUpper)}
            />
            <TextField
              id={`${idPrefix}-country`}
              label="Country"
              maxLength={100}
              provenance={isExtracted('country')}
              error={errors.country?.message}
              {...registerNormalized('country', smartTitleCase)}
            />
          </div>
        </div>
      </div>

      <div className="pt-6 border-t border-[var(--rule)]">
        <h3 className="text-sm font-semibold text-[var(--ink)]">
          Emergency Contact, Allergies &amp; Primary Insurance
        </h3>
        <div className={`mt-4 grid ${gridCols3} gap-4`}>
          <TextField
            id={`${idPrefix}-ecName`}
            label={emergencyNameRequired ? 'Emergency Contact Name *' : 'Emergency Contact Name'}
            required={emergencyNameRequired}
            maxLength={150}
            provenance={isExtracted('emergencyContactName')}
            error={errors.emergencyContactName?.message}
            {...registerNormalized('emergencyContactName', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-ecPhone`}
            label="Emergency Phone"
            type="tel"
            maxLength={32}
            mono
            provenance={isExtracted('emergencyContactPhone')}
            error={errors.emergencyContactPhone?.message}
            {...register('emergencyContactPhone')}
          />
          <TextField
            id={`${idPrefix}-ecRelation`}
            label="Relationship"
            maxLength={64}
            placeholder="e.g. Spouse, Parent"
            provenance={isExtracted('emergencyContactRelation')}
            error={errors.emergencyContactRelation?.message}
            {...registerNormalized('emergencyContactRelation', smartTitleCase)}
          />
          <TextField
            id={`${idPrefix}-insProvider`}
            label={
              insuranceProviderRequired
                ? 'Primary Insurance Provider *'
                : 'Primary Insurance Provider'
            }
            required={insuranceProviderRequired}
            maxLength={150}
            placeholder="e.g. BlueCross BlueShield"
            provenance={isExtracted('primaryInsuranceProvider')}
            error={errors.primaryInsuranceProvider?.message}
            {...register('primaryInsuranceProvider')}
          />
          <TextField
            id={`${idPrefix}-insPolicy`}
            label="Policy / Member Number"
            maxLength={100}
            mono
            provenance={isExtracted('insurancePolicyNumber')}
            error={errors.insurancePolicyNumber?.message}
            {...registerNormalized('insurancePolicyNumber', trimUpper)}
          />
          <TextField
            id={`${idPrefix}-insGroup`}
            label="Group Number"
            maxLength={100}
            mono
            provenance={isExtracted('insuranceGroupNumber')}
            error={errors.insuranceGroupNumber?.message}
            {...registerNormalized('insuranceGroupNumber', trimUpper)}
          />
          <TextField
            id={`${idPrefix}-allergies`}
            label="Known Allergies &amp; Clinical Alerts"
            maxLength={500}
            className={compactGrid ? 'sm:col-span-2' : 'sm:col-span-2 lg:col-span-3'}
            placeholder="e.g. Penicillin, Latex, or NKDA"
            provenance={isExtracted('allergies')}
            error={errors.allergies?.message}
            {...register('allergies')}
          />
        </div>
      </div>
    </div>
  );
}

import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import {
  BLOOD_GROUP_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_STATUS_OPTIONS,
} from '../../shared/types/healthcare';
import { SelectField, TextField } from '../../shared/ui/Primitives';
import type { PatientFormValues } from '../../shared/validation/schemas';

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

  const dateOfBirthValue = values?.dateOfBirth ?? '';
  const computedAge = (() => {
    if (!dateOfBirthValue) return null;
    const dob = new Date(`${dateOfBirthValue}T00:00:00Z`);
    if (Number.isNaN(dob.getTime())) return null;
    const now = new Date();
    let age = now.getUTCFullYear() - dob.getUTCFullYear();
    const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
      age -= 1;
    }
    return age >= 0 ? age : null;
  })();

  return (
    <div className="space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-[var(--ink)]">Identity &amp; Demographics</h3>
        <div className={`mt-4 grid ${gridCols4} gap-4`}>
          <TextField
            id={`${idPrefix}-firstName`}
            label="First Name *"
            provenance={isExtracted('firstName')}
            missingHighlight={isMissing('firstName')}
            error={errors.firstName?.message}
            {...register('firstName')}
          />
          <TextField
            id={`${idPrefix}-middleName`}
            label="Middle Name"
            provenance={isExtracted('middleName')}
            error={errors.middleName?.message}
            {...register('middleName')}
          />
          <TextField
            id={`${idPrefix}-lastName`}
            label="Last Name *"
            provenance={isExtracted('lastName')}
            missingHighlight={isMissing('lastName')}
            error={errors.lastName?.message}
            {...register('lastName')}
          />
          <TextField
            id={`${idPrefix}-dateOfBirth`}
            label={
              computedAge !== null ? `Date of Birth * (Age: ${computedAge})` : 'Date of Birth *'
            }
            type="date"
            mono
            max={new Date().toISOString().slice(0, 10)}
            provenance={isExtracted('dateOfBirth')}
            missingHighlight={isMissing('dateOfBirth')}
            error={errors.dateOfBirth?.message}
            {...register('dateOfBirth')}
          />
          <SelectField
            id={`${idPrefix}-gender`}
            label="Gender *"
            provenance={isExtracted('gender')}
            error={errors.gender?.message}
            {...register('gender')}
          >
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
            mono
            provenance={isExtracted('alternatePhone')}
            error={errors.alternatePhone?.message}
            {...register('alternatePhone')}
          />
          <TextField
            id={`${idPrefix}-email`}
            label="Email Address"
            type="email"
            placeholder="patient@example.com"
            provenance={isExtracted('email')}
            error={errors.email?.message}
            {...register('email')}
          />
          <TextField
            id={`${idPrefix}-addressLine1`}
            label="Street Address *"
            className="sm:col-span-2"
            provenance={isExtracted('addressLine1')}
            missingHighlight={isMissing('addressLine1')}
            error={errors.addressLine1?.message}
            {...register('addressLine1')}
          />
          <TextField
            id={`${idPrefix}-addressLine2`}
            label="Apartment / Suite"
            provenance={isExtracted('addressLine2')}
            error={errors.addressLine2?.message}
            {...register('addressLine2')}
          />
          <TextField
            id={`${idPrefix}-city`}
            label="City *"
            provenance={isExtracted('city')}
            missingHighlight={isMissing('city')}
            error={errors.city?.message}
            {...register('city')}
          />
          <TextField
            id={`${idPrefix}-stateProvince`}
            label="State / Province *"
            provenance={isExtracted('stateProvince')}
            missingHighlight={isMissing('stateProvince')}
            error={errors.stateProvince?.message}
            {...register('stateProvince')}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id={`${idPrefix}-postalCode`}
              label="Postal Code *"
              mono
              provenance={isExtracted('postalCode')}
              missingHighlight={isMissing('postalCode')}
              error={errors.postalCode?.message}
              {...register('postalCode')}
            />
            <TextField
              id={`${idPrefix}-country`}
              label="Country"
              provenance={isExtracted('country')}
              error={errors.country?.message}
              {...register('country')}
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
            label="Emergency Contact Name"
            provenance={isExtracted('emergencyContactName')}
            error={errors.emergencyContactName?.message}
            {...register('emergencyContactName')}
          />
          <TextField
            id={`${idPrefix}-ecPhone`}
            label="Emergency Phone"
            type="tel"
            mono
            provenance={isExtracted('emergencyContactPhone')}
            error={errors.emergencyContactPhone?.message}
            {...register('emergencyContactPhone')}
          />
          <TextField
            id={`${idPrefix}-ecRelation`}
            label="Relationship"
            placeholder="e.g. Spouse, Parent"
            provenance={isExtracted('emergencyContactRelation')}
            error={errors.emergencyContactRelation?.message}
            {...register('emergencyContactRelation')}
          />
          <TextField
            id={`${idPrefix}-insProvider`}
            label="Primary Insurance Provider"
            placeholder="e.g. BlueCross BlueShield"
            provenance={isExtracted('primaryInsuranceProvider')}
            error={errors.primaryInsuranceProvider?.message}
            {...register('primaryInsuranceProvider')}
          />
          <TextField
            id={`${idPrefix}-insPolicy`}
            label="Policy / Member Number"
            mono
            provenance={isExtracted('insurancePolicyNumber')}
            error={errors.insurancePolicyNumber?.message}
            {...register('insurancePolicyNumber')}
          />
          <TextField
            id={`${idPrefix}-insGroup`}
            label="Group Number"
            mono
            provenance={isExtracted('insuranceGroupNumber')}
            error={errors.insuranceGroupNumber?.message}
            {...register('insuranceGroupNumber')}
          />
          <TextField
            id={`${idPrefix}-allergies`}
            label="Known Allergies &amp; Clinical Alerts"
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

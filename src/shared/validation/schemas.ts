import * as yup from 'yup';
import {
  BLOOD_GROUP_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PREAUTH_STATUS_OPTIONS,
  URGENCY_OPTIONS,
  type PatientGender,
  type PreAuthStatus,
  type RegistrationSource,
  type UrgencyLevel,
  type UserRole,
} from '../types/healthcare';

const USER_ROLES: UserRole[] = ['FrontDesk', 'Doctor', 'Admin', 'Patient'];
const REGISTRATION_SOURCES: RegistrationSource[] = ['Manual', 'AI'];
const MIN_DOB_ISO = '1900-01-01';
const MAX_ESTIMATED_COST = 10_000_000;
const PHONE_ALLOWED_REGEX = /^[0-9+\-().\s]+$/;
const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

function isRealIsoDate(value?: string): boolean {
  if (!value) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isValidDateOfBirth(value?: string): boolean {
  if (!isRealIsoDate(value)) return false;
  const today = new Date().toISOString().slice(0, 10);
  return value! >= MIN_DOB_ISO && value! <= today;
}

function isValidPhone(value?: string): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!PHONE_ALLOWED_REGEX.test(trimmed)) return false;
  const digitCount = trimmed.replace(/\D/g, '').length;
  return digitCount >= 7;
}

export const loginSchema = yup.object({
  email: yup
    .string()
    .trim()
    .required('Email address is required.')
    .email('Enter a valid email address.')
    .max(256, 'Email must be 256 characters or fewer.'),
  password: yup
    .string()
    .required('Password is required.')
    .max(128, 'Password must be 128 characters or fewer.'),
});

export type LoginFormValues = yup.InferType<typeof loginSchema>;

export const registerUserSchema = yup.object({
  fullName: yup
    .string()
    .trim()
    .required('Full name is required.')
    .min(2, 'Full name must be at least 2 characters.')
    .max(150, 'Full name must be 150 characters or fewer.'),
  email: yup
    .string()
    .trim()
    .required('Email address is required.')
    .email('Enter a valid email address.')
    .max(256, 'Email must be 256 characters or fewer.'),
  password: yup
    .string()
    .required('Password is required.')
    .test(
      'not-whitespace-only',
      'Password cannot be whitespace only.',
      (val) => Boolean(val && val.trim().length > 0)
    )
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be 128 characters or fewer.')
    .matches(
      PASSWORD_COMPLEXITY_REGEX,
      'Password must include an uppercase letter, a lowercase letter, and a number.'
    ),
  role: yup
    .mixed<UserRole>()
    .oneOf(USER_ROLES, 'Select a valid role.')
    .required('Role is required.'),
  department: yup.string().trim().max(100, 'Department must be 100 characters or fewer.').default(''),
});

export type RegisterUserFormValues = yup.InferType<typeof registerUserSchema>;

export const patientDemographicsSchema = yup.object({
  firstName: yup
    .string()
    .trim()
    .required('First name is required.')
    .max(100, 'First name must be 100 characters or fewer.'),
  middleName: yup.string().trim().max(100, 'Middle name must be 100 characters or fewer.').default(''),
  lastName: yup
    .string()
    .trim()
    .required('Last name is required.')
    .max(100, 'Last name must be 100 characters or fewer.'),
  dateOfBirth: yup
    .string()
    .required('Date of birth is required.')
    .test(
      'valid-dob',
      'Enter a valid date of birth between 1900-01-01 and today.',
      isValidDateOfBirth
    ),
  gender: yup
    .mixed<PatientGender>()
    .oneOf(GENDER_OPTIONS, 'Select a valid gender.')
    .required('Gender is required.'),
  maritalStatus: yup
    .string()
    .trim()
    .max(32)
    .test(
      'valid-marital-status',
      'Select a valid marital status.',
      (val) => !val || MARITAL_STATUS_OPTIONS.includes(val)
    )
    .default(''),
  preferredLanguage: yup.string().trim().max(64).default(''),
  bloodGroup: yup
    .string()
    .trim()
    .max(10)
    .test(
      'valid-blood-group',
      'Select a valid blood group.',
      (val) => !val || BLOOD_GROUP_OPTIONS.includes(val)
    )
    .default(''),
  phone: yup
    .string()
    .trim()
    .required('Primary phone is required.')
    .max(32, 'Phone must be 32 characters or fewer.')
    .test(
      'valid-phone',
      'Enter a valid phone number with at least 7 digits.',
      isValidPhone
    ),
  alternatePhone: yup
    .string()
    .trim()
    .max(32, 'Alternate phone must be 32 characters or fewer.')
    .test(
      'optional-phone',
      'Enter a valid phone number with at least 7 digits.',
      (val) => !val || isValidPhone(val)
    )
    .default(''),
  email: yup
    .string()
    .trim()
    .test('optional-email', 'Enter a valid email address.', (val) => !val || yup.string().email().isValidSync(val))
    .max(256, 'Email must be 256 characters or fewer.')
    .default(''),
  addressLine1: yup
    .string()
    .trim()
    .required('Street address is required.')
    .max(200, 'Address must be 200 characters or fewer.'),
  addressLine2: yup.string().trim().max(200, 'Apartment / suite must be 200 characters or fewer.').default(''),
  city: yup
    .string()
    .trim()
    .required('City is required.')
    .max(100, 'City must be 100 characters or fewer.'),
  stateProvince: yup
    .string()
    .trim()
    .required('State or province is required.')
    .max(100, 'State or province must be 100 characters or fewer.'),
  postalCode: yup
    .string()
    .trim()
    .required('Postal code is required.')
    .min(3, 'Enter a valid postal code.')
    .max(24, 'Postal code must be 24 characters or fewer.'),
  country: yup.string().trim().max(100, 'Country must be 100 characters or fewer.').default('United States'),
  emergencyContactName: yup
    .string()
    .trim()
    .max(150, 'Emergency contact name must be 150 characters or fewer.')
    .test(
      'ec-name-required-when-phone',
      'Emergency contact name is required when a phone number is provided.',
      function (val) {
        const ecPhone = String(this.parent?.emergencyContactPhone ?? '').trim();
        return !ecPhone || Boolean(val && val.trim().length > 0);
      }
    )
    .default(''),
  emergencyContactPhone: yup
    .string()
    .trim()
    .max(32, 'Emergency phone must be 32 characters or fewer.')
    .test(
      'optional-ec-phone',
      'Enter a valid phone number with at least 7 digits.',
      (val) => !val || isValidPhone(val)
    )
    .default(''),
  emergencyContactRelation: yup
    .string()
    .trim()
    .max(64, 'Relationship must be 64 characters or fewer.')
    .default(''),
  allergies: yup.string().trim().max(500, 'Allergies must be 500 characters or fewer.').default(''),
  primaryInsuranceProvider: yup
    .string()
    .trim()
    .max(150, 'Insurance provider must be 150 characters or fewer.')
    .test(
      'provider-required-when-policy',
      'Primary insurance provider is required when a policy number is provided.',
      function (val) {
        const policy = String(this.parent?.insurancePolicyNumber ?? '').trim();
        return !policy || Boolean(val && val.trim().length > 0);
      }
    )
    .default(''),
  insurancePolicyNumber: yup
    .string()
    .trim()
    .max(100, 'Policy number must be 100 characters or fewer.')
    .default(''),
  insuranceGroupNumber: yup
    .string()
    .trim()
    .max(100, 'Group number must be 100 characters or fewer.')
    .default(''),
  registrationSource: yup
    .mixed<RegistrationSource>()
    .oneOf(REGISTRATION_SOURCES)
    .default('Manual'),
});

export type PatientFormValues = yup.InferType<typeof patientDemographicsSchema>;

export const createPreAuthSchema = yup.object({
  patientId: yup.string().trim().required('Select an active patient.'),
  insuranceProvider: yup
    .string()
    .trim()
    .required('Insurance provider is required.')
    .max(150, 'Insurance provider must be 150 characters or fewer.'),
  policyNumber: yup
    .string()
    .trim()
    .required('Policy number is required.')
    .max(100, 'Policy number must be 100 characters or fewer.'),
  groupNumber: yup.string().trim().max(100, 'Group number must be 100 characters or fewer.').default(''),
  requestingPhysician: yup
    .string()
    .trim()
    .required('Requesting physician is required.')
    .max(150, 'Physician name must be 150 characters or fewer.'),
  facilityName: yup
    .string()
    .trim()
    .required('Service facility is required.')
    .max(150, 'Facility name must be 150 characters or fewer.'),
  diagnosisCode: yup
    .string()
    .trim()
    .required('ICD-10 diagnosis code is required.')
    .matches(/^[A-Za-z0-9.-]{3,32}$/, 'Enter a valid ICD-10 code (e.g. M54.5).'),
  diagnosisDescription: yup
    .string()
    .trim()
    .required('Diagnosis description is required.')
    .max(300, 'Description must be 300 characters or fewer.'),
  procedureCode: yup
    .string()
    .trim()
    .required('CPT/HCPCS procedure code is required.')
    .matches(/^[A-Za-z0-9-]{4,32}$/, 'Enter a valid CPT/HCPCS code (e.g. 72148).'),
  procedureDescription: yup
    .string()
    .trim()
    .required('Procedure description is required.')
    .max(300, 'Description must be 300 characters or fewer.'),
  requestedServiceDate: yup
    .string()
    .required('Requested service date is required.')
    .test('valid-service-date', 'Select a valid calendar service date.', isRealIsoDate),
  urgencyLevel: yup
    .mixed<UrgencyLevel>()
    .oneOf(URGENCY_OPTIONS, 'Select a valid urgency level.')
    .required('Clinical urgency is required.'),
  estimatedCostText: yup
    .string()
    .trim()
    .test(
      'valid-cost',
      'Estimated cost must be a valid number between 0 and 10,000,000.',
      (val) => {
        if (!val) return true;
        const num = Number(val);
        return Number.isFinite(num) && num >= 0 && num <= MAX_ESTIMATED_COST;
      }
    )
    .default(''),
  clinicalJustification: yup
    .string()
    .trim()
    .required('Clinical justification is required.')
    .min(10, 'Provide at least 10 characters of clinical justification.')
    .max(4000, 'Clinical justification must be 4000 characters or fewer.'),
});

export type CreatePreAuthFormValues = yup.InferType<typeof createPreAuthSchema>;

export const updatePreAuthStatusSchema = yup.object({
  status: yup
    .mixed<PreAuthStatus>()
    .oneOf(PREAUTH_STATUS_OPTIONS, 'Select a valid determination status.')
    .required('Authorization status is required.'),
  payerAuthorizationCode: yup
    .string()
    .trim()
    .max(100, 'Authorization code must be 100 characters or fewer.')
    .test(
      'code-required-when-approved',
      'Payer authorization code is required when approving a request.',
      function (val) {
        return this.parent?.status !== 'Approved' || Boolean(val && val.trim().length > 0);
      }
    )
    .default(''),
  reviewerNotes: yup
    .string()
    .trim()
    .max(1000, 'Reviewer notes must be 1000 characters or fewer.')
    .test(
      'notes-required-for-status',
      'Reviewer notes are required when status is Denied or More Info Required.',
      function (val) {
        const status = this.parent?.status;
        if (status === 'Denied' || status === 'More Info Required') {
          return Boolean(val && val.trim().length > 0);
        }
        return true;
      }
    )
    .default(''),
});

export type UpdatePreAuthStatusFormValues = yup.InferType<typeof updatePreAuthStatusSchema>;

import {
  GENDER_OPTIONS,
  type AiExtractedPatient,
  type PatientGender,
  type PatientRecord,
  type RegistrationSource,
} from '../../shared/types/healthcare';
import type { PatientFormValues } from '../../shared/validation/schemas';

export function createEmptyPatientForm(
  source: RegistrationSource = 'Manual'
): PatientFormValues {
  return {
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    gender: '' as PatientGender,
    maritalStatus: '',
    preferredLanguage: 'English',
    bloodGroup: '',
    phone: '',
    alternatePhone: '',
    email: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    stateProvince: '',
    postalCode: '',
    country: 'United States',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelation: '',
    allergies: '',
    primaryInsuranceProvider: '',
    insurancePolicyNumber: '',
    insuranceGroupNumber: '',
    registrationSource: source,
  };
}

export function patientRecordToUpsert(patient: PatientRecord): PatientFormValues {
  return {
    firstName: patient.firstName,
    middleName: patient.middleName ?? '',
    lastName: patient.lastName,
    dateOfBirth: patient.dateOfBirth,
    gender: patient.gender,
    maritalStatus: patient.maritalStatus ?? '',
    preferredLanguage: patient.preferredLanguage ?? '',
    bloodGroup: patient.bloodGroup ?? '',
    phone: patient.phone,
    alternatePhone: patient.alternatePhone ?? '',
    email: patient.email ?? '',
    addressLine1: patient.addressLine1,
    addressLine2: patient.addressLine2 ?? '',
    city: patient.city,
    stateProvince: patient.stateProvince,
    postalCode: patient.postalCode,
    country: patient.country,
    emergencyContactName: patient.emergencyContactName ?? '',
    emergencyContactPhone: patient.emergencyContactPhone ?? '',
    emergencyContactRelation: patient.emergencyContactRelation ?? '',
    allergies: patient.allergies ?? '',
    primaryInsuranceProvider: patient.primaryInsuranceProvider ?? '',
    insurancePolicyNumber: patient.insurancePolicyNumber ?? '',
    insuranceGroupNumber: patient.insuranceGroupNumber ?? '',
    registrationSource: patient.registrationSource,
  };
}

function normalizeGender(raw: string | null): PatientGender | null {
  if (!raw) return null;
  const match = GENDER_OPTIONS.find((g) => g.toLowerCase() === raw.trim().toLowerCase());
  return match ?? 'Other';
}

export const REQUIRED_FIELD_TARGETS: Record<string, { field: keyof PatientFormValues; domId: string }> = {
  'first name': { field: 'firstName', domId: 'reg-firstName' },
  'last name': { field: 'lastName', domId: 'reg-lastName' },
  'date of birth': { field: 'dateOfBirth', domId: 'reg-dateOfBirth' },
  gender: { field: 'gender', domId: 'reg-gender' },
  phone: { field: 'phone', domId: 'reg-phone' },
  'address line 1': { field: 'addressLine1', domId: 'reg-addressLine1' },
  city: { field: 'city', domId: 'reg-city' },
  'state/province': { field: 'stateProvince', domId: 'reg-stateProvince' },
  'postal code': { field: 'postalCode', domId: 'reg-postalCode' },
};

export function mergeAiExtraction(
  current: PatientFormValues,
  extracted: AiExtractedPatient
): {
  nextForm: PatientFormValues;
  extractedKeys: Set<keyof PatientFormValues>;
} {
  const nextForm: PatientFormValues = { ...current, registrationSource: 'AI' };
  const extractedKeys = new Set<keyof PatientFormValues>();

  const stringFields: Array<keyof Omit<PatientFormValues, 'gender' | 'registrationSource'>> = [
    'firstName',
    'middleName',
    'lastName',
    'dateOfBirth',
    'maritalStatus',
    'preferredLanguage',
    'bloodGroup',
    'phone',
    'alternatePhone',
    'email',
    'addressLine1',
    'addressLine2',
    'city',
    'stateProvince',
    'postalCode',
    'country',
    'emergencyContactName',
    'emergencyContactPhone',
    'emergencyContactRelation',
    'allergies',
    'primaryInsuranceProvider',
    'insurancePolicyNumber',
    'insuranceGroupNumber',
  ];

  for (const key of stringFields) {
    const val = extracted[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      nextForm[key] = val.trim();
      extractedKeys.add(key);
    }
  }

  const parsedGender = normalizeGender(extracted.gender);
  if (parsedGender) {
    nextForm.gender = parsedGender;
    extractedKeys.add('gender');
  }

  return { nextForm, extractedKeys };
}

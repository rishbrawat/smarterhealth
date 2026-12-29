export type UserRole = 'FrontDesk' | 'Doctor' | 'Patient' | 'Admin';
export type RegistrationSource = 'Manual' | 'AI';
export type PatientGender = 'Female' | 'Male' | 'Non-Binary' | 'Other' | 'Prefer Not to Say';
export type PreAuthStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Approved'
  | 'Denied'
  | 'More Info Required';
export type UrgencyLevel = 'Routine' | 'Urgent' | 'Emergent';
export type SortDirection = 'asc' | 'desc';
export type PatientSortField = 'mrn' | 'lastName' | 'dateOfBirth' | 'createdAt';
export type PreAuthSortField =
  | 'referenceNumber'
  | 'requestedServiceDate'
  | 'urgencyLevel'
  | 'status'
  | 'createdAt';

export interface PagedResult<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AuthUser {
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  department: string | null;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  accessTokenExpiresAtUtc?: string;
  user: AuthUser;
}

export interface PatientRecord {
  patientId: string;
  mrn: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string;
  age: number;
  gender: PatientGender;
  maritalStatus: string | null;
  preferredLanguage: string | null;
  bloodGroup: string | null;
  phone: string;
  alternatePhone: string | null;
  email: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  stateProvince: string;
  postalCode: string;
  country: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  allergies: string | null;
  primaryInsuranceProvider: string | null;
  insurancePolicyNumber: string | null;
  insuranceGroupNumber: string | null;
  registrationSource: RegistrationSource;
  createdAt: string;
  updatedAt: string;
}

export interface PatientUpsertPayload {
  firstName: string;
  middleName?: string;
  lastName: string;
  dateOfBirth: string;
  gender: PatientGender;
  maritalStatus?: string;
  preferredLanguage?: string;
  bloodGroup?: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  country: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  allergies?: string;
  primaryInsuranceProvider?: string;
  insurancePolicyNumber?: string;
  insuranceGroupNumber?: string;
  registrationSource: RegistrationSource;
}

export interface AiExtractedPatient {
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  maritalStatus: string | null;
  preferredLanguage: string | null;
  bloodGroup: string | null;
  phone: string | null;
  alternatePhone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateProvince: string | null;
  postalCode: string | null;
  country: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  allergies: string | null;
  primaryInsuranceProvider: string | null;
  insurancePolicyNumber: string | null;
  insuranceGroupNumber: string | null;
  missingFields: string[];
  extractionNotes: string;
}

export interface PreAuthorizationRecord {
  preAuthId: string;
  referenceNumber: string;
  patientId: string;
  patientMRN: string;
  patientName: string;
  insuranceProvider: string;
  policyNumber: string;
  groupNumber: string | null;
  requestingPhysician: string;
  facilityName: string;
  diagnosisCode: string;
  diagnosisDescription: string;
  procedureCode: string;
  procedureDescription: string;
  requestedServiceDate: string;
  urgencyLevel: UrgencyLevel;
  estimatedCost: number | null;
  clinicalJustification: string;
  status: PreAuthStatus;
  payerAuthorizationCode: string | null;
  reviewerNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePreAuthPayload {
  patientId: string;
  insuranceProvider: string;
  policyNumber: string;
  groupNumber?: string;
  requestingPhysician: string;
  facilityName: string;
  diagnosisCode: string;
  diagnosisDescription: string;
  procedureCode: string;
  procedureDescription: string;
  requestedServiceDate: string;
  urgencyLevel: UrgencyLevel;
  estimatedCost?: number | null;
  clinicalJustification: string;
}

export interface DashboardSummary {
  totalPatients: number;
  registeredToday: number;
  registeredThisMonth: number;
  aiRegistrations: number;
  manualRegistrations: number;
  totalPreAuthorizations: number;
  pendingPreAuthorizations: number;
  approvedPreAuthorizations: number;
  deniedPreAuthorizations: number;
}

export interface DailyTrendPoint {
  date: string;
  totalCount: number;
  aiCount: number;
  manualCount: number;
}

export interface FrontDeskDashboardData {
  summary: DashboardSummary;
  sevenDayTrend: DailyTrendPoint[];
  recentPatients: PatientRecord[];
  recentPreAuthorizations: PreAuthorizationRecord[];
}

export interface DoctorDashboardData {
  totalPatients: number;
  totalPreAuths: number;
  pendingPreAuths: number;
  approvedPreAuths: number;
  deniedPreAuths: number;
  recentPendingPreAuthorizations: PreAuthorizationRecord[];
}

export interface HrmsEmployeeApiRecord {
  employeeId: number;
  employeeCode: string;
  name: string;
  dept: string;
  role: string;
  shift: 'Day' | 'Night';
  gross: number;
  userId: string | null;
}

export interface HrmsEmployeePayload {
  name: string;
  dept: string;
  role: string;
  shift: 'Day' | 'Night';
  gross: number;
}

export interface HrmsAttendanceApiRecord {
  employeeCode: string;
  date: string;
  st: 'P' | 'A' | 'H' | 'L' | 'WO' | 'HO';
  inT: number | null;
  out: number | null;
  hrs: number;
  late: boolean;
  manual: boolean;
}

export interface HrmsAttendanceUpsertPayload {
  employeeCode: string;
  date: string;
  st: 'P' | 'A' | 'H' | 'L' | 'WO' | 'HO';
  inT?: number | null;
  out?: number | null;
  hrs?: number;
  late?: boolean;
}

export interface HrmsLeaveApiRecord {
  id: number;
  empId: string;
  type: 'Sick' | 'Casual' | 'Earned' | 'Unpaid';
  from: string;
  to: string;
  reason: string;
  st: 'Pending' | 'Approved' | 'Rejected';
}

export interface HrmsLeaveCreatePayload {
  empId: string;
  type: 'Sick' | 'Casual' | 'Earned' | 'Unpaid';
  from: string;
  to: string;
  reason: string;
}

export type HrmsPayrollStatusValue = 'draft' | 'locked' | 'approved' | 'paid';

export type AppSection =
  | 'dashboard'
  | 'registration'
  | 'demographics'
  | 'pre-authorization'
  | 'admin-users'
  | 'hrms'
  | 'doctor-panel'
  | 'patient-portal'
  | 'scopilot';

export const GENDER_OPTIONS: PatientGender[] = [
  'Female',
  'Male',
  'Non-Binary',
  'Other',
  'Prefer Not to Say',
];

export const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const MARITAL_STATUS_OPTIONS = [
  'Single',
  'Married',
  'Domestic Partner',
  'Divorced',
  'Widowed',
];

export const PREAUTH_STATUS_OPTIONS: PreAuthStatus[] = [
  'Submitted',
  'Under Review',
  'Approved',
  'Denied',
  'More Info Required',
];

export const URGENCY_OPTIONS: UrgencyLevel[] = ['Routine', 'Urgent', 'Emergent'];

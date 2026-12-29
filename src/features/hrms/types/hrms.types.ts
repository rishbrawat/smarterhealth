export type ShiftType = 'Day' | 'Night';

export type AttendanceStatus = 'P' | 'A' | 'H' | 'L' | 'WO' | 'HO' | 'F';

export type LeaveType = 'Sick' | 'Casual' | 'Earned' | 'Unpaid';

export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected';

export type PayrollStatus = 'draft' | 'locked' | 'approved' | 'paid';

export type HrmsTab = 'dashboard' | 'attendance' | 'leave' | 'payroll' | 'setup' | 'employees';

export interface HrmsEmployee {
  id: string;
  employeeId?: number;
  userId?: string | null;
  name: string;
  dept: string;
  role: string;
  gross: number;
  shift: ShiftType;
}

export interface AttendanceEntry {
  st: AttendanceStatus;
  inT?: number | null;
  out?: number | null;
  hrs?: number;
  late?: boolean;
  manual?: boolean;
}

export interface HrmsLeaveRequest {
  id: number;
  empId: string;
  type: LeaveType;
  from: string;
  to: string;
  reason: string;
  st: LeaveStatus;
}

// Legacy internal property keys (basic, hra, pf*, esi*, pt*, tdsOn, cess) are preserved for
// localStorage compatibility and map to US payroll items: Base Pay, Housing / Benefits,
// Social Security, Medicare, State / Benefits, Federal Tax, and Local Surcharge.
export interface SalaryConfig {
  basic: number;
  hra: number;
  otAfter: number;
  otMult: number;
  night: number;
  pfOn: boolean;
  pf: number;
  pfCap: number;
  esiOn: boolean;
  esi: number;
  esiLimit: number;
  ptOn: boolean;
  pt: number;
  ptMin: number;
  tdsOn: boolean;
  std: number;
  cess: number;
}

export interface CustomSalaryComponent {
  name: string;
  type: 'E' | 'D';
  mode: 'fix' | 'pct';
  val: number;
}

export interface PunchState {
  inTime: string;
  outTime?: string;
}

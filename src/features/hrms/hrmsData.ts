import type {
  HrmsEmployee,
  HrmsLeaveRequest,
  PayrollStatus,
  SalaryConfig,
} from './hrmsTypes';

export const HRMS_TODAY = '2026-12-08';

export const HRMS_MONTHS = ['2026-10', '2026-11', '2026-12'];

export const HRMS_HOLIDAYS: Record<string, string> = {
  '2026-10-02': 'Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-08': 'Diwali',
  '2026-12-25': 'Christmas',
};

export const INITIAL_HRMS_EMPLOYEES: HrmsEmployee[] = [
  { id: 'E101', name: 'Dr. Anita Sharma', dept: 'Medical', role: 'Consultant', gross: 185000, shift: 'Day' },
  { id: 'E102', name: 'Dr. Vikram Rao', dept: 'Medical', role: 'Resident', gross: 95000, shift: 'Night' },
  { id: 'E103', name: 'Priya Nair', dept: 'Nursing', role: 'Head Nurse', gross: 52000, shift: 'Day' },
  { id: 'E104', name: 'Rahul Verma', dept: 'Nursing', role: 'Staff Nurse', gross: 38000, shift: 'Night' },
  { id: 'E105', name: 'Sunita Devi', dept: 'Nursing', role: 'Staff Nurse', gross: 36000, shift: 'Day' },
  { id: 'E106', name: 'Mohit Jain', dept: 'Pharmacy', role: 'Pharmacist', gross: 42000, shift: 'Day' },
  { id: 'E107', name: 'Neha Kapoor', dept: 'Laboratory', role: 'Lab Technician', gross: 34000, shift: 'Day' },
  { id: 'E108', name: 'Arjun Mehta', dept: 'Radiology', role: 'Radiographer', gross: 46000, shift: 'Night' },
  { id: 'E109', name: 'Kavita Singh', dept: 'Admin', role: 'HR Executive', gross: 45000, shift: 'Day' },
  { id: 'E110', name: 'Suresh Yadav', dept: 'Admin', role: 'Accountant', gross: 48000, shift: 'Day' },
  { id: 'E111', name: 'Ramesh Kumar', dept: 'Support', role: 'Ward Attendant', gross: 19500, shift: 'Night' },
  { id: 'E112', name: 'Geeta Pandey', dept: 'Support', role: 'Housekeeping', gross: 16500, shift: 'Day' },
];

export const INITIAL_HRMS_LEAVES: HrmsLeaveRequest[] = [
  { id: 1, empId: 'E104', type: 'Sick', from: '2026-12-10', to: '2026-12-11', reason: 'Fever', st: 'Pending' },
  { id: 2, empId: 'E106', type: 'Casual', from: '2026-12-14', to: '2026-12-14', reason: 'Family function', st: 'Pending' },
  { id: 3, empId: 'E112', type: 'Unpaid', from: '2026-12-16', to: '2026-12-18', reason: 'Village visit', st: 'Pending' },
  { id: 4, empId: 'E107', type: 'Earned', from: '2026-12-22', to: '2026-12-24', reason: 'Vacation', st: 'Pending' },
  { id: 5, empId: 'E109', type: 'Casual', from: '2026-12-03', to: '2026-12-03', reason: 'Personal', st: 'Approved' },
];

export const DEFAULT_SALARY_CONFIG: SalaryConfig = {
  basic: 50,
  hra: 20,
  otAfter: 9,
  otMult: 2,
  night: 300,
  pfOn: true,
  pf: 12,
  pfCap: 1800,
  esiOn: true,
  esi: 0.75,
  esiLimit: 21000,
  ptOn: true,
  pt: 200,
  ptMin: 15000,
  tdsOn: true,
  std: 75000,
  cess: 4,
};

export const INITIAL_PAYROLL_STATUS: Record<string, PayrollStatus> = {
  '2026-10': 'paid',
  '2026-11': 'draft',
  '2026-12': 'draft',
};

export function formatInr(amount: number): string {
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function daysInMonth(month: string): number {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m, 0).getDate();
}

export function dateKey(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, '0')}`;
}

export function dayOfWeek(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00`).getDay();
}

export function formatMonthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00`).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

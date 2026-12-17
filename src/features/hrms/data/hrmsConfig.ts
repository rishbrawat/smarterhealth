import type { PayrollStatus, SalaryConfig } from '../types/hrms.types';

export const HRMS_DEPARTMENTS = [
  'Medical',
  'Nursing',
  'Pharmacy',
  'Laboratory',
  'Radiology',
  'Admin',
  'Support',
];

export const PAYROLL_STATUS_LABELS: Record<PayrollStatus, string> = {
  draft: 'Draft',
  locked: 'Attendance locked',
  approved: 'Approved',
  paid: 'Disbursed',
};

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

export function getTodayDateKey(): string {
  return new Date().toLocaleDateString('sv');
}

export function getRecentMonths(count = 3): string[] {
  const now = new Date();
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    months.push(`${y}-${m}`);
  }
  return months;
}

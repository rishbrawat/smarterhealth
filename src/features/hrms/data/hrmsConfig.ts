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

export const PAYROLL_COMPONENT_LABELS = {
  basic: 'Base Pay',
  hra: 'Housing / Benefits Allowance',
  special: 'Differential / Stipend',
} as const;

export const DEFAULT_SALARY_CONFIG: SalaryConfig = {
  basic: 60,
  hra: 25,
  otAfter: 8,
  otMult: 1.5,
  night: 40,
  pfOn: true,
  pf: 6.2,
  pfCap: 885,
  esiOn: true,
  esi: 1.45,
  esiLimit: 999999,
  ptOn: true,
  pt: 150,
  ptMin: 2000,
  tdsOn: true,
  std: 15000,
  cess: 0,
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

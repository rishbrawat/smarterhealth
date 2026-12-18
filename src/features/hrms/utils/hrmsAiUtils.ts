import type {
  AttendanceStatus,
  CustomPayComponent,
  HrmsEmployee,
  HrmsLeaveRequest,
  SalaryConfig,
} from '../types/hrms.types';
import {
  computeAttendanceSummary,
  computePayroll,
  type AttendanceOverrides,
} from './hrmsEngine';
import { formatInr, formatMonthName } from './hrmsFormatters';

export interface HrmsAnomaly {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'LOP' | 'Punctuality' | 'Overtime' | 'Staffing';
  employeeId?: string;
  employeeName?: string;
  title: string;
  detail: string;
  suggestedAction: string;
}

export interface DeptBurnRow {
  dept: string;
  headcount: number;
  totalGross: number;
  totalNet: number;
  totalOtHours: number;
  totalLopDays: number;
}

export interface WhatIfSimulationResult {
  label: string;
  currentTotalNet: number;
  projectedTotalNet: number;
  netDelta: number;
  currentTotalPf: number;
  projectedTotalPf: number;
  pfDelta: number;
}

export interface LeaveImpactReport {
  leaveId: number;
  employeeName: string;
  dept: string;
  type: string;
  daysCount: number;
  deptHeadcount: number;
  recommendation: 'Safe to Approve' | 'Review Coverage';
  reason: string;
}

export type LocalAiAction =
  | { type: 'APPROVE_LEAVES'; filterType?: string }
  | { type: 'MARK_ATTENDANCE'; employeeId: string; status: AttendanceStatus }
  | { type: 'UPDATE_CONFIG'; patch: Partial<SalaryConfig>; summary: string }
  | { type: 'ADD_COMPONENT'; component: CustomPayComponent }
  | { type: 'NAVIGATE'; tab: 'dashboard' | 'attendance' | 'leave' | 'payroll' | 'setup' | 'employees' };

export function detectHrmsAnomalies(
  employees: HrmsEmployee[],
  month: string,
  todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig,
  customComponents: CustomPayComponent[]
): HrmsAnomaly[] {
  const anomalies: HrmsAnomaly[] = [];

  for (const emp of employees) {
    const p = computePayroll(emp, month, todayKey, overrides, salaryConfig, customComponents);
    if (p.summary.lop >= 3) {
      anomalies.push({
        id: `lop-${emp.id}`,
        severity: 'high',
        category: 'LOP',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `High Loss of Pay (${p.summary.lop} days)`,
        detail: `${emp.name} (${emp.dept}) has ${p.summary.lop} LOP days, reducing net pay by ${formatInr(p.lopAmt)}.`,
        suggestedAction: 'Review attendance regularization or convert eligible days to Paid Leave.',
      });
    }
    if (p.summary.late >= 4) {
      anomalies.push({
        id: `late-${emp.id}`,
        severity: 'medium',
        category: 'Punctuality',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `Frequent Late Arrivals (${p.summary.late}x)`,
        detail: `${emp.name} (${emp.shift} shift) arrived late ${p.summary.late} times in ${formatMonthName(month)}.`,
        suggestedAction: 'Draft punctuality check-in memo or review shift timing.',
      });
    }
    if (p.summary.ot >= 15) {
      anomalies.push({
        id: `ot-${emp.id}`,
        severity: 'medium',
        category: 'Overtime',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `Overtime Spike (${p.summary.ot} hrs)`,
        detail: `${emp.name} logged ${p.summary.ot} OT hours (${formatInr(p.ot)} extra payout).`,
        suggestedAction: 'Check if department shift roster needs rebalancing.',
      });
    }
  }

  // Department night-shift coverage check
  const depts = [...new Set(employees.map((e) => e.dept))];
  for (const dept of depts) {
    const deptEmps = employees.filter((e) => e.dept === dept);
    const nightCount = deptEmps.filter((e) => e.shift === 'Night').length;
    if (deptEmps.length >= 2 && nightCount === 0 && (dept === 'Medical' || dept === 'Nursing')) {
      anomalies.push({
        id: `staff-${dept}`,
        severity: 'high',
        category: 'Staffing',
        title: `Zero Night-Shift Coverage in ${dept}`,
        detail: `${dept} has ${deptEmps.length} staff but 0 assigned to Night shift.`,
        suggestedAction: 'Assign at least 1 staff member to Night shift rotation.',
      });
    }
  }

  return anomalies.sort((a, b) => {
    const rank = { high: 0, medium: 1, low: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

export function computeDepartmentBurn(
  employees: HrmsEmployee[],
  month: string,
  todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig,
  customComponents: CustomPayComponent[]
): DeptBurnRow[] {
  const map = new Map<string, DeptBurnRow>();
  for (const emp of employees) {
    const p = computePayroll(emp, month, todayKey, overrides, salaryConfig, customComponents);
    const cur = map.get(emp.dept) ?? {
      dept: emp.dept,
      headcount: 0,
      totalGross: 0,
      totalNet: 0,
      totalOtHours: 0,
      totalLopDays: 0,
    };
    cur.headcount += 1;
    cur.totalGross += p.earn;
    cur.totalNet += p.net;
    cur.totalOtHours += p.summary.ot;
    cur.totalLopDays += p.summary.lop;
    map.set(emp.dept, cur);
  }
  return [...map.values()].sort((a, b) => b.totalNet - a.totalNet);
}

export function simulateSalaryWhatIf(
  label: string,
  employees: HrmsEmployee[],
  month: string,
  todayKey: string,
  overrides: AttendanceOverrides,
  currentConfig: SalaryConfig,
  patch: Partial<SalaryConfig>,
  customComponents: CustomPayComponent[]
): WhatIfSimulationResult {
  const nextConfig = { ...currentConfig, ...patch };
  let currentTotalNet = 0;
  let projectedTotalNet = 0;
  let currentTotalPf = 0;
  let projectedTotalPf = 0;

  for (const emp of employees) {
    const cur = computePayroll(emp, month, todayKey, overrides, currentConfig, customComponents);
    const proj = computePayroll(emp, month, todayKey, overrides, nextConfig, customComponents);
    currentTotalNet += cur.net;
    projectedTotalNet += proj.net;
    currentTotalPf += cur.pf;
    projectedTotalPf += proj.pf;
  }

  return {
    label,
    currentTotalNet,
    projectedTotalNet,
    netDelta: projectedTotalNet - currentTotalNet,
    currentTotalPf,
    projectedTotalPf,
    pfDelta: projectedTotalPf - currentTotalPf,
  };
}

export function analyzeLeaveImpact(
  leaves: HrmsLeaveRequest[],
  employees: HrmsEmployee[]
): LeaveImpactReport[] {
  return leaves
    .filter((l) => l.status === 'Pending')
    .map((l) => {
      const emp = employees.find((e) => e.id === l.empId);
      const dept = emp?.dept ?? 'General';
      const deptHeadcount = employees.filter((e) => e.dept === dept).length;
      const from = new Date(`${l.from}T00:00:00`);
      const to = new Date(`${l.to}T00:00:00`);
      const daysCount = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) + 1);
      const isRisky = deptHeadcount <= 2 || daysCount >= 3;
      return {
        leaveId: l.id,
        employeeName: emp?.name ?? l.empId,
        dept,
        type: l.type,
        daysCount,
        deptHeadcount,
        recommendation: isRisky ? 'Review Coverage' : 'Safe to Approve',
        reason: isRisky
          ? `${dept} has only ${deptHeadcount} staff or request spans ${daysCount} days.`
          : `${dept} has ${deptHeadcount} staff; coverage remains healthy.`,
      };
    });
}

export function generateHrMemo(
  kind: 'executive_summary' | 'late_warning' | 'lop_notice',
  employees: HrmsEmployee[],
  month: string,
  todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig,
  customComponents: CustomPayComponent[]
): string {
  const rows = employees.map((e) =>
    computePayroll(e, month, todayKey, overrides, salaryConfig, customComponents)
  );
  const totalNet = rows.reduce((s, r) => s + r.net, 0);
  const totalGross = rows.reduce((s, r) => s + r.earn, 0);
  const totalLop = rows.reduce((s, r) => s + r.summary.lop, 0);

  if (kind === 'executive_summary') {
    const topDept = computeDepartmentBurn(
      employees,
      month,
      todayKey,
      overrides,
      salaryConfig,
      customComponents
    )[0];
    return [
      `EXECUTIVE PAYROLL BRIEF – ${formatMonthName(month).toUpperCase()}`,
      `• Headcount Processed: ${employees.length} active staff`,
      `• Total Gross Earnings: ${formatInr(totalGross)}`,
      `• Total Net Payable: ${formatInr(totalNet)}`,
      `• Total LOP Days: ${totalLop}`,
      topDept
        ? `• Highest Cost Center: ${topDept.dept} (${formatInr(topDept.totalNet)} net across ${topDept.headcount} staff)`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (kind === 'late_warning') {
    const lateOnes = rows.filter((r) => r.summary.late >= 3);
    if (!lateOnes.length) {
      return `No employees have 3+ late arrivals in ${formatMonthName(month)}. Punctuality is on track.`;
    }
    return [
      `PUNCTUALITY ADVISORY – ${formatMonthName(month)}`,
      `The following staff recorded 3+ late arrivals:`,
      ...lateOnes.map(
        (r) => `- ${r.employee.name} (${r.employee.id}, ${r.employee.dept}): ${r.summary.late} late days`
      ),
      `\nPlease schedule a brief 1:1 check-in to align on shift handovers.`,
    ].join('\n');
  }

  const highLop = rows.filter((r) => r.summary.lop >= 2);
  if (!highLop.length) {
    return `No employees have 2+ LOP days in ${formatMonthName(month)}.`;
  }
  return [
    `LOSS OF PAY (LOP) NOTICE – ${formatMonthName(month)}`,
    ...highLop.map(
      (r) =>
        `- ${r.employee.name} (${r.employee.id}): ${r.summary.lop} LOP days (-${formatInr(r.lopAmt)})`
    ),
  ].join('\n');
}

export function parseLocalAiCommand(
  input: string,
  employees: HrmsEmployee[]
): { reply: string; action?: LocalAiAction } | null {
  const q = input.trim().toLowerCase();

  if (q.includes('approve') && q.includes('leave')) {
    const filterType = q.includes('sick')
      ? 'Sick'
      : q.includes('casual')
      ? 'Casual'
      : q.includes('earned')
      ? 'Earned'
      : undefined;
    return {
      reply: `Approved all pending${filterType ? ` ${filterType}` : ''} leave requests and synced attendance.`,
      action: { type: 'APPROVE_LEAVES', filterType },
    };
  }

  const markMatch = q.match(/mark\s+(e\d+)\s+(present|absent|half|leave)/i);
  if (markMatch) {
    const code = markMatch[1].toUpperCase();
    const emp = employees.find((e) => e.id.toUpperCase() === code);
    if (emp) {
      const map: Record<string, AttendanceStatus> = {
        present: 'P',
        absent: 'A',
        half: 'H',
        leave: 'L',
      };
      const st = map[markMatch[2].toLowerCase()] ?? 'P';
      return {
        reply: `Marked ${emp.name} (${emp.id}) as ${st} for today.`,
        action: { type: 'MARK_ATTENDANCE', employeeId: emp.id, status: st },
      };
    }
  }

  const otMatch = q.match(/ot\s*(?:rate|multiplier)?\s*(?:to|=)?\s*(\d+(?:\.\d+)?)/i);
  if (otMatch) {
    const val = Number(otMatch[1]);
    return {
      reply: `Updated Overtime multiplier to ${val}x hourly rate.`,
      action: { type: 'UPDATE_CONFIG', patch: { otMult: val }, summary: `OT rate ${val}x` },
    };
  }

  const nightMatch = q.match(/night\s*(?:allowance)?\s*(?:to|=)?\s*(\d+)/i);
  if (nightMatch) {
    const val = Number(nightMatch[1]);
    return {
      reply: `Updated Night Shift allowance to ${formatInr(val)} / night.`,
      action: { type: 'UPDATE_CONFIG', patch: { night: val }, summary: `Night ₹${val}` },
    };
  }

  const addCompMatch = q.match(/add\s+(?:₹|rs\.?\s*)?(\d+)\s+(.+?)(?:\s+allowance|\s+deduction)?$/i);
  if (addCompMatch) {
    const val = Number(addCompMatch[1]);
    const name = addCompMatch[2].trim();
    const isDed = q.includes('deduction') || q.includes('recovery');
    return {
      reply: `Added ${isDed ? 'deduction' : 'earning'} "${name}" (${formatInr(val)}/mo) to every payslip.`,
      action: {
        type: 'ADD_COMPONENT',
        component: { name, type: isDed ? 'D' : 'E', mode: 'fix', val },
      },
    };
  }

  if (q.includes('open payroll') || q.includes('go to payroll')) {
    return { reply: 'Switched to Payroll tab.', action: { type: 'NAVIGATE', tab: 'payroll' } };
  }
  if (q.includes('open setup') || q.includes('salary setup')) {
    return { reply: 'Switched to Salary setup tab.', action: { type: 'NAVIGATE', tab: 'setup' } };
  }

  return null;
}

export function getEmployeeQuickSummary(
  emp: HrmsEmployee,
  month: string,
  todayKey: string,
  overrides: AttendanceOverrides
) {
  return computeAttendanceSummary(emp, month, todayKey, overrides);
}

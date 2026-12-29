import type {
  AttendanceStatus,
  CustomSalaryComponent,
  HrmsEmployee,
  HrmsLeaveRequest,
  SalaryConfig,
} from '../types/hrms.types';
import {
  calculateMonthlyPayroll,
  getMonthlyAttendanceSummary,
  type AttendanceOverrides,
} from './hrmsEngine';
import { formatUsd, formatMonthLabel } from './hrmsFormatters';

export interface HrmsAnomaly {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: 'Unpaid' | 'Punctuality' | 'Overtime' | 'Staffing';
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
  | { type: 'ADD_COMPONENT'; component: CustomSalaryComponent }
  | { type: 'NAVIGATE'; tab: 'dashboard' | 'attendance' | 'leave' | 'payroll' | 'setup' | 'employees' };

export function detectHrmsAnomalies(
  employees: HrmsEmployee[],
  month: string,
  _todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig,
  customComponents: CustomSalaryComponent[]
): HrmsAnomaly[] {
  const anomalies: HrmsAnomaly[] = [];

  for (const emp of employees) {
    const p = calculateMonthlyPayroll(emp, month, overrides, salaryConfig, customComponents);
    if (p.attendance.lop >= 3) {
      anomalies.push({
        id: `lop-${emp.id}`,
        severity: 'high',
        category: 'Unpaid',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `High Unpaid Leave (${p.attendance.lop} days)`,
        detail: `${emp.name} (${emp.dept}) has ${p.attendance.lop} unpaid days, reducing net pay by ${formatUsd(p.lopAmount)}.`,
        suggestedAction: 'Review attendance regularization or convert eligible days to Paid Leave.',
      });
    }
    if (p.attendance.late >= 4) {
      anomalies.push({
        id: `late-${emp.id}`,
        severity: 'medium',
        category: 'Punctuality',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `Frequent Late Arrivals (${p.attendance.late}x)`,
        detail: `${emp.name} (${emp.shift} shift) arrived late ${p.attendance.late} times in ${formatMonthLabel(month)}.`,
        suggestedAction: 'Draft punctuality check-in memo or review shift timing.',
      });
    }
    if (p.attendance.ot >= 15) {
      anomalies.push({
        id: `ot-${emp.id}`,
        severity: 'medium',
        category: 'Overtime',
        employeeId: emp.id,
        employeeName: emp.name,
        title: `Overtime Spike (${p.attendance.ot} hrs)`,
        detail: `${emp.name} logged ${p.attendance.ot} OT hours (${formatUsd(p.overtime)} extra payout).`,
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
  _todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig,
  customComponents: CustomSalaryComponent[]
): DeptBurnRow[] {
  const map = new Map<string, DeptBurnRow>();
  for (const emp of employees) {
    const p = calculateMonthlyPayroll(emp, month, overrides, salaryConfig, customComponents);
    const cur = map.get(emp.dept) ?? {
      dept: emp.dept,
      headcount: 0,
      totalGross: 0,
      totalNet: 0,
      totalOtHours: 0,
      totalLopDays: 0,
    };
    cur.headcount += 1;
    cur.totalGross += p.grossEarnings;
    cur.totalNet += p.netPay;
    cur.totalOtHours += p.attendance.ot;
    cur.totalLopDays += p.attendance.lop;
    map.set(emp.dept, cur);
  }
  return [...map.values()].sort((a, b) => b.totalNet - a.totalNet);
}

export function simulateSalaryWhatIf(
  label: string,
  employees: HrmsEmployee[],
  month: string,
  _todayKey: string,
  overrides: AttendanceOverrides,
  currentConfig: SalaryConfig,
  patch: Partial<SalaryConfig>,
  customComponents: CustomSalaryComponent[]
): WhatIfSimulationResult {
  const nextConfig = { ...currentConfig, ...patch };
  let currentTotalNet = 0;
  let projectedTotalNet = 0;
  let currentTotalPf = 0;
  let projectedTotalPf = 0;

  for (const emp of employees) {
    const cur = calculateMonthlyPayroll(emp, month, overrides, currentConfig, customComponents);
    const proj = calculateMonthlyPayroll(emp, month, overrides, nextConfig, customComponents);
    currentTotalNet += cur.netPay;
    projectedTotalNet += proj.netPay;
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
    .filter((l) => l.st === 'Pending')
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
  customComponents: CustomSalaryComponent[]
): string {
  const rows = employees.map((e) =>
    calculateMonthlyPayroll(e, month, overrides, salaryConfig, customComponents)
  );
  const totalNet = rows.reduce((s, r) => s + r.netPay, 0);
  const totalGross = rows.reduce((s, r) => s + r.grossEarnings, 0);
  const totalLop = rows.reduce((s, r) => s + r.attendance.lop, 0);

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
      `EXECUTIVE PAYROLL BRIEF – ${formatMonthLabel(month).toUpperCase()}`,
      `• Headcount Processed: ${employees.length} active staff`,
      `• Total Gross Earnings: ${formatUsd(totalGross)}`,
      `• Total Net Payable: ${formatUsd(totalNet)}`,
      `• Total Unpaid Days: ${totalLop}`,
      topDept
        ? `• Highest Cost Center: ${topDept.dept} (${formatUsd(topDept.totalNet)} net across ${topDept.headcount} staff)`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (kind === 'late_warning') {
    const lateOnes = rows.filter((r) => r.attendance.late >= 3);
    if (!lateOnes.length) {
      return `No employees have 3+ late arrivals in ${formatMonthLabel(month)}. Punctuality is on track.`;
    }
    return [
      `PUNCTUALITY ADVISORY – ${formatMonthLabel(month)}`,
      `The following staff recorded 3+ late arrivals:`,
      ...lateOnes.map(
        (r) => `- ${r.employee.name} (${r.employee.id}, ${r.employee.dept}): ${r.attendance.late} late days`
      ),
      `\nPlease schedule a brief 1:1 check-in to align on shift handovers.`,
    ].join('\n');
  }

  const highLop = rows.filter((r) => r.attendance.lop >= 2);
  if (!highLop.length) {
    return `No employees have 2+ unpaid days in ${formatMonthLabel(month)}.`;
  }
  return [
    `UNPAID LEAVE NOTICE – ${formatMonthLabel(month)}`,
    ...highLop.map(
      (r) =>
        `- ${r.employee.name} (${r.employee.id}): ${r.attendance.lop} unpaid days (-${formatUsd(r.lopAmount)})`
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
      reply: `Updated Night Shift differential to ${formatUsd(val)} / night.`,
      action: { type: 'UPDATE_CONFIG', patch: { night: val }, summary: `Night $${val}` },
    };
  }

  const addCompMatch = q.match(/add\s+(?:\$|usd\s*)?(\d+)\s+(.+?)(?:\s+allowance|\s+deduction)?$/i);
  if (addCompMatch) {
    const val = Number(addCompMatch[1]);
    const name = addCompMatch[2].trim();
    const isDed = q.includes('deduction') || q.includes('recovery');
    return {
      reply: `Added ${isDed ? 'deduction' : 'earning'} "${name}" (${formatUsd(val)}/mo) to every payslip.`,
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
  _todayKey: string,
  overrides: AttendanceOverrides,
  otAfterHours = 9
) {
  return getMonthlyAttendanceSummary(emp, month, overrides, otAfterHours);
}

export interface FatigueRiskItem {
  employeeId: string;
  employeeName: string;
  dept: string;
  shift: string;
  score: number;
  level: 'Critical' | 'Elevated' | 'Healthy';
  drivers: string[];
  recommendation: string;
}

export function computeFatigueRisks(
  employees: HrmsEmployee[],
  month: string,
  _todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig
): FatigueRiskItem[] {
  return employees
    .map((emp) => {
      const s = getMonthlyAttendanceSummary(emp, month, overrides, salaryConfig.otAfter);
      let score = 15;
      const drivers: string[] = [];

      if (emp.shift === 'Night') {
        score += Math.min(35, s.nights * 2);
        if (s.nights >= 12) drivers.push(`${s.nights} night shifts`);
      }
      if (s.ot > 0) {
        score += Math.min(30, Math.round(s.ot * 1.5));
        if (s.ot >= 10) drivers.push(`${s.ot}h overtime`);
      }
      if (s.L === 0 && s.P >= 18) {
        score += 15;
        drivers.push('0 rest leaves taken');
      }
      if (s.late >= 3) {
        score += 10;
        drivers.push(`${s.late} late arrivals (burnout signal)`);
      }

      score = Math.min(100, score);
      const level: FatigueRiskItem['level'] =
        score >= 70 ? 'Critical' : score >= 45 ? 'Elevated' : 'Healthy';

      const recommendation =
        level === 'Critical'
          ? 'Rotate off Night/ICU duty for 48h and cap extra overtime.'
          : level === 'Elevated'
          ? 'Monitor workload; avoid consecutive overtime shifts this week.'
          : 'Workload within safe clinical limits.';

      return {
        employeeId: emp.id,
        employeeName: emp.name,
        dept: emp.dept,
        shift: emp.shift,
        score,
        level,
        drivers,
        recommendation,
      };
    })
    .sort((a, b) => b.score - a.score);
}

export interface ShiftReplacementCandidate {
  employee: HrmsEmployee;
  matchScore: number;
  reason: string;
  draftInvite: string;
}

export function findShiftReplacements(
  targetEmployeeId: string,
  employees: HrmsEmployee[],
  month: string,
  todayKey: string,
  overrides: AttendanceOverrides,
  salaryConfig: SalaryConfig
): ShiftReplacementCandidate[] {
  const target = employees.find((e) => e.id === targetEmployeeId);
  if (!target) return [];

  return employees
    .filter((e) => e.id !== target.id)
    .map((cand) => {
      const s = getMonthlyAttendanceSummary(cand, month, overrides, salaryConfig.otAfter);
      let matchScore = 50;
      const reasons: string[] = [];

      if (cand.dept === target.dept) {
        matchScore += 30;
        reasons.push(`Same dept (${cand.dept})`);
      }
      if (cand.role === target.role) {
        matchScore += 15;
        reasons.push(`Same role (${cand.role})`);
      }
      if (s.ot < 8) {
        matchScore += 10;
        reasons.push(`Low OT (${s.ot}h)`);
      } else {
        matchScore -= 15;
        reasons.push(`High OT (${s.ot}h)`);
      }
      if (cand.shift !== target.shift) {
        matchScore += 5;
        reasons.push('Available cross-shift');
      }

      const finalScore = Math.max(0, Math.min(100, matchScore));
      return {
        employee: cand,
        matchScore: finalScore,
        reason: reasons.join(' · '),
        draftInvite: `Hi ${cand.name}, could you cover ${target.name}'s ${target.shift} shift in ${target.dept} today (${todayKey})? Shift swap & applicable allowance will be auto-credited.`,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 4);
}

export interface RosterPreviewRow {
  employeeId: string;
  employeeName: string;
  dept: string;
  shift: string;
  plannedPresent: number;
  plannedOff: number;
}

export function generateSmartRoster(
  employees: HrmsEmployee[],
  month: string,
  todayKey: string
): { summary: RosterPreviewRow[]; overridesPatch: AttendanceOverrides } {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const overridesPatch: AttendanceOverrides = {};
  const summary: RosterPreviewRow[] = [];

  employees.forEach((emp, empIdx) => {
    let plannedPresent = 0;
    let plannedOff = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${month}-${String(d).padStart(2, '0')}`;
      if (dateStr > todayKey) continue;
      const dow = new Date(`${dateStr}T00:00:00`).getDay();
      if (dow === 0) {
        plannedOff++;
        continue;
      }
      // Staggered smart rotation: give 1 extra rest day per 14 days if high night load
      if (emp.shift === 'Night' && (d + empIdx) % 14 === 0) {
        overridesPatch[`${emp.id}|${dateStr}`] = { st: 'L' };
        plannedOff++;
      } else {
        overridesPatch[`${emp.id}|${dateStr}`] = {
          st: 'P',
          inT: emp.shift === 'Night' ? 20 : 9,
          out: emp.shift === 'Night' ? 5 : 18,
          hrs: 9,
        };
        plannedPresent++;
      }
    }

    summary.push({
      employeeId: emp.id,
      employeeName: emp.name,
      dept: emp.dept,
      shift: emp.shift,
      plannedPresent,
      plannedOff,
    });
  });

  return { summary, overridesPatch };
}

export interface StatutoryAuditFinding {
  id: string;
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
}

export function auditStatutoryCompliance(
  employees: HrmsEmployee[],
  salaryConfig: SalaryConfig
): StatutoryAuditFinding[] {
  const findings: StatutoryAuditFinding[] = [];

  const specialPct = 100 - salaryConfig.basic - salaryConfig.hra;
  if (specialPct < 0) {
    findings.push({
      id: 'neg-special',
      severity: 'high',
      title: 'Invalid Base Pay + Housing / Benefits Split',
      detail: `Base Pay (${salaryConfig.basic}%) + Housing / Benefits (${salaryConfig.hra}%) exceeds 100%, creating ${specialPct}% negative differential / stipend.`,
    });
  }

  if (salaryConfig.esiOn) {
    const cliffStaff = employees.filter(
      (e) => e.gross > salaryConfig.esiLimit && e.gross <= salaryConfig.esiLimit + 2000
    );
    if (cliffStaff.length > 0) {
      findings.push({
        id: 'medicare-cliff',
        severity: 'medium',
        title: `Medicare Threshold Cliff (${cliffStaff.length} staff)`,
        detail: `${cliffStaff.map((e) => `${e.name} (${formatUsd(e.gross)})`).join(', ')} sit just above the ${formatUsd(salaryConfig.esiLimit)} Medicare cap.`,
      });
    }
  }

  if (salaryConfig.pfOn) {
    const uncappedCount = employees.filter(
      (e) => (e.gross * salaryConfig.basic) / 100 * (salaryConfig.pf / 100) > salaryConfig.pfCap
    ).length;
    findings.push({
      id: 'ss-cap',
      severity: 'info',
      title: `Social Security Cap Active (${uncappedCount} capped)`,
      detail: `${uncappedCount} employees hit the ${formatUsd(salaryConfig.pfCap)}/mo Social Security ceiling at ${salaryConfig.basic}% Base Pay.`,
    });
  }

  if (salaryConfig.otMult < 2) {
    findings.push({
      id: 'ot-mult',
      severity: 'medium',
      title: 'Overtime Multiplier Below 2x',
      detail: `Current OT rate is ${salaryConfig.otMult}x; standard hospital/labor norms typically mandate 2.0x.`,
    });
  }

  return findings;
}

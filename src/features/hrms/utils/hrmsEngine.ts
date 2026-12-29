import { getTodayDateKey } from '../data/hrmsConfig';
import type {
  AttendanceEntry,
  CustomSalaryComponent,
  HrmsEmployee,
  SalaryConfig,
} from '../types/hrms.types';
import { dateKey, dayOfWeek, daysInMonth, roundMoney } from './hrmsFormatters';

export type AttendanceOverrides = Record<string, AttendanceEntry>;

export interface AttendanceSummary {
  P: number;
  A: number;
  H: number;
  L: number;
  WO: number;
  HO: number;
  F: number;
  late: number;
  ot: number;
  nights: number;
  lop: number;
  days: number;
  paid: number;
}

export interface PayrollBreakdown {
  employee: HrmsEmployee;
  attendance: AttendanceSummary;
  basic: number;
  hra: number;
  special: number;
  overtime: number;
  nightAllowance: number;
  extraEarnings: Array<{ name: string; amount: number }>;
  extraDeductions: Array<{ name: string; amount: number }>;
  grossEarnings: number;
  pf: number;
  esi: number;
  pt: number;
  tds: number;
  totalDeductions: number;
  netPay: number;
  lopAmount: number;
}

export function getAttendanceRecord(
  employee: HrmsEmployee,
  dateStr: string,
  overrides: AttendanceOverrides
): AttendanceEntry {
  const key = `${employee.id}|${dateStr}`;
  const override = overrides[key];

  if (override) {
    if (override.st === 'P') {
      return {
        st: 'P',
        inT: override.inT ?? (employee.shift === 'Night' ? 20 : 9),
        out: override.out ?? (employee.shift === 'Night' ? 5 : 18),
        hrs: override.hrs ?? 9,
        late: Boolean(override.late),
        manual: true,
      };
    }
    return {
      st: override.st,
      inT: null,
      out: null,
      hrs: override.st === 'H' ? 4.5 : 0,
      late: false,
      manual: true,
    };
  }

  if (dayOfWeek(dateStr) === 0) return { st: 'WO' };
  if (dateStr > getTodayDateKey()) return { st: 'F' };

  return {
    st: 'P',
    inT: employee.shift === 'Night' ? 20 : 9,
    out: employee.shift === 'Night' ? 5 : 18,
    hrs: 9,
    late: false,
    manual: false,
  };
}

export function getMonthlyAttendanceSummary(
  employee: HrmsEmployee,
  month: string,
  overrides: AttendanceOverrides,
  otAfterHours: number
): AttendanceSummary {
  const days = daysInMonth(month);
  const summary: AttendanceSummary = {
    P: 0,
    A: 0,
    H: 0,
    L: 0,
    WO: 0,
    HO: 0,
    F: 0,
    late: 0,
    ot: 0,
    nights: 0,
    lop: 0,
    days,
    paid: days,
  };

  for (let d = 1; d <= days; d++) {
    const entry = getAttendanceRecord(employee, dateKey(month, d), overrides);
    summary[entry.st]++;
    if (entry.late) summary.late++;
    if (entry.st === 'P') {
      summary.ot += Math.max(0, (entry.hrs ?? 0) - otAfterHours);
      if (employee.shift === 'Night') summary.nights++;
    }
  }

  summary.ot = Math.round(summary.ot * 10) / 10;
  summary.lop = summary.A + summary.H * 0.5;
  summary.paid = days - summary.lop;
  return summary;
}

function calculateAnnualTax(taxableIncome: number, cessPercent: number): number {
  const slabs: Array<[number, number]> = [
    [11925, 0.1],
    [48475, 0.12],
    [103350, 0.22],
    [197300, 0.24],
    [250525, 0.32],
    [626350, 0.35],
    [Infinity, 0.37],
  ];

  let tax = 0;
  let prev = 0;
  for (const [limit, rate] of slabs) {
    if (taxableIncome > prev) {
      tax += (Math.min(taxableIncome, limit) - prev) * rate;
    }
    prev = limit;
  }

  return tax * (1 + cessPercent / 100);
}

export function calculateMonthlyPayroll(
  employee: HrmsEmployee,
  month: string,
  overrides: AttendanceOverrides,
  config: SalaryConfig,
  customComponents: CustomSalaryComponent[]
): PayrollBreakdown {
  const attendance = getMonthlyAttendanceSummary(employee, month, overrides, config.otAfter);
  const factor = attendance.days > 0 ? attendance.paid / attendance.days : 0;
  const specialPct = Math.max(0, 100 - config.basic - config.hra);

  const basic = roundMoney(((employee.gross * config.basic) / 100) * factor);
  const hra = roundMoney(((employee.gross * config.hra) / 100) * factor);
  const special = roundMoney(((employee.gross * specialPct) / 100) * factor);
  const hourlyRate = attendance.days > 0 ? employee.gross / attendance.days / 8 : 0;
  const overtime = roundMoney(attendance.ot * hourlyRate * config.otMult);
  const nightAllowance = roundMoney(attendance.nights * config.night);

  const mappedCustom = customComponents.map((c) => ({
    name: c.name,
    type: c.type,
    amount: roundMoney(c.mode === 'pct' ? ((employee.gross * c.val) / 100) * factor : c.val),
  }));

  const extraEarnings = mappedCustom
    .filter((c) => c.type === 'E')
    .map(({ name, amount }) => ({ name, amount }));
  const extraDeductions = mappedCustom
    .filter((c) => c.type === 'D')
    .map(({ name, amount }) => ({ name, amount }));

  const extraEarnSum = roundMoney(extraEarnings.reduce((sum, x) => sum + x.amount, 0));
  const extraDedSum = roundMoney(extraDeductions.reduce((sum, x) => sum + x.amount, 0));

  const grossEarnings = roundMoney(basic + hra + special + overtime + nightAllowance + extraEarnSum);
  const pf = config.pfOn ? roundMoney(Math.min((basic * config.pf) / 100, config.pfCap)) : 0;
  const esi =
    config.esiOn && employee.gross <= config.esiLimit
      ? roundMoney((grossEarnings * config.esi) / 100)
      : 0;
  const pt = config.ptOn && grossEarnings > config.ptMin ? roundMoney(config.pt) : 0;
  const tds = config.tdsOn
    ? roundMoney(
        Math.max(
          0,
          calculateAnnualTax(Math.max(0, (basic + hra + special - pf - pt) * 12 - config.std), config.cess) /
            12
        )
      )
    : 0;

  const totalDeductions = roundMoney(pf + esi + pt + tds + extraDedSum);
  return {
    employee,
    attendance,
    basic,
    hra,
    special,
    overtime,
    nightAllowance,
    extraEarnings,
    extraDeductions,
    grossEarnings,
    pf,
    esi,
    pt,
    tds,
    totalDeductions,
    netPay: roundMoney(grossEarnings - totalDeductions),
    lopAmount: Math.max(0, roundMoney(employee.gross - (basic + hra + special))),
  };
}

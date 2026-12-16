import {
  dateKey,
  dayOfWeek,
  daysInMonth,
  HRMS_HOLIDAYS,
  HRMS_TODAY,
} from './hrmsData';
import type {
  AttendanceEntry,
  CustomSalaryComponent,
  HrmsEmployee,
  SalaryConfig,
} from './hrmsTypes';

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

function seededRandom(seedValue: number): number {
  let t = (seedValue + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function hashSeed(empId: string, dateStr: string): number {
  let h = 0;
  for (const ch of empId + dateStr) {
    h = (h * 31 + ch.charCodeAt(0)) | 0;
  }
  return h;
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
        late: false,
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
  if (HRMS_HOLIDAYS[dateStr]) return { st: 'HO' };
  if (dateStr > HRMS_TODAY) return { st: 'F' };

  const seed = hashSeed(employee.id, dateStr);
  const r = seededRandom(seed);
  const r2 = seededRandom(seed + 7);
  const r3 = seededRandom(seed + 13);

  const st = r < 0.84 ? 'P' : r < 0.89 ? 'H' : r < 0.94 ? 'L' : 'A';
  if (st === 'A' || st === 'L') {
    return { st, inT: null, out: null, hrs: 0, late: false };
  }

  const start = employee.shift === 'Night' ? 20 : 9;
  const inT = start + (r2 * 1.2 - 0.2);
  const hrs = st === 'H' ? 4.5 : 8 + r3 * 3;
  return {
    st,
    inT,
    out: (inT + hrs) % 24,
    hrs,
    late: r2 > 0.75,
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
    [300000, 0],
    [700000, 0.05],
    [1000000, 0.1],
    [1200000, 0.15],
    [1500000, 0.2],
    [Infinity, 0.3],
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
  const factor = attendance.paid / attendance.days;
  const specialPct = 100 - config.basic - config.hra;

  const basic = ((employee.gross * config.basic) / 100) * factor;
  const hra = ((employee.gross * config.hra) / 100) * factor;
  const special = ((employee.gross * specialPct) / 100) * factor;
  const overtime = attendance.ot * (employee.gross / attendance.days / 8) * config.otMult;
  const nightAllowance = attendance.nights * config.night;

  const mappedCustom = customComponents.map((c) => ({
    name: c.name,
    type: c.type,
    amount: c.mode === 'pct' ? ((employee.gross * c.val) / 100) * factor : c.val,
  }));

  const extraEarnings = mappedCustom
    .filter((c) => c.type === 'E')
    .map(({ name, amount }) => ({ name, amount }));
  const extraDeductions = mappedCustom
    .filter((c) => c.type === 'D')
    .map(({ name, amount }) => ({ name, amount }));

  const extraEarnSum = extraEarnings.reduce((sum, x) => sum + x.amount, 0);
  const extraDedSum = extraDeductions.reduce((sum, x) => sum + x.amount, 0);

  const grossEarnings = basic + hra + special + overtime + nightAllowance + extraEarnSum;
  const pf = config.pfOn ? Math.min((basic * config.pf) / 100, config.pfCap) : 0;
  const esi =
    config.esiOn && employee.gross <= config.esiLimit ? (grossEarnings * config.esi) / 100 : 0;
  const pt = config.ptOn && grossEarnings > config.ptMin ? config.pt : 0;
  const tds = config.tdsOn
    ? Math.max(
        0,
        calculateAnnualTax(Math.max(0, (grossEarnings - pf - pt) * 12 - config.std), config.cess) /
          12
      )
    : 0;

  const totalDeductions = pf + esi + pt + tds + extraDedSum;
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
    netPay: grossEarnings - totalDeductions,
    lopAmount: employee.gross - (basic + hra + special),
  };
}

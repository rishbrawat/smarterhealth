import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Printer,
  Unlock,
  X,
} from 'lucide-react';
import { PAYROLL_STATUS_LABELS } from '../data/hrmsConfig';
import type {
  CustomSalaryComponent,
  HrmsEmployee,
  PayrollStatus,
  SalaryConfig,
} from '../types/hrms.types';
import {
  calculateMonthlyPayroll,
  type AttendanceOverrides,
  type PayrollBreakdown,
} from '../utils/hrmsEngine';
import { formatInr, formatMonthLabel } from '../utils/hrmsFormatters';

interface HrmsPayrollTabProps {
  employees: HrmsEmployee[];
  months: string[];
  payMonth: string;
  todayKey: string;
  payrollStatuses: Record<string, PayrollStatus>;
  salaryConfig: SalaryConfig;
  customComponents: CustomSalaryComponent[];
  overrides: AttendanceOverrides;
  onChangePayMonth: (month: string) => void;
  onSetPayrollStatus: (month: string, status: PayrollStatus) => void;
}

const PAY_STEPS: PayrollStatus[] = ['draft', 'locked', 'approved', 'paid'];
const STEP_LABELS = [
  'Attendance review',
  'Attendance locked & computed',
  'Approved',
  'Disbursed',
];

export function HrmsPayrollTab({
  employees,
  months,
  payMonth,
  todayKey,
  payrollStatuses,
  salaryConfig,
  customComponents,
  overrides,
  onChangePayMonth,
  onSetPayrollStatus,
}: HrmsPayrollTabProps) {
  const [selectedPayslip, setSelectedPayslip] = useState<PayrollBreakdown | null>(null);

  const status: PayrollStatus = payrollStatuses[payMonth] ?? 'draft';
  const stepIndex = PAY_STEPS.indexOf(status);
  const isOpenMonth = payMonth >= todayKey.slice(0, 7);

  const rows = useMemo(
    () =>
      employees.map((emp) =>
        calculateMonthlyPayroll(emp, payMonth, overrides, salaryConfig, customComponents)
      ),
    [employees, payMonth, overrides, salaryConfig, customComponents]
  );

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        acc.earn += r.grossEarnings;
        acc.ded += r.totalDeductions;
        acc.net += r.netPay;
        acc.pf += r.pf;
        acc.tds += r.tds;
        acc.lopAmt += r.lopAmount;
        acc.lopDays += r.attendance.lop;
        return acc;
      },
      { earn: 0, ded: 0, net: 0, pf: 0, tds: 0, lopAmt: 0, lopDays: 0 }
    );
  }, [rows]);

  const nextAction: { label: string; next: PayrollStatus } | null =
    status === 'draft'
      ? { label: 'Lock attendance & compute', next: 'locked' }
      : status === 'locked'
      ? { label: 'Approve payroll', next: 'approved' }
      : status === 'approved'
      ? { label: 'Mark as disbursed', next: 'paid' }
      : null;

  const handleExportCsv = () => {
    const header = ['Emp ID', 'Name', 'Paid days', 'LOP', 'Earnings', 'Deductions', 'Net pay'];
    const lines = rows.map((r) => [
      r.employee.id,
      `"${r.employee.name.replace(/"/g, '""')}"`,
      r.attendance.paid,
      r.attendance.lop,
      Math.round(r.grossEarnings),
      Math.round(r.totalDeductions),
      Math.round(r.netPay),
    ]);
    const csv = [header.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll-${payMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold text-slate-900">Monthly salary processing</h2>
          <select
            value={payMonth}
            onChange={(e) => onChangePayMonth(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Export bank CSV
          </button>

          {stepIndex > 0 && status !== 'paid' && (
            <button
              type="button"
              onClick={() => onSetPayrollStatus(payMonth, 'draft')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Unlock className="h-4 w-4" />
              Unlock
            </button>
          )}

          {nextAction ? (
            <button
              type="button"
              disabled={isOpenMonth && status === 'draft'}
              title={isOpenMonth && status === 'draft' ? 'Month not closed yet' : undefined}
              onClick={() => onSetPayrollStatus(payMonth, nextAction.next)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2DA995] px-3.5 py-1.5 text-sm font-medium text-white hover:bg-[#1f8474] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Lock className="h-4 w-4" />
              {nextAction.label}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Salaries disbursed
            </span>
          )}
        </div>
      </div>

      {/* Workflow stepper */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEP_LABELS.map((label, i) => {
          const isDone = i < stepIndex;
          const isCurrent = i === stepIndex;
          return (
            <div
              key={label}
              className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors ${
                isCurrent
                  ? 'border-[#2DA995] bg-[#2DA995] text-white'
                  : isDone
                  ? 'border-[#2DA995]/30 bg-[#e8f6f3] text-[#1f8474]'
                  : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              {i + 1}. {label}
            </div>
          );
        })}
      </div>

      {isOpenMonth && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <strong>{formatMonthLabel(payMonth)}</strong> is still open — figures below are a live
          projection and payroll cannot be locked until the month ends.
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Gross earnings</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{formatInr(totals.earn)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Deductions</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{formatInr(totals.ded)}</div>
          <div className="mt-1 text-xs text-slate-500">
            PF {formatInr(totals.pf)} · TDS {formatInr(totals.tds)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Net payable</div>
          <div className="mt-1 text-2xl font-bold text-[#2DA995]">{formatInr(totals.net)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Loss of pay</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{formatInr(totals.lopAmt)}</div>
          <div className="mt-1 text-xs text-slate-500">{totals.lopDays} LOP days</div>
        </div>
      </div>

      {/* Payroll table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
              <th className="px-4 py-3">Employee</th>
              <th className="px-3 py-3 text-right">Paid days</th>
              <th className="px-3 py-3 text-right">LOP</th>
              <th className="px-3 py-3 text-right">OT h</th>
              <th className="px-3 py-3 text-right">Earnings</th>
              <th className="px-3 py-3 text-right">PF</th>
              <th className="px-3 py-3 text-right">ESI</th>
              <th className="px-3 py-3 text-right">PT</th>
              <th className="px-3 py-3 text-right">TDS</th>
              <th className="px-3 py-3 text-right">Net pay</th>
              <th className="px-3 py-3">Flag</th>
              <th className="px-3 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const flag =
                r.attendance.lop >= 3
                  ? 'High LOP'
                  : r.attendance.late >= 4
                  ? 'Frequent late'
                  : '';
              return (
                <tr key={r.employee.id} className={flag ? 'bg-amber-50/50' : 'hover:bg-slate-50'}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.employee.name}</div>
                    <div className="text-xs text-slate-500">
                      {r.employee.id} · {r.employee.role}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {r.attendance.paid}/{r.attendance.days}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{r.attendance.lop}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{r.attendance.ot}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatInr(r.grossEarnings)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatInr(r.pf)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatInr(r.esi)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatInr(r.pt)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatInr(r.tds)}</td>
                  <td className="px-3 py-3 text-right font-semibold text-slate-900 tabular-nums">
                    {formatInr(r.netPay)}
                  </td>
                  <td className="px-3 py-3">
                    {flag && (
                      <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                        {flag}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedPayslip(r)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Payslip
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Payslip Modal */}
      {selectedPayslip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedPayslip(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Smart Hospital Pvt. Ltd.</h3>
                <p className="text-sm text-slate-500">Payslip – {formatMonthLabel(payMonth)}</p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    status === 'paid'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {PAYROLL_STATUS_LABELS[status]}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedPayslip(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm">
              <div className="font-semibold text-slate-900">
                {selectedPayslip.employee.name} · {selectedPayslip.employee.id}
              </div>
              <div className="text-xs text-slate-500">
                {selectedPayslip.employee.role}, {selectedPayslip.employee.dept} · Paid days{' '}
                {selectedPayslip.attendance.paid}/{selectedPayslip.attendance.days} (LOP{' '}
                {selectedPayslip.attendance.lop})
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Earnings
                </h4>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span>Basic</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.basic)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>HRA</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.hra)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Special allowance</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.special)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Overtime ({selectedPayslip.attendance.ot} h)</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.overtime)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Night allowance ({selectedPayslip.attendance.nights})</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.nightAllowance)}</span>
                  </div>
                  {selectedPayslip.extraEarnings.map((x) => (
                    <div key={x.name} className="flex justify-between">
                      <span>{x.name}</span>
                      <span className="tabular-nums">{formatInr(x.amount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold">
                    <span>Total Earnings</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.grossEarnings)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Deductions
                </h4>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span>Provident fund</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.pf)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>ESI</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.esi)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Professional tax</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.pt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Income tax (TDS)</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.tds)}</span>
                  </div>
                  {selectedPayslip.extraDeductions.map((x) => (
                    <div key={x.name} className="flex justify-between">
                      <span>{x.name}</span>
                      <span className="tabular-nums">{formatInr(x.amount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold">
                    <span>Total Deductions</span>
                    <span className="tabular-nums">{formatInr(selectedPayslip.totalDeductions)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-xl bg-[#e8f6f3] p-4 text-center">
              <div className="text-xs font-medium text-[#1f8474]">Net Pay</div>
              <div className="text-2xl font-bold text-[#2DA995]">
                {formatInr(selectedPayslip.netPay)}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                Print
              </button>
              <button
                type="button"
                onClick={() => setSelectedPayslip(null)}
                className="rounded-lg bg-[#2DA995] px-4 py-2 text-sm font-medium text-white hover:bg-[#1f8474]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

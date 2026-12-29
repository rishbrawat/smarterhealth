import { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileText, Lock, Printer, Unlock, X } from 'lucide-react';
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
import { formatUsd, formatMonthLabel } from '../utils/hrmsFormatters';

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
  'Locked & computed',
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
    const header = ['Emp ID', 'Name', 'Paid days', 'Unpaid days', 'Earnings', 'Deductions', 'Net pay'];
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Payroll month"
            value={payMonth}
            onChange={(e) => onChangePayMonth(e.target.value)}
            className="px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)]"
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>
          <span className="text-xs text-[var(--ink-muted)]">
            {employees.length} employees · {PAYROLL_STATUS_LABELS[status]}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export bank CSV
          </button>

          {stepIndex > 0 && status !== 'paid' && (
            <button
              type="button"
              onClick={() => onSetPayrollStatus(payMonth, 'draft')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
            >
              <Unlock className="h-3.5 w-3.5" />
              Unlock
            </button>
          )}

          {nextAction ? (
            <button
              type="button"
              disabled={isOpenMonth && status === 'draft'}
              title={isOpenMonth && status === 'draft' ? 'Month not closed yet' : undefined}
              onClick={() => onSetPayrollStatus(payMonth, nextAction.next)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[var(--accent-cta)] text-xs font-medium text-white hover:bg-[var(--accent-cta-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Lock className="h-3.5 w-3.5" />
              {nextAction.label}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--alert-success-bg)] border border-[var(--alert-success-border)] text-xs font-medium text-[var(--alert-success-ink)]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Disbursed
            </span>
          )}
        </div>
      </div>

      {/* Workflow stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {STEP_LABELS.map((label, i) => {
          const isDone = i < stepIndex;
          const isCurrent = i === stepIndex;
          return (
            <div
              key={label}
              className={`px-3 py-2 rounded-md border text-xs font-medium ${
                isCurrent
                  ? 'bg-[var(--accent-cta)] border-[var(--accent-cta)] text-white'
                  : isDone
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-border)] text-[var(--accent)]'
                  : 'bg-[var(--surface)] border-[var(--rule)] text-[var(--ink-muted)]'
              }`}
            >
              {i + 1}. {label}
            </div>
          );
        })}
      </div>

      {isOpenMonth && (
        <div className="px-4 py-2.5 rounded-md border border-[var(--alert-warn-border)] bg-[var(--alert-warn-bg)] text-xs text-[var(--alert-warn-ink)]">
          <strong>{formatMonthLabel(payMonth)}</strong> is still in progress — figures below are a
          live projection and cannot be locked until month-end.
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Gross earnings</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ink)]">
            {formatUsd(totals.earn)}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Deductions</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ink)]">
            {formatUsd(totals.ded)}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-secondary)]">
            SS {formatUsd(totals.pf)} · Fed Tax {formatUsd(totals.tds)}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Net payable</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--accent)]">
            {formatUsd(totals.net)}
          </div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Unpaid leave</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--ink)]">
            {formatUsd(totals.lopAmt)}
          </div>
          <div className="mt-1 text-xs text-[var(--ink-secondary)]">{totals.lopDays} unpaid days</div>
        </div>
      </div>

      {/* Payroll table */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--ink-muted)]">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Employee</th>
                <th className="px-3 py-2.5 text-right font-medium">Paid days</th>
                <th className="px-3 py-2.5 text-right font-medium">Unpaid</th>
                <th className="px-3 py-2.5 text-right font-medium">OT h</th>
                <th className="px-3 py-2.5 text-right font-medium">Earnings</th>
                <th className="px-3 py-2.5 text-right font-medium">SS</th>
                <th className="px-3 py-2.5 text-right font-medium">Medicare</th>
                <th className="px-3 py-2.5 text-right font-medium">State / Benefits</th>
                <th className="px-3 py-2.5 text-right font-medium">Fed Tax</th>
                <th className="px-3 py-2.5 text-right font-medium">Net pay</th>
                <th className="px-3 py-2.5 text-left font-medium">Flag</th>
                <th className="px-4 py-2.5 text-right font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {rows.map((r) => {
                const flag =
                  r.attendance.lop >= 3
                    ? 'High Unpaid'
                    : r.attendance.late >= 4
                    ? 'Frequent late'
                    : '';
                return (
                  <tr
                    key={r.employee.id}
                    className={
                      flag
                        ? 'bg-[var(--alert-warn-bg)]/50'
                        : 'hover:bg-[var(--surface-hover)]'
                    }
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--ink)]">{r.employee.name}</div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        {r.employee.id} · {r.employee.role}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {r.attendance.paid}/{r.attendance.days}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {r.attendance.lop}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {r.attendance.ot}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink)]">
                      {formatUsd(r.grossEarnings)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd(r.pf)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd(r.esi)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd(r.pt)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd(r.tds)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--ink)]">
                      {formatUsd(r.netPay)}
                    </td>
                    <td className="px-3 py-2.5">
                      {flag && (
                        <span className="inline-flex px-2 py-0.5 rounded-full bg-[var(--alert-warn-bg)] border border-[var(--alert-warn-border)] text-[11px] font-medium text-[var(--alert-warn-ink)]">
                          {flag}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedPayslip(r)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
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
      </div>

      {/* Payslip Modal */}
      {selectedPayslip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
          onClick={() => setSelectedPayslip(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[var(--rule)] bg-[var(--surface)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-[var(--ink)]">
                  SmarterHealth Medical Center
                </h3>
                <p className="text-xs text-[var(--ink-muted)]">
                  Payslip — {formatMonthLabel(payMonth)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-0.5 rounded-full border text-xs font-medium ${
                    status === 'paid'
                      ? 'bg-[var(--alert-success-bg)] border-[var(--alert-success-border)] text-[var(--alert-success-ink)]'
                      : 'bg-[var(--alert-warn-bg)] border-[var(--alert-warn-border)] text-[var(--alert-warn-ink)]'
                  }`}
                >
                  {PAYROLL_STATUS_LABELS[status]}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedPayslip(null)}
                  className="p-1 rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)] p-3 text-sm">
              <div className="font-medium text-[var(--ink)]">
                {selectedPayslip.employee.name} · {selectedPayslip.employee.id}
              </div>
              <div className="text-xs text-[var(--ink-secondary)] mt-0.5">
                {selectedPayslip.employee.role}, {selectedPayslip.employee.dept} · Paid days{' '}
                {selectedPayslip.attendance.paid}/{selectedPayslip.attendance.days} (Unpaid{' '}
                {selectedPayslip.attendance.lop})
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-lg border border-[var(--rule)] p-3.5">
                <h4 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  Earnings
                </h4>
                <div className="space-y-1.5 text-sm text-[var(--ink)]">
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Base Pay</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.basic)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Housing / Benefits</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.hra)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Differential / Stipend</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.special)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">
                      Overtime ({selectedPayslip.attendance.ot} h)
                    </span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.overtime)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">
                      Night shift differential ({selectedPayslip.attendance.nights})
                    </span>
                    <span className="tabular-nums">
                      {formatUsd(selectedPayslip.nightAllowance)}
                    </span>
                  </div>
                  {selectedPayslip.extraEarnings.map((x) => (
                    <div key={x.name} className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">{x.name}</span>
                      <span className="tabular-nums">{formatUsd(x.amount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-[var(--rule)] pt-2 font-semibold">
                    <span>Total Earnings</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.grossEarnings)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--rule)] p-3.5">
                <h4 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  Deductions
                </h4>
                <div className="space-y-1.5 text-sm text-[var(--ink)]">
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Social Security</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.pf)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Medicare</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.esi)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">State / Benefits</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.pt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--ink-secondary)]">Federal Tax</span>
                    <span className="tabular-nums">{formatUsd(selectedPayslip.tds)}</span>
                  </div>
                  {selectedPayslip.extraDeductions.map((x) => (
                    <div key={x.name} className="flex justify-between">
                      <span className="text-[var(--ink-secondary)]">{x.name}</span>
                      <span className="tabular-nums">{formatUsd(x.amount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-[var(--rule)] pt-2 font-semibold">
                    <span>Total Deductions</span>
                    <span className="tabular-nums">
                      {formatUsd(selectedPayslip.totalDeductions)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-tint)] p-4 text-center">
              <div className="text-xs font-medium text-[var(--ink-secondary)]">Net Pay</div>
              <div className="text-2xl font-semibold tabular-nums text-[var(--accent)]">
                {formatUsd(selectedPayslip.netPay)}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              <button
                type="button"
                onClick={() => setSelectedPayslip(null)}
                className="px-4 py-1.5 rounded-md bg-[var(--accent-cta)] text-xs font-medium text-white hover:bg-[var(--accent-cta-hover)]"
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

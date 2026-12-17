import { useEffect, useState } from 'react';
import { getTodayDateKey, PAYROLL_STATUS_LABELS } from '../data/hrmsConfig';
import type {
  HrmsEmployee,
  HrmsLeaveRequest,
  PayrollStatus,
  PunchState,
} from '../types/hrms.types';
import { getAttendanceRecord, type AttendanceOverrides } from '../utils/hrmsEngine';
import { formatHoursMinutes, formatMonthLabel } from '../utils/hrmsFormatters';

interface HrmsDashboardTabProps {
  employees: HrmsEmployee[];
  leaves: HrmsLeaveRequest[];
  overrides: AttendanceOverrides;
  payMonth: string;
  payrollStatuses: Record<string, PayrollStatus>;
  punch: PunchState | null;
  onPunch: (action: 'in' | 'out') => void;
  onOpenPayroll: () => void;
}

export function HrmsDashboardTab({
  employees,
  leaves,
  overrides,
  payMonth,
  payrollStatuses,
  punch,
  onPunch,
  onOpenPayroll,
}: HrmsDashboardTabProps) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('en-IN', { hour12: false })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString('en-IN', { hour12: false }));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = getTodayDateKey();
  const todayEntries = employees.map((employee) => ({
    employee,
    entry: getAttendanceRecord(employee, todayKey, overrides),
  }));

  const presentCount = todayEntries.filter(
    (item) => item.entry.st === 'P' || item.entry.st === 'H'
  ).length;
  const leaveCount = todayEntries.filter((item) => item.entry.st === 'L').length;
  const absentCount = todayEntries.filter((item) => item.entry.st === 'A').length;
  const lateCount = todayEntries.filter((item) => item.entry.late).length;
  const pendingLeaves = leaves.filter((item) => item.st === 'Pending').length;

  const departments = [...new Set(employees.map((e) => e.dept))];
  const self = employees[0];
  const selfToday = self ? getAttendanceRecord(self, todayKey, overrides) : null;
  const attentionRows = todayEntries.filter(
    (item) => item.entry.st === 'A' || item.entry.late
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Present today</div>
          <div className="text-2xl font-semibold mt-1 tabular-nums text-[var(--ink)]">
            {presentCount}/{employees.length}
          </div>
          <div className="text-xs text-[var(--ink-secondary)] mt-1">
            {lateCount} late arrivals
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">On leave</div>
          <div className="text-2xl font-semibold mt-1 tabular-nums text-[var(--ink)]">
            {leaveCount}
          </div>
          <div className="text-xs text-[var(--ink-secondary)] mt-1">
            {pendingLeaves} requests pending
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Absent</div>
          <div className="text-2xl font-semibold mt-1 tabular-nums text-[var(--alert-error-ink)]">
            {absentCount}
          </div>
          <div className="text-xs text-[var(--ink-secondary)] mt-1">uninformed</div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">
            Payroll — {formatMonthLabel(payMonth)}
          </div>
          <div className="text-lg font-semibold mt-1.5 text-[var(--ink)]">
            {PAYROLL_STATUS_LABELS[payrollStatuses[payMonth] ?? 'draft']}
          </div>
          <button
            type="button"
            onClick={onOpenPayroll}
            className="text-xs text-[var(--accent)] hover:underline mt-1"
          >
            Open payroll →
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3 bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <h3 className="text-sm font-medium text-[var(--ink)] mb-3">
            Department attendance today
          </h3>
          <div className="space-y-3">
            {departments.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">
                No employees added yet. Add staff in the Employees tab to track department attendance.
              </p>
            ) : (
              departments.map((dept) => {
              const deptStaff = todayEntries.filter((x) => x.employee.dept === dept);
              const deptPresent = deptStaff.filter(
                (x) => x.entry.st === 'P' || x.entry.st === 'H'
              ).length;
              const pct = deptStaff.length ? (deptPresent / deptStaff.length) * 100 : 0;

              return (
                <div key={dept}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[var(--ink)]">{dept}</span>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {deptPresent}/{deptStaff.length}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })
            )}
          </div>
        </div>

        <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 flex flex-col items-center justify-center text-center">
          <h3 className="text-sm font-medium text-[var(--ink)]">
            My attendance {self ? `· ${self.name}` : ''}
          </h3>
          <div className="text-3xl font-semibold tabular-nums text-[var(--ink)] mt-3">
            {clock}
          </div>
          <div className="text-xs text-[var(--ink-muted)] mt-1 mb-4">
            {selfToday?.inT != null
              ? `In ${formatHoursMinutes(selfToday.inT)}${punch?.outTime ? ` · Out ${punch.outTime}` : ''}`
              : 'Not punched in yet'}
          </div>

          {punch && !punch.outTime ? (
            <button
              type="button"
              onClick={() => onPunch('out')}
              className="px-4 py-2 rounded-md bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90"
            >
              Punch out
            </button>
          ) : punch?.outTime ? (
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--alert-success-bg)] text-[var(--alert-success-ink)]">
              Day complete
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onPunch('in')}
              className="px-4 py-2 rounded-md bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90"
            >
              Punch in
            </button>
          )}
          <p className="text-[11px] text-[var(--ink-muted)] mt-3">
            Biometric / geo-fence capture feeds this in production.
          </p>
        </div>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--rule)]">
          <h3 className="text-sm font-medium text-[var(--ink)]">Needs attention today</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--ink-muted)]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Employee</th>
                <th className="text-left px-4 py-2.5 font-medium">Department</th>
                <th className="text-left px-4 py-2.5 font-medium">Shift</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {attentionRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-4 text-xs text-[var(--ink-muted)]">
                    All clear today.
                  </td>
                </tr>
              ) : (
                attentionRows.map(({ employee, entry }) => (
                  <tr key={employee.id}>
                    <td className="px-4 py-2.5 text-[var(--ink)]">{employee.name}</td>
                    <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{employee.dept}</td>
                    <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{employee.shift}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          entry.st === 'A'
                            ? 'bg-[var(--alert-error-bg)] text-[var(--alert-error-ink)]'
                            : 'bg-[var(--alert-warn-bg)] text-[var(--alert-warn-ink)]'
                        }`}
                      >
                        {entry.st === 'A'
                          ? 'Absent'
                          : `Late ${entry.inT != null ? formatHoursMinutes(entry.inT) : ''}`}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

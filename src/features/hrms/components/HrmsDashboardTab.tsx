import { useEffect, useState } from 'react';
import { getTodayDateKey, PAYROLL_STATUS_LABELS } from '../data/hrmsConfig';
import type {
  AttendanceStatus,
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
  currentUserId?: string;
  onPunch: (action: 'in' | 'out') => void;
  onOpenPayroll: () => void;
  onOpenAttendance: () => void;
  onCycleAttendance: (empId: string, dateStr: string) => void;
}

const STATUS_BADGE: Record<AttendanceStatus, { label: string; cls: string }> = {
  P: { label: 'Present', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  H: { label: 'Half day', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  L: { label: 'On leave', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  A: { label: 'Absent', cls: 'bg-[var(--alert-error-bg)] text-[var(--alert-error-ink)]' },
  WO: { label: 'Weekly off', cls: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]' },
  HO: { label: 'Holiday', cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300' },
  F: { label: 'Pending', cls: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]' },
};

export function HrmsDashboardTab({
  employees,
  leaves,
  overrides,
  payMonth,
  payrollStatuses,
  punch,
  currentUserId,
  onPunch,
  onOpenPayroll,
  onOpenAttendance,
  onCycleAttendance,
}: HrmsDashboardTabProps) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('en-US', { hour12: false })
  );
  const [rosterFilter, setRosterFilter] = useState<'all' | 'attention'>('all');

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString('en-US', { hour12: false }));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayKey = getTodayDateKey();
  const isTodayLocked = (payrollStatuses[todayKey.slice(0, 7)] ?? 'draft') !== 'draft';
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
  const self = currentUserId
    ? employees.find((e) => e.userId === currentUserId)
    : undefined;
  const selfToday = self ? getAttendanceRecord(self, todayKey, overrides) : null;
  const attentionRows = todayEntries.filter(
    (item) => item.entry.st === 'A' || item.entry.late
  );
  const visibleRows = rosterFilter === 'attention' ? attentionRows : todayEntries;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4">
          <div className="text-xs text-[var(--ink-muted)]">Present today</div>
          <div className="text-2xl font-semibold mt-1 tabular-nums text-[var(--ink)]">
            {presentCount}/{employees.length}
          </div>
          <div className="flex items-center justify-between gap-2 mt-1">
            <span className="text-xs text-[var(--ink-secondary)]">
              {lateCount} late arrivals
            </span>
            <button
              type="button"
              onClick={onOpenAttendance}
              className="text-xs text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              Manage →
            </button>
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
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-medium text-[var(--ink)]">
              Department attendance today
            </h3>
            <button
              type="button"
              onClick={onOpenAttendance}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              Open attendance sheet →
            </button>
          </div>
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
            {!self
              ? 'Account not linked to an HRMS employee profile'
              : selfToday?.inT != null
                ? `In ${formatHoursMinutes(selfToday.inT)}${punch?.outTime ? ` · Out ${punch.outTime}` : ''}`
                : 'Not punched in yet'}
          </div>

          {!self ? (
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--surface-subtle)] text-[var(--ink-muted)]">
              Unlinked profile
            </span>
          ) : punch && !punch.outTime ? (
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

      {/* Full Today's Attendance Roster with Attention Filter & Quick Toggle */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--rule)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium text-[var(--ink)]">
              Today’s attendance ({todayKey})
            </h3>
            <p className="text-[11px] text-[var(--ink-muted)]">
              {attentionRows.length === 0
                ? `All ${employees.length} staff accounted for.`
                : `${attentionRows.length} staff need attention (absent or late).`}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRosterFilter('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                rosterFilter === 'all'
                  ? 'bg-[var(--accent)] text-white'
                  : 'border border-[var(--rule)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
              }`}
            >
              All ({todayEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setRosterFilter('attention')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                rosterFilter === 'attention'
                  ? 'bg-[var(--accent)] text-white'
                  : 'border border-[var(--rule)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
              }`}
            >
              Needs attention ({attentionRows.length})
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--ink-muted)]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Employee</th>
                <th className="text-left px-4 py-2.5 font-medium">Department</th>
                <th className="text-left px-4 py-2.5 font-medium">Shift</th>
                <th className="text-left px-4 py-2.5 font-medium">In / Out</th>
                <th className="text-left px-4 py-2.5 font-medium">Hours</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-right px-4 py-2.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-4 text-xs text-[var(--ink-muted)]">
                    {rosterFilter === 'attention'
                      ? 'All clear today.'
                      : 'No employees added yet.'}
                  </td>
                </tr>
              ) : (
                visibleRows.map(({ employee, entry }) => {
                  const badge = STATUS_BADGE[entry.st];
                  const editable = 'PHLA'.includes(entry.st) && !isTodayLocked;
                  const timeText =
                    entry.inT != null
                      ? `${formatHoursMinutes(entry.inT)}${entry.out != null ? ` – ${formatHoursMinutes(entry.out)}` : ' – —'}`
                      : '—';
                  const hrsText =
                    entry.hrs != null && Number.isFinite(entry.hrs)
                      ? `${entry.hrs.toFixed(1)}h`
                      : '—';

                  return (
                    <tr key={employee.id} className="hover:bg-[var(--surface-hover)]/40">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[var(--ink)]">{employee.name}</div>
                        <div className="text-[11px] font-mono text-[var(--ink-muted)]">
                          {employee.id}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{employee.dept}</td>
                      <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{employee.shift}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                        {timeText}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-[var(--ink-secondary)] tabular-nums">
                        {hrsText}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${badge.cls}`}>
                          {entry.late ? `Late (${entry.inT != null ? formatHoursMinutes(entry.inT) : ''})` : badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={!editable}
                          onClick={() => onCycleAttendance(employee.id, todayKey)}
                          className="px-2 py-1 rounded border border-[var(--rule)] bg-[var(--canvas)] hover:bg-[var(--surface-hover)] text-[11px] font-medium text-[var(--ink)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          title={editable ? 'Cycle status P → H → L → A' : isTodayLocked ? 'Payroll locked' : 'Read-only'}
                        >
                          Cycle
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

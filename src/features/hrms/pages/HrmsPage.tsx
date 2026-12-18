import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../../shared/api/apiClient';
import { PageHeader } from '../../../shared/ui/Primitives';
import { HrmsAttendanceTab } from '../components/HrmsAttendanceTab';
import { HrmsDashboardTab } from '../components/HrmsDashboardTab';
import { HrmsEmployeesTab } from '../components/HrmsEmployeesTab';
import { HrmsLeaveTab } from '../components/HrmsLeaveTab';
import {
  DEFAULT_SALARY_CONFIG,
  getRecentMonths,
  getTodayDateKey,
} from '../data/hrmsConfig';
import type {
  AttendanceStatus,
  HrmsEmployee,
  HrmsLeaveRequest,
  HrmsTab,
  PayrollStatus,
  PunchState,
} from '../types/hrms.types';
import {
  getAttendanceRecord,
  type AttendanceOverrides,
} from '../utils/hrmsEngine';
import { dayOfWeek } from '../utils/hrmsFormatters';

const STORAGE_KEY = 'smarterhealth_hrms_state_v1';

interface StoredHrmsState {
  leaves: HrmsLeaveRequest[];
  overrides: AttendanceOverrides;
  payrollStatuses: Record<string, PayrollStatus>;
  punch: { date: string; state: PunchState } | null;
}

function loadStoredState(): StoredHrmsState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredHrmsState>;
      return {
        leaves: parsed.leaves ?? [],
        overrides: parsed.overrides ?? {},
        payrollStatuses: parsed.payrollStatuses ?? {},
        punch: parsed.punch ?? null,
      };
    }
  } catch {
    // Ignore storage read errors
  }

  return {
    leaves: [],
    overrides: {},
    payrollStatuses: {},
    punch: null,
  };
}

const TABS: Array<{ id: HrmsTab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'leave', label: 'Leave requests' },
  { id: 'employees', label: 'Employees' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'payroll', label: 'Payroll' },
  { id: 'setup', label: 'Salary setup' },
];

export function HrmsPage() {
  const [initial] = useState<StoredHrmsState>(loadStoredState);
  const todayKey = getTodayDateKey();
  const recentMonths = getRecentMonths(3);
  const payMonth = recentMonths[recentMonths.length - 1];
  const payrollStatuses = initial.payrollStatuses;
  const salaryConfig = DEFAULT_SALARY_CONFIG;

  const [activeTab, setActiveTab] = useState<HrmsTab>('dashboard');
  const [employees, setEmployees] = useState<HrmsEmployee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [leaves, setLeaves] = useState<HrmsLeaveRequest[]>(initial.leaves);
  const [overrides, setOverrides] = useState<AttendanceOverrides>(initial.overrides);
  const [punch, setPunch] = useState<PunchState | null>(
    initial.punch?.date === todayKey ? initial.punch.state : null
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoadingEmployees(true);
    apiClient
      .getHrmsEmployees(controller.signal)
      .then((rows) => {
        setEmployees(
          rows.map((r) => ({
            id: r.employeeCode,
            employeeId: r.employeeId,
            userId: r.userId,
            name: r.name,
            dept: r.dept,
            role: r.role,
            shift: r.shift,
            gross: r.gross,
          }))
        );
      })
      .catch((err: unknown) => {
        if (!isAbortError(err)) {
          toast.error(err instanceof Error ? err.message : 'Failed to load staff directory.');
        }
      })
      .finally(() => {
        setLoadingEmployees(false);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    try {
      const payload: StoredHrmsState = {
        leaves,
        overrides,
        payrollStatuses,
        punch: punch ? { date: todayKey, state: punch } : null,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage write errors
    }
  }, [leaves, overrides, payrollStatuses, punch, todayKey]);

  function handlePunch(action: 'in' | 'out') {
    const now = new Date();
    const timeLabel = now.toTimeString().slice(0, 5);
    const decimalHours = now.getHours() + now.getMinutes() / 60;
    const self = employees[0];

    if (action === 'in') {
      setPunch({ inTime: timeLabel });
      if (self) {
        setOverrides((prev) => ({
          ...prev,
          [`${self.id}|${todayKey}`]: { st: 'P', inT: decimalHours, out: 18, hrs: 9 },
        }));
      }
    } else {
      setPunch((prev) =>
        prev ? { ...prev, outTime: timeLabel } : { inTime: timeLabel, outTime: timeLabel }
      );
    }

    toast.success(`Punched ${action} at ${timeLabel}`);
  }

  function handleCreateLeave(payload: Omit<HrmsLeaveRequest, 'id' | 'st'>) {
    const nextId = leaves.reduce((max, item) => Math.max(max, item.id), 0) + 1;
    setLeaves((prev) => [...prev, { id: nextId, st: 'Pending', ...payload }]);
    toast.success('Leave request submitted');
  }

  function handleLeaveDecision(leaveId: number, approved: boolean) {
    const target = leaves.find((l) => l.id === leaveId);
    if (!target) return;

    const employee = employees.find((e) => e.id === target.empId);
    setLeaves((prev) =>
      prev.map((l) =>
        l.id === leaveId ? { ...l, st: approved ? 'Approved' : 'Rejected' } : l
      )
    );

    if (approved && employee) {
      const nextOverrides: AttendanceOverrides = {};
      const start = new Date(`${target.from}T00:00:00`);
      const end = new Date(`${target.to}T00:00:00`);

      for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const keyDate = d.toLocaleDateString('sv');
        if (dayOfWeek(keyDate) !== 0) {
          nextOverrides[`${employee.id}|${keyDate}`] = {
            st: target.type === 'Unpaid' ? 'A' : 'L',
          };
        }
      }

      setOverrides((prev) => ({ ...prev, ...nextOverrides }));
    }

    toast.success(
      `Leave ${approved ? 'approved' : 'rejected'} for ${employee?.name ?? target.empId}`
    );
  }

  async function handleSaveEmployee(
    payload: Omit<HrmsEmployee, 'id' | 'employeeId' | 'userId'>,
    existingEmployee?: HrmsEmployee
  ) {
    try {
      if (existingEmployee?.employeeId) {
        const updated = await apiClient.updateHrmsEmployee(existingEmployee.employeeId, payload);
        setEmployees((prev) =>
          prev.map((e) =>
            e.employeeId === updated.employeeId
              ? {
                  id: updated.employeeCode,
                  employeeId: updated.employeeId,
                  userId: updated.userId,
                  name: updated.name,
                  dept: updated.dept,
                  role: updated.role,
                  shift: updated.shift,
                  gross: updated.gross,
                }
              : e
          )
        );
        toast.success('Employee updated');
        return;
      }

      const created = await apiClient.createHrmsEmployee(payload);
      setEmployees((prev) => [
        ...prev,
        {
          id: created.employeeCode,
          employeeId: created.employeeId,
          userId: created.userId,
          name: created.name,
          dept: created.dept,
          role: created.role,
          shift: created.shift,
          gross: created.gross,
        },
      ]);
      toast.success('Employee added');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save employee.');
      throw err;
    }
  }

  function handleCycleAttendance(empId: string, dateStr: string) {
    const month = dateStr.slice(0, 7);
    if ((payrollStatuses[month] ?? 'draft') !== 'draft') {
      toast.error('Attendance is locked — unlock payroll to edit');
      return;
    }

    const employee = employees.find((e) => e.id === empId);
    if (!employee) return;

    const current = getAttendanceRecord(employee, dateStr, overrides).st;
    const nextMap: Record<string, AttendanceStatus> = { P: 'H', H: 'L', L: 'A', A: 'P' };
    const next = nextMap[current] ?? 'P';

    setOverrides((prev) => ({ ...prev, [`${empId}|${dateStr}`]: { st: next } }));
    toast.success(`${employee.name} · ${dateStr} → ${next}`);
  }

  function handleImportOverrides(records: AttendanceOverrides) {
    setOverrides((prev) => ({ ...prev, ...records }));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="WORKFORCE · HRMS"
        title="Staff Attendance & Payroll"
        subtitle="Manage daily hospital attendance, leave approvals, and staff salary structures."
      />

      <div className="flex flex-wrap gap-2 border-b border-[var(--rule)] pb-3">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--surface)] border border-[var(--rule)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'dashboard' && (
        <HrmsDashboardTab
          employees={employees}
          leaves={leaves}
          overrides={overrides}
          payMonth={payMonth}
          payrollStatuses={payrollStatuses}
          punch={punch}
          onPunch={handlePunch}
          onOpenPayroll={() => setActiveTab('payroll')}
        />
      )}

      {activeTab === 'leave' && (
        <HrmsLeaveTab
          employees={employees}
          leaves={leaves}
          onCreateLeave={handleCreateLeave}
          onDecision={handleLeaveDecision}
        />
      )}

      {activeTab === 'employees' && (
        <HrmsEmployeesTab
          employees={employees}
          loading={loadingEmployees}
          salaryConfig={salaryConfig}
          onSaveEmployee={handleSaveEmployee}
        />
      )}

      {activeTab === 'attendance' && (
        <HrmsAttendanceTab
          employees={employees}
          overrides={overrides}
          payrollStatuses={payrollStatuses}
          salaryConfig={salaryConfig}
          onCycleAttendance={handleCycleAttendance}
          onImportOverrides={handleImportOverrides}
        />
      )}

      {(activeTab === 'payroll' || activeTab === 'setup') && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 text-sm text-[var(--ink-secondary)]">
          This section is queued for the next increment. Use Dashboard, Leave requests, Employees,
          or Attendance in the meantime.
        </div>
      )}
    </div>
  );
}

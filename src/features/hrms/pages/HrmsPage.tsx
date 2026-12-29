import { useEffect, useMemo, useState } from 'react';
import { useDataChanged } from '../../../shared/utils/dataEvents';
import { toast } from 'sonner';
import { apiClient, isAbortError } from '../../../shared/api/apiClient';
import { PageHeader } from '../../../shared/ui/Primitives';
import { useAuth } from '../../auth/AuthContext';
import { HrmsAttendanceTab } from '../components/HrmsAttendanceTab';
import { HrmsBulkDataModal } from '../components/HrmsBulkDataModal';
import { HrmsDashboardTab } from '../components/HrmsDashboardTab';
import { HrmsEmployeesTab } from '../components/HrmsEmployeesTab';
import { HrmsLeaveTab } from '../components/HrmsLeaveTab';
import { HrmsPayrollTab } from '../components/HrmsPayrollTab';
import { HrmsSalarySetupTab } from '../components/HrmsSalarySetupTab';
import {
  DEFAULT_SALARY_CONFIG,
  getRecentMonths,
  getTodayDateKey,
} from '../data/hrmsConfig';
import type {
  AttendanceStatus,
  CustomSalaryComponent,
  HrmsEmployee,
  HrmsLeaveRequest,
  HrmsTab,
  PayrollStatus,
  PunchState,
  SalaryConfig,
} from '../types/hrms.types';
import {
  getAttendanceRecord,
  type AttendanceOverrides,
} from '../utils/hrmsEngine';
import { dayOfWeek, formatHoursMinutes } from '../utils/hrmsFormatters';

// Only salary rule-config UI settings are stored in localStorage because they do not have SQL tables yet.
// Employees, attendance overrides, leaves, payroll statuses, and today's punch state are persisted in SQL Server.
const CONFIG_STORAGE_KEY = 'smarterhealth_hrms_config_v1';

interface StoredHrmsConfig {
  salaryConfig: SalaryConfig;
  customComponents: CustomSalaryComponent[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readFiniteNumber(
  source: Record<string, unknown>,
  key: keyof SalaryConfig,
  fallback: number,
  max?: number
): number {
  const raw = source[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return fallback;
  if (max !== undefined && raw > max) return fallback;
  return raw;
}

function readBoolean(
  source: Record<string, unknown>,
  key: keyof SalaryConfig,
  fallback: boolean
): boolean {
  const raw = source[key];
  return typeof raw === 'boolean' ? raw : fallback;
}

function parseSalaryConfig(raw: unknown): SalaryConfig {
  if (!isPlainObject(raw)) return DEFAULT_SALARY_CONFIG;
  const d = DEFAULT_SALARY_CONFIG;
  return {
    basic: readFiniteNumber(raw, 'basic', d.basic, 100),
    hra: readFiniteNumber(raw, 'hra', d.hra, 100),
    otAfter: readFiniteNumber(raw, 'otAfter', d.otAfter),
    otMult: readFiniteNumber(raw, 'otMult', d.otMult),
    night: readFiniteNumber(raw, 'night', d.night),
    pfOn: readBoolean(raw, 'pfOn', d.pfOn),
    pf: readFiniteNumber(raw, 'pf', d.pf, 100),
    pfCap: readFiniteNumber(raw, 'pfCap', d.pfCap),
    esiOn: readBoolean(raw, 'esiOn', d.esiOn),
    esi: readFiniteNumber(raw, 'esi', d.esi, 100),
    esiLimit: readFiniteNumber(raw, 'esiLimit', d.esiLimit),
    ptOn: readBoolean(raw, 'ptOn', d.ptOn),
    pt: readFiniteNumber(raw, 'pt', d.pt),
    ptMin: readFiniteNumber(raw, 'ptMin', d.ptMin),
    tdsOn: readBoolean(raw, 'tdsOn', d.tdsOn),
    std: readFiniteNumber(raw, 'std', d.std),
    cess: readFiniteNumber(raw, 'cess', d.cess, 100),
  };
}

function parseCustomComponents(raw: unknown): CustomSalaryComponent[] {
  if (!Array.isArray(raw)) return [];
  const valid: CustomSalaryComponent[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const type = item.type === 'E' || item.type === 'D' ? item.type : null;
    const mode = item.mode === 'fix' || item.mode === 'pct' ? item.mode : null;
    const val = typeof item.val === 'number' && Number.isFinite(item.val) && item.val >= 0 ? item.val : null;
    if (name && type && mode && val !== null) {
      valid.push({ name, type, mode, val });
    }
  }
  return valid;
}

function loadStoredConfig(): StoredHrmsConfig {
  try {
    if (typeof window === 'undefined') {
      return { salaryConfig: DEFAULT_SALARY_CONFIG, customComponents: [] };
    }
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      return { salaryConfig: DEFAULT_SALARY_CONFIG, customComponents: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      return { salaryConfig: DEFAULT_SALARY_CONFIG, customComponents: [] };
    }
    return {
      salaryConfig: parseSalaryConfig(parsed.salaryConfig),
      customComponents: parseCustomComponents(parsed.customComponents),
    };
  } catch {
    return { salaryConfig: DEFAULT_SALARY_CONFIG, customComponents: [] };
  }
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
  const { user } = useAuth();
  const [initialConfig] = useState<StoredHrmsConfig>(loadStoredConfig);
  const todayKey = getTodayDateKey();
  const recentMonths = getRecentMonths(3);
  const [payMonth, setPayMonth] = useState<string>(recentMonths[recentMonths.length - 1]);
  const [payrollStatuses, setPayrollStatuses] = useState<Record<string, PayrollStatus>>({});
  const [salaryConfig, setSalaryConfig] = useState<SalaryConfig>(initialConfig.salaryConfig);
  const [customComponents, setCustomComponents] = useState<CustomSalaryComponent[]>(
    initialConfig.customComponents
  );
  const [bulkOpen, setBulkOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<HrmsTab>('dashboard');
  const [employees, setEmployees] = useState<HrmsEmployee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [hrmsReloadTick, setHrmsReloadTick] = useState(0);

  useDataChanged(['hrms'], () => {
    setHrmsReloadTick((tick) => tick + 1);
  });
  const [leaves, setLeaves] = useState<HrmsLeaveRequest[]>([]);
  const [overrides, setOverrides] = useState<AttendanceOverrides>({});

  const punch = useMemo<PunchState | null>(() => {
    const self = user?.userId ? employees.find((e) => e.userId === user.userId) : undefined;
    if (!self) return null;
    const todayRecord = overrides[`${self.id}|${todayKey}`];
    if (!todayRecord || todayRecord.inT == null) return null;
    return {
      inTime: formatHoursMinutes(todayRecord.inT),
      ...(todayRecord.out != null ? { outTime: formatHoursMinutes(todayRecord.out) } : {}),
    };
  }, [employees, overrides, todayKey, user?.userId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingEmployees(true);

    Promise.all([
      apiClient.getHrmsEmployees(controller.signal),
      apiClient.getHrmsAttendance(undefined, controller.signal),
      apiClient.getHrmsLeaves(controller.signal),
      apiClient.getHrmsPayrollStatuses(controller.signal),
    ])
      .then(([employeeRows, attendanceRows, leaveRows, statusMap]) => {
        setEmployees(
          employeeRows.map((r) => ({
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

        const nextOverrides: AttendanceOverrides = {};
        for (const row of attendanceRows) {
          nextOverrides[`${row.employeeCode}|${row.date}`] = {
            st: row.st,
            inT: row.inT,
            out: row.out,
            hrs: row.hrs,
            late: row.late,
            manual: row.manual,
          };
        }
        setOverrides(nextOverrides);
        setLeaves(leaveRows);
        setPayrollStatuses(statusMap);
      })
      .catch((err: unknown) => {
        if (!isAbortError(err)) {
          toast.error(err instanceof Error ? err.message : 'Failed to load HRMS data.');
        }
      })
      .finally(() => {
        setLoadingEmployees(false);
      });

    return () => controller.abort();
  }, [hrmsReloadTick]);

  useEffect(() => {
    try {
      const payload: StoredHrmsConfig = {
        salaryConfig,
        customComponents,
      };
      window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage write errors
    }
  }, [salaryConfig, customComponents]);

  async function handlePunch(action: 'in' | 'out') {
    const self = user?.userId ? employees.find((e) => e.userId === user.userId) : undefined;
    if (!self) {
      toast.error('Your account is not linked to an HRMS employee profile.');
      return;
    }

    const now = new Date();
    const timeLabel = now.toTimeString().slice(0, 5);
    const decimalHours = now.getHours() + now.getMinutes() / 60;
    const existing = overrides[`${self.id}|${todayKey}`];

    try {
      if (action === 'in') {
        const saved = await apiClient.upsertHrmsAttendance({
          employeeCode: self.id,
          date: todayKey,
          st: 'P',
          inT: decimalHours,
          out: null,
          hrs: 0,
        });
        setOverrides((prev) => ({
          ...prev,
          [`${saved.employeeCode}|${saved.date}`]: {
            st: saved.st,
            inT: saved.inT,
            out: saved.out,
            hrs: saved.hrs,
            late: saved.late,
            manual: saved.manual,
          },
        }));
      } else {
        const inDecimal = existing?.inT ?? decimalHours;
        const hrs = Math.max(0, Math.round((decimalHours - inDecimal) * 100) / 100);
        const saved = await apiClient.upsertHrmsAttendance({
          employeeCode: self.id,
          date: todayKey,
          st: 'P',
          inT: inDecimal,
          out: decimalHours,
          hrs,
        });
        setOverrides((prev) => ({
          ...prev,
          [`${saved.employeeCode}|${saved.date}`]: {
            st: saved.st,
            inT: saved.inT,
            out: saved.out,
            hrs: saved.hrs,
            late: saved.late,
            manual: saved.manual,
          },
        }));
      }

      toast.success(`Punched ${action} at ${timeLabel}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : `Failed to punch ${action}.`);
    }
  }

  async function handleCreateLeave(payload: Omit<HrmsLeaveRequest, 'id' | 'st'>) {
    try {
      const created = await apiClient.createHrmsLeave(payload);
      setLeaves((prev) => [...prev, created]);
      toast.success('Leave request submitted');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit leave request.');
    }
  }

  async function handleLeaveDecision(leaveId: number, approved: boolean) {
    const target = leaves.find((l) => l.id === leaveId);
    if (!target) return;

    const employee = employees.find((e) => e.id === target.empId);
    try {
      const updated = await apiClient.decideHrmsLeave(leaveId, approved);
      setLeaves((prev) => prev.map((l) => (l.id === leaveId ? updated : l)));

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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update leave request.');
    }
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

  async function handleCycleAttendance(empId: string, dateStr: string) {
    const month = dateStr.slice(0, 7);
    if ((payrollStatuses[month] ?? 'draft') !== 'draft') {
      toast.error('Attendance is locked — unlock payroll to edit');
      return;
    }

    const employee = employees.find((e) => e.id === empId);
    if (!employee) return;

    const current = getAttendanceRecord(employee, dateStr, overrides).st;
    const nextMap: Record<string, Exclude<AttendanceStatus, 'F'>> = {
      P: 'H',
      H: 'L',
      L: 'A',
      A: 'P',
    };
    const next: Exclude<AttendanceStatus, 'F'> = nextMap[current] ?? 'P';

    try {
      const saved = await apiClient.upsertHrmsAttendance({
        employeeCode: empId,
        date: dateStr,
        st: next,
      });
      setOverrides((prev) => ({
        ...prev,
        [`${saved.employeeCode}|${saved.date}`]: {
          st: saved.st,
          inT: saved.inT,
          out: saved.out,
          hrs: saved.hrs,
          late: saved.late,
          manual: saved.manual,
        },
      }));
      toast.success(`${employee.name} · ${dateStr} → ${saved.st}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update attendance.');
    }
  }

  async function handleImportOverrides(records: AttendanceOverrides) {
    const payload = Object.entries(records)
      .filter((entry): entry is [string, AttendanceOverrides[string] & { st: Exclude<AttendanceStatus, 'F'> }] =>
        entry[1].st !== 'F'
      )
      .map(([key, entry]) => {
        const [employeeCode, date] = key.split('|');
        return {
          employeeCode,
          date,
          st: entry.st,
          inT: entry.inT,
          out: entry.out,
          hrs: entry.hrs,
          late: entry.late,
        };
      });
    if (payload.length === 0) return;

    try {
      const savedRows = await apiClient.bulkUpsertHrmsAttendance(payload);
      const nextOverrides: AttendanceOverrides = {};
      for (const row of savedRows) {
        nextOverrides[`${row.employeeCode}|${row.date}`] = {
          st: row.st,
          inT: row.inT,
          out: row.out,
          hrs: row.hrs,
          late: row.late,
          manual: row.manual,
        };
      }
      setOverrides((prev) => ({ ...prev, ...nextOverrides }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save attendance records.');
    }
  }

  async function handleSetPayrollStatus(month: string, status: PayrollStatus) {
    try {
      await apiClient.updateHrmsPayrollStatus(month, status);
      setPayrollStatuses((prev) => ({ ...prev, [month]: status }));
      toast.success(`Payroll status updated to ${status}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update payroll status.');
    }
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
          currentUserId={user?.userId}
          onPunch={(action) => void handlePunch(action)}
          onOpenPayroll={() => setActiveTab('payroll')}
          onOpenAttendance={() => setActiveTab('attendance')}
          onCycleAttendance={(empId, dateStr) => void handleCycleAttendance(empId, dateStr)}
        />
      )}

      {activeTab === 'leave' && (
        <HrmsLeaveTab
          employees={employees}
          leaves={leaves}
          onCreateLeave={(payload) => void handleCreateLeave(payload)}
          onDecision={(leaveId, approved) => void handleLeaveDecision(leaveId, approved)}
        />
      )}

      {activeTab === 'employees' && (
        <HrmsEmployeesTab
          employees={employees}
          loading={loadingEmployees}
          salaryConfig={salaryConfig}
          onSaveEmployee={handleSaveEmployee}
          onOpenBulkModal={() => setBulkOpen(true)}
        />
      )}

      {activeTab === 'attendance' && (
        <HrmsAttendanceTab
          employees={employees}
          overrides={overrides}
          payrollStatuses={payrollStatuses}
          salaryConfig={salaryConfig}
          onCycleAttendance={(empId, dateStr) => void handleCycleAttendance(empId, dateStr)}
          onImportOverrides={(records) => void handleImportOverrides(records)}
        />
      )}

      {activeTab === 'payroll' && (
        <HrmsPayrollTab
          employees={employees}
          months={recentMonths}
          payMonth={payMonth}
          todayKey={todayKey}
          payrollStatuses={payrollStatuses}
          salaryConfig={salaryConfig}
          customComponents={customComponents}
          overrides={overrides}
          onChangePayMonth={setPayMonth}
          onSetPayrollStatus={(m, st) => void handleSetPayrollStatus(m, st)}
        />
      )}

      {activeTab === 'setup' && (
        <HrmsSalarySetupTab
          employees={employees}
          payMonth={payMonth}
          todayKey={todayKey}
          salaryConfig={salaryConfig}
          customComponents={customComponents}
          overrides={overrides}
          onUpdateConfig={(patch) => {
            const next = { ...salaryConfig, ...patch };
            if (next.basic + next.hra > 100) {
              toast.error('Base Pay + Housing / Benefits cannot exceed 100% — differential / stipend cannot be negative.');
              return;
            }
            setSalaryConfig(next);
            toast.success('Salary rule updated');
          }}
          onResetConfig={() => {
            setSalaryConfig(DEFAULT_SALARY_CONFIG);
            toast.success('Reset to defaults');
          }}
          onAddCustomComponent={(comp) => {
            const name = comp.name.trim();
            if (!name || name.length > 80) {
              toast.error('Component name must be between 1 and 80 characters.');
              return;
            }
            if (customComponents.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
              toast.error(`A component named "${name}" already exists.`);
              return;
            }
            if (!Number.isFinite(comp.val) || comp.val <= 0) {
              toast.error('Component value must be a positive number.');
              return;
            }
            if (comp.mode === 'pct' && comp.val > 100) {
              toast.error('Percentage component value cannot exceed 100%.');
              return;
            }
            if (comp.mode === 'fix' && comp.val > 10_000_000) {
              toast.error('Fixed component value cannot exceed $10,000,000.');
              return;
            }
            setCustomComponents((prev) => [...prev, { ...comp, name }]);
            toast.success('Component added – now on every payslip');
          }}
          onRemoveCustomComponent={(idx) => {
            setCustomComponents((prev) => prev.filter((_, i) => i !== idx));
          }}
        />
      )}

      <HrmsBulkDataModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        employees={employees}
        payMonth={payMonth}
        todayKey={todayKey}
        overrides={overrides}
        salaryConfig={salaryConfig}
        customComponents={customComponents}
        onImported={(created) => setEmployees((prev) => [...prev, ...created])}
      />
    </div>
  );
}

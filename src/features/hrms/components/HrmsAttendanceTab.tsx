import { useMemo, useRef, useState } from 'react';
import { CheckCheck, Download, FileText, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { escapeCsvCell } from '../../../shared/utils/csvExport';
import { getRecentMonths, getTodayDateKey, HRMS_DEPARTMENTS } from '../data/hrmsConfig';
import type {
  AttendanceStatus,
  HrmsEmployee,
  PayrollStatus,
  SalaryConfig,
} from '../types/hrms.types';
import {
  getAttendanceRecord,
  getMonthlyAttendanceSummary,
  type AttendanceOverrides,
} from '../utils/hrmsEngine';
import {
  dateKey,
  dayOfWeek,
  daysInMonth,
  formatHoursMinutes,
  formatMonthLabel,
} from '../utils/hrmsFormatters';

interface HrmsAttendanceTabProps {
  employees: HrmsEmployee[];
  overrides: AttendanceOverrides;
  payrollStatuses: Record<string, PayrollStatus>;
  salaryConfig: SalaryConfig;
  onCycleAttendance: (empId: string, dateStr: string) => void;
  onImportOverrides: (records: AttendanceOverrides) => void;
}

interface ParsedRow {
  line: number;
  id: string;
  name: string;
  dateStr: string;
  status: AttendanceStatus | string;
  error: string;
}

const STATUS_MAP: Record<string, AttendanceStatus> = {
  p: 'P',
  present: 'P',
  a: 'A',
  absent: 'A',
  h: 'H',
  half: 'H',
  'half day': 'H',
  halfday: 'H',
  l: 'L',
  leave: 'L',
  'paid leave': 'L',
  pl: 'L',
  cl: 'L',
  sl: 'L',
  el: 'L',
};

const STATUS_BADGE_CLASSES: Record<AttendanceStatus, string> = {
  P: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  A: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  H: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  L: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  WO: 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
  HO: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  F: 'text-[var(--ink-muted)]/50',
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function normalizeDate(value: string): string | null {
  const trimmed = value.trim();
  const iso = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return null;
}

function isValidMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function HrmsAttendanceTab({
  employees,
  overrides,
  payrollStatuses,
  salaryConfig,
  onCycleAttendance,
  onImportOverrides,
}: HrmsAttendanceTabProps) {
  const months = getRecentMonths(3);
  const todayKey = getTodayDateKey();

  const [month, setMonth] = useState(months[months.length - 1]);
  const [deptFilter, setDeptFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [bulkDate, setBulkDate] = useState(todayKey);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [uploadPreview, setUploadPreview] = useState<{
    fileName: string;
    rows: ParsedRow[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isLocked = (payrollStatuses[month] ?? 'draft') !== 'draft';
  const totalDays = daysInMonth(month);
  const days = Array.from({ length: totalDays }, (_, i) => i + 1);

  const availableDepartments = useMemo(() => {
    const merged = new Set<string>(HRMS_DEPARTMENTS);
    for (const emp of employees) {
      if (emp.dept?.trim()) merged.add(emp.dept.trim());
    }
    return Array.from(merged);
  }, [employees]);

  const filteredEmployees = employees.filter((e) => {
    const matchesDept = deptFilter === 'All' || e.dept === deptFilter;
    const q = query.trim().toLowerCase();
    const matchesQuery = !q || `${e.name} ${e.id} ${e.dept} ${e.role}`.toLowerCase().includes(q);
    return matchesDept && matchesQuery;
  });

  const monthlyStats = useMemo(() => {
    let p = 0;
    let h = 0;
    let l = 0;
    let a = 0;
    let ot = 0;
    for (const emp of filteredEmployees) {
      const s = getMonthlyAttendanceSummary(emp, month, overrides, salaryConfig.otAfter);
      p += s.P;
      h += s.H;
      l += s.L;
      a += s.A;
      ot += s.ot;
    }
    const totalWorkedUnits = p + h + l + a;
    const rate = totalWorkedUnits > 0 ? ((p + h * 0.5) / totalWorkedUnits) * 100 : 0;
    return { p, h, l, a, ot: Number(ot.toFixed(1)), rate: Number(rate.toFixed(1)) };
  }, [filteredEmployees, month, overrides, salaryConfig.otAfter]);

  const bulkDateMonth = bulkDate.slice(0, 7);
  const bulkDateError = !isValidMonthKey(bulkDateMonth)
    ? 'Pick a valid date.'
    : bulkDate > todayKey
      ? 'Cannot mark future dates.'
      : dayOfWeek(bulkDate) === 0
        ? 'Sunday is a weekly off.'
        : (payrollStatuses[bulkDateMonth] ?? 'draft') !== 'draft'
          ? 'That month is locked for payroll.'
          : null;

  function handleBulkMarkDate(status: AttendanceStatus) {
    if (bulkDateError) {
      toast.error(bulkDateError);
      return;
    }
    if (filteredEmployees.length === 0) {
      toast.error('No employees match the current filter.');
      return;
    }
    const batch: AttendanceOverrides = {};
    for (const emp of filteredEmployees) {
      batch[`${emp.id}|${bulkDate}`] = { st: status, manual: true };
    }
    onImportOverrides(batch);
    toast.success(
      `Marked ${filteredEmployees.length} employee${filteredEmployees.length === 1 ? '' : 's'} as ${status} for ${bulkDate}.`
    );
  }

  function handleExportCsv() {
    if (filteredEmployees.length === 0) {
      toast.error('No attendance rows to export.');
      return;
    }
    const header = [
      'Employee Code',
      'Name',
      'Department',
      'Shift',
      ...days.map((d) => dateKey(month, d)),
      'Present',
      'Half Day',
      'Leave',
      'Absent',
      'Unpaid Days',
      'OT Hours',
    ];
    const rows = filteredEmployees.map((emp) => {
      const s = getMonthlyAttendanceSummary(emp, month, overrides, salaryConfig.otAfter);
      const dayCells = days.map((d) => {
        const entry = getAttendanceRecord(emp, dateKey(month, d), overrides);
        return entry.st === 'F' ? '' : entry.st;
      });
      return [emp.id, emp.name, emp.dept, emp.shift, ...dayCells, s.P, s.H, s.L, s.A, s.lop, s.ot];
    });
    const csv = `\uFEFF${[header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-${month}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Exported attendance-${month}.csv`);
  }

  async function handleExportPdf() {
    if (filteredEmployees.length === 0 || exportingPdf) {
      if (filteredEmployees.length === 0) toast.error('No attendance rows to export.');
      return;
    }
    setExportingPdf(true);
    try {
      const { exportBulkDatasetPdf } = await import('../../ai/utils/aiExporters');
      const rows = filteredEmployees.map((emp) => {
        const s = getMonthlyAttendanceSummary(emp, month, overrides, salaryConfig.otAfter);
        return [
          emp.id,
          emp.name,
          emp.dept,
          emp.shift,
          String(s.P),
          String(s.H),
          String(s.L),
          String(s.A),
          String(s.ot),
        ];
      });
      const filename = exportBulkDatasetPdf({
        dataset: `Attendance ${formatMonthLabel(month)}`,
        exportedAtUtc: new Date().toISOString(),
        role: 'HRMS Manager',
        rowCount: rows.length,
        columns: [
          'employeeCode',
          'name',
          'department',
          'shift',
          'present',
          'halfDay',
          'leave',
          'absent',
          'overtimeHours',
        ],
        rows,
      });
      toast.success(`Downloaded ${filename}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to export attendance PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  function downloadTemplate() {
    const rows: string[][] = [['Emp ID', 'Date', 'Status']];
    if (employees.length > 0) {
      rows.push([employees[0].id, dateKey(month, 2), 'P']);
      if (employees[1]) {
        rows.push([employees[1].id, dateKey(month, 3), 'L']);
      }
    } else {
      rows.push(['E101', dateKey(month, 2), 'P']);
    }

    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-template-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const rawRows = text
        .split(/\r?\n/)
        .map((line, idx) => ({
          line: idx + 1,
          cells: line.split(',').map((cell) => cell.trim()),
        }))
        .filter((row) => row.cells.some((cell) => cell !== ''));

      if (rawRows.length < 2) {
        toast.error('CSV file is empty or missing data rows.');
        return;
      }

      const headers = rawRows[0].cells.map((h) => h.toLowerCase());
      const idIdx = headers.findIndex((h) => /^(emp(loyee)?\s*_?id|id|code)$/.test(h));
      const dateIdx = headers.indexOf('date');
      const statusIdx = headers.findIndex((h) => h === 'status' || h === 'attendance');

      const parsed: ParsedRow[] = [];
      const pushRow = (
        rawId: string,
        rawDate: string,
        normDate: string | null,
        rawStatus: string,
        line: number,
        malformedError?: string
      ) => {
        const trimmedId = rawId.trim();
        const trimmedDate = rawDate.trim();
        const trimmedStatus = rawStatus.trim();
        const emp = trimmedId
          ? employees.find((e) => e.id.toLowerCase() === trimmedId.toLowerCase())
          : undefined;
        const mapped = STATUS_MAP[trimmedStatus.toLowerCase()];
        const monthKey = normDate ? normDate.slice(0, 7) : '';
        let error = '';

        if (malformedError) error = malformedError;
        else if (!trimmedId) error = 'Missing employee ID';
        else if (!emp) error = 'Unknown employee ID';
        else if (!trimmedDate) error = 'Missing date';
        else if (!normDate || !isValidMonthKey(monthKey)) error = 'Invalid calendar date';
        else if (!trimmedStatus) error = 'Missing status';
        else if (!mapped) error = 'Status must be P / A / H / L';
        else if (normDate > todayKey) error = 'Future date';
        else if ((payrollStatuses[monthKey] ?? 'draft') !== 'draft') {
          error = 'Month is locked for payroll';
        } else if (dayOfWeek(normDate) === 0) error = 'Weekly off (Sunday) — skipped';

        parsed.push({
          line,
          id: emp ? emp.id : trimmedId || '—',
          name: emp ? emp.name : '—',
          dateStr: normDate ?? (trimmedDate || '—'),
          status: mapped ?? (trimmedStatus || '—'),
          error,
        });
      };

      if (idIdx > -1 && dateIdx > -1 && statusIdx > -1) {
        const minCols = Math.max(idIdx, dateIdx, statusIdx) + 1;
        rawRows.slice(1).forEach(({ line, cells }) => {
          const rawId = cells[idIdx] ?? '';
          const rawDate = cells[dateIdx] ?? '';
          const rawStatus = cells[statusIdx] ?? '';
          const malformedError =
            cells.length < minCols ? 'Malformed CSV row (missing columns)' : undefined;
          pushRow(rawId, rawDate, normalizeDate(rawDate), rawStatus, line, malformedError);
        });
      } else {
        if (!isValidMonthKey(month)) {
          toast.error('Selected month is invalid.');
          return;
        }
        rawRows.slice(1).forEach(({ line, cells }) => {
          for (let d = 1; d <= totalDays; d++) {
            const colIdx = headers.indexOf(String(d));
            if (colIdx > -1 && (cells[colIdx] ?? '').trim() !== '') {
              const ds = dateKey(month, d);
              pushRow(cells[0] ?? '', ds, normalizeDate(ds), cells[colIdx] ?? '', line);
            }
          }
        });
      }

      if (parsed.length === 0) {
        toast.error('Columns not recognized. Use Emp ID, Date, Status.');
        return;
      }

      setUploadPreview({ fileName: file.name, rows: parsed });
    };

    reader.readAsText(file);
  }

  function applyUpload() {
    if (!uploadPreview) return;
    const next: AttendanceOverrides = {};
    let count = 0;

    for (const row of uploadPreview.rows) {
      if (!row.error) {
        next[`${row.id}|${row.dateStr}`] = { st: row.status as AttendanceStatus };
        count++;
      }
    }

    onImportOverrides(next);
    setUploadPreview(null);
    toast.success(`${count} attendance record${count === 1 ? '' : 's'} imported`);
  }

  const validRows = uploadPreview?.rows.filter((r) => !r.error) ?? [];
  const invalidRows = uploadPreview?.rows.filter((r) => r.error) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs text-[var(--ink)]"
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {formatMonthLabel(m)}
            </option>
          ))}
        </select>

        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs text-[var(--ink)]"
        >
          <option value="All">All departments</option>
          {availableDepartments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search employee…"
          className="px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs text-[var(--ink)] min-w-[180px]"
        />

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {isLocked && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25">
              <Lock className="w-3 h-3" />
              Locked for payroll
            </span>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5 text-rose-500" />
            {exportingPdf ? 'Building PDF…' : 'Export PDF'}
          </button>
          <button
            type="button"
            onClick={downloadTemplate}
            className="px-2.5 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            CSV template
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-md bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90"
          >
            Upload CSV
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            hidden
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* Monthly KPI Summary + Quick Bulk Mark Utilities */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-[var(--ink-muted)]">Attendance rate</div>
          <div className="text-lg font-semibold tabular-nums text-[var(--ink)]">{monthlyStats.rate}%</div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-[var(--ink-muted)]">Present days</div>
          <div className="text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{monthlyStats.p}</div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-[var(--ink-muted)]">Half days</div>
          <div className="text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400">{monthlyStats.h}</div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-[var(--ink-muted)]">Paid leave</div>
          <div className="text-lg font-semibold tabular-nums text-sky-600 dark:text-sky-400">{monthlyStats.l}</div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-[var(--ink-muted)]">Absent days</div>
          <div className="text-lg font-semibold tabular-nums text-rose-600 dark:text-rose-400">{monthlyStats.a}</div>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg px-3 py-2.5">
          <div className="text-[11px] text-[var(--ink-muted)]">OT hours</div>
          <div className="text-lg font-semibold tabular-nums text-[var(--ink)]">{monthlyStats.ot}h</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-[var(--rule)] bg-[var(--surface)] text-xs">
        <span className="font-medium text-[var(--ink-secondary)]">Quick mark filtered staff:</span>
        <input
          type="date"
          value={bulkDate}
          max={todayKey}
          onChange={(e) => setBulkDate(e.target.value)}
          aria-label="Date for bulk attendance marking"
          className="px-2 py-1 rounded border border-[var(--rule)] bg-[var(--canvas)] text-xs text-[var(--ink)]"
        />
        <button
          type="button"
          disabled={Boolean(bulkDateError) || filteredEmployees.length === 0}
          onClick={() => handleBulkMarkDate('P')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium hover:bg-emerald-500/20 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          <CheckCheck className="w-3.5 h-3.5" />
          Mark all present
        </button>
        <button
          type="button"
          disabled={Boolean(bulkDateError) || filteredEmployees.length === 0}
          onClick={() => handleBulkMarkDate('A')}
          className="px-2.5 py-1 rounded border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-medium hover:bg-rose-500/20 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          Mark all absent
        </button>
        {bulkDateError && (
          <span className="text-[11px] text-[var(--ink-muted)]">{bulkDateError}</span>
        )}
      </div>

      {isLocked && (
        <div
          role="status"
          className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            <span className="font-semibold">{formatMonthLabel(month)} is locked for payroll.</span>{' '}
            Attendance edits are disabled until unlocked in Payroll.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)]">
        {(
          [
            ['P', 'Present'],
            ['H', 'Half day'],
            ['L', 'Paid leave'],
            ['A', 'Absent (Unpaid)'],
            ['WO', 'Weekly off'],
          ] as Array<[AttendanceStatus, string]>
        ).map(([code, label]) => (
          <span key={code} className="inline-flex items-center gap-1.5">
            <span
              className={`inline-flex items-center justify-center w-6 h-5 rounded text-[11px] font-semibold ${STATUS_BADGE_CLASSES[code]}`}
            >
              {code}
            </span>
            {label}
          </span>
        ))}
        <span className="ml-auto">Click any past/today working cell to cycle P → H → L → A</span>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-auto max-h-[65vh]">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-[var(--surface-subtle)] text-[var(--ink-muted)] sticky top-0 z-10">
            <tr>
              <th className="text-left px-3 py-2 font-medium sticky left-0 bg-[var(--surface-subtle)] min-w-[175px] z-20">
                Employee
              </th>
              {days.map((d) => {
                const ds = dateKey(month, d);
                const isSunday = dayOfWeek(ds) === 0;
                return (
                  <th
                    key={d}
                    title={ds}
                    className={`px-1 py-1.5 text-center font-medium min-w-[30px] ${
                      isSunday ? 'text-rose-600 dark:text-rose-400' : ''
                    }`}
                  >
                    <div>{d}</div>
                    <div className="text-[10px] opacity-75">{'SMTWTFS'[dayOfWeek(ds)]}</div>
                  </th>
                );
              })}
              <th className="px-2 py-2 text-center font-medium">P</th>
              <th className="px-2 py-2 text-center font-medium">L</th>
              <th className="px-2 py-2 text-center font-medium">A</th>
              <th className="px-2 py-2 text-center font-medium">Unpaid</th>
              <th className="px-2 py-2 text-center font-medium">OT h</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rule)]">
            {filteredEmployees.length === 0 ? (
              <tr>
                <td
                  colSpan={days.length + 6}
                  className="px-4 py-6 text-center text-xs text-[var(--ink-muted)]"
                >
                  {employees.length === 0
                    ? 'No employees added yet. Add staff in the Employees tab first.'
                    : 'No employees match your filter.'}
                </td>
              </tr>
            ) : (
              filteredEmployees.map((emp) => {
                const summary = getMonthlyAttendanceSummary(
                  emp,
                  month,
                  overrides,
                  salaryConfig.otAfter
                );
                return (
                  <tr key={emp.id}>
                    <td className="px-3 py-2 sticky left-0 bg-[var(--surface)] z-10 border-r border-[var(--rule)]">
                      <div className="font-medium text-[var(--ink)]">{emp.name}</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {emp.id} · {emp.dept} · {emp.shift}
                      </div>
                    </td>
                    {days.map((d) => {
                      const ds = dateKey(month, d);
                      const entry = getAttendanceRecord(emp, ds, overrides);
                      const editable = 'PHLA'.includes(entry.st) && !isLocked;
                      const tooltip =
                        entry.st === 'P' && entry.inT != null
                          ? `In ${formatHoursMinutes(entry.inT)} · Out ${formatHoursMinutes(entry.out ?? 18)} (${(entry.hrs ?? 0).toFixed(1)}h)`
                          : ds;

                      return (
                        <td key={d} className="px-0.5 py-1 text-center">
                          <button
                            type="button"
                            disabled={!editable}
                            title={tooltip}
                            onClick={() => editable && onCycleAttendance(emp.id, ds)}
                            className={`inline-flex items-center justify-center w-6 h-5 rounded text-[11px] font-semibold ${STATUS_BADGE_CLASSES[entry.st]} ${
                              editable ? 'cursor-pointer hover:ring-1 hover:ring-[var(--accent)]' : 'cursor-default'
                            }`}
                          >
                            {entry.st === 'F' ? '·' : entry.st}
                          </button>
                        </td>
                      );
                    })}
                    <td className="px-2 py-2 text-center font-semibold text-[var(--ink)]">
                      {summary.P}
                    </td>
                    <td className="px-2 py-2 text-center text-[var(--ink-secondary)]">
                      {summary.L}
                    </td>
                    <td className="px-2 py-2 text-center text-[var(--ink-secondary)]">
                      {summary.A}
                    </td>
                    <td className="px-2 py-2 text-center font-semibold text-[var(--ink)]">
                      {summary.lop}
                    </td>
                    <td className="px-2 py-2 text-center text-[var(--ink-secondary)]">
                      {summary.ot}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {uploadPreview && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 w-full max-w-xl space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[var(--ink)]">Import attendance</h3>
              <p className="text-xs text-[var(--ink-muted)]">{uploadPreview.fileName}</p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="border border-[var(--rule)] rounded-md p-3">
                <div className="text-xs text-[var(--ink-muted)]">Rows read</div>
                <div className="text-xl font-semibold text-[var(--ink)]">
                  {uploadPreview.rows.length}
                </div>
              </div>
              <div className="border border-[var(--rule)] rounded-md p-3">
                <div className="text-xs text-[var(--ink-muted)]">Ready to apply</div>
                <div className="text-xl font-semibold text-emerald-600">{validRows.length}</div>
              </div>
              <div className="border border-[var(--rule)] rounded-md p-3">
                <div className="text-xs text-[var(--ink-muted)]">Skipped</div>
                <div className="text-xl font-semibold text-rose-600">{invalidRows.length}</div>
              </div>
            </div>

            {invalidRows.length > 0 && (
              <div className="max-h-44 overflow-auto border border-[var(--rule)] rounded-md">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--surface-subtle)] text-[var(--ink-muted)]">
                    <tr>
                      <th className="text-left px-3 py-1.5">Row</th>
                      <th className="text-left px-3 py-1.5">Employee</th>
                      <th className="text-left px-3 py-1.5">Date</th>
                      <th className="text-left px-3 py-1.5">Issue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rule)]">
                    {invalidRows.slice(0, 8).map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-1.5">{r.line}</td>
                        <td className="px-3 py-1.5">
                          {r.id} {r.name}
                        </td>
                        <td className="px-3 py-1.5">{r.dateStr}</td>
                        <td className="px-3 py-1.5 text-rose-600">{r.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUploadPreview(null)}
                className="px-3 py-1.5 rounded border border-[var(--rule)] text-xs text-[var(--ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={validRows.length === 0}
                onClick={applyUpload}
                className="px-3 py-1.5 rounded bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-45"
              >
                Apply {validRows.length} records
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

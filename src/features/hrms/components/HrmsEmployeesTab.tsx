import { useState } from 'react';
import { HRMS_DEPARTMENTS, PAYROLL_COMPONENT_LABELS } from '../data/hrmsConfig';
import type { HrmsEmployee, SalaryConfig, ShiftType } from '../types/hrms.types';
import { smartTitleCase } from '../../../shared/utils/formatters';
import { formatUsd } from '../utils/hrmsFormatters';

interface HrmsEmployeesTabProps {
  employees: HrmsEmployee[];
  loading?: boolean;
  salaryConfig: SalaryConfig;
  onSaveEmployee: (
    employee: Omit<HrmsEmployee, 'id' | 'employeeId' | 'userId'>,
    existingEmployee?: HrmsEmployee
  ) => Promise<void>;
  onOpenBulkModal?: () => void;
}

const STANDARD_ROLES = ['Doctor', 'FrontDesk', 'Admin'];
const VALID_SHIFTS: readonly ShiftType[] = ['Day', 'Night'];
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 150;
const ROLE_MAX_LENGTH = 80;
const GROSS_MAX = 10_000_000;
const SEARCH_MAX_LENGTH = 100;

type EmployeeFormField = 'name' | 'role' | 'dept' | 'shift' | 'gross';
type EmployeeFormErrors = Partial<Record<EmployeeFormField, string>>;

const FILTER_CONTROL_CLASS =
  'h-9 px-3 rounded-md border border-[var(--rule-strong)] bg-[var(--surface)] text-xs text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20';

const MODAL_FIELD_CLASS =
  'w-full px-3 py-2 rounded-md border border-[var(--rule-strong)] bg-[var(--canvas)] text-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20';

const MODAL_FIELD_ERROR_CLASS =
  'border-[var(--status-denied)] focus:border-[var(--status-denied)] focus:ring-[var(--status-denied)]/20';

function getFieldClassName(hasError: boolean): string {
  return hasError ? `${MODAL_FIELD_CLASS} ${MODAL_FIELD_ERROR_CLASS}` : MODAL_FIELD_CLASS;
}

export function HrmsEmployeesTab({
  employees,
  loading = false,
  salaryConfig,
  onSaveEmployee,
  onOpenBulkModal,
}: HrmsEmployeesTabProps) {
  const [roleFilter, setRoleFilter] = useState('All');
  const [deptFilter, setDeptFilter] = useState('All');
  const [search, setSearch] = useState('');

  const [editing, setEditing] = useState<HrmsEmployee | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [dept, setDept] = useState('Nursing');
  const [shift, setShift] = useState<ShiftType>('Day');
  const [gross, setGross] = useState('6500');
  const [errors, setErrors] = useState<EmployeeFormErrors>({});

  const roleOptions = Array.from(
    new Set([...STANDARD_ROLES, ...employees.map((e) => e.role).filter(Boolean)])
  );
  const deptOptions = Array.from(
    new Set([...HRMS_DEPARTMENTS, ...employees.map((e) => e.dept).filter(Boolean)])
  );

  const normalizedSearch = typeof search === 'string' ? search.trim().toLowerCase() : '';
  const filteredEmployees = employees.filter((e) => {
    const empRole = String(e.role ?? '');
    const empDept = String(e.dept ?? '');
    const empName = String(e.name ?? '');
    const empId = String(e.id ?? '');
    const matchesRole = roleFilter === 'All' || empRole.toLowerCase() === roleFilter.toLowerCase();
    const matchesDept = deptFilter === 'All' || empDept.toLowerCase() === deptFilter.toLowerCase();
    const matchesQuery =
      !normalizedSearch ||
      `${empName} ${empId} ${empRole} ${empDept}`.toLowerCase().includes(normalizedSearch);
    return matchesRole && matchesDept && matchesQuery;
  });

  function clearFieldError(field: EmployeeFormField) {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function validateForm(): EmployeeFormErrors {
    const nextErrors: EmployeeFormErrors = {};
    const trimmedName = name.trim();
    if (!trimmedName) {
      nextErrors.name = 'Full name is required.';
    } else if (trimmedName.length < NAME_MIN_LENGTH) {
      nextErrors.name = `Full name must be at least ${NAME_MIN_LENGTH} characters.`;
    } else if (trimmedName.length > NAME_MAX_LENGTH) {
      nextErrors.name = `Full name must be ${NAME_MAX_LENGTH} characters or fewer.`;
    }

    const trimmedRole = role.trim();
    if (trimmedRole.length > ROLE_MAX_LENGTH) {
      nextErrors.role = `Category / Designation must be ${ROLE_MAX_LENGTH} characters or fewer.`;
    }

    if (!dept.trim() || !deptOptions.includes(dept)) {
      nextErrors.dept = 'Please select a valid department.';
    }

    if (!VALID_SHIFTS.includes(shift)) {
      nextErrors.shift = 'Shift must be Day or Night.';
    }

    const trimmedGross = gross.trim();
    if (!trimmedGross) {
      nextErrors.gross = 'Monthly gross salary is required.';
    } else {
      const numericGross = Number(trimmedGross);
      if (!Number.isFinite(numericGross)) {
        nextErrors.gross = 'Enter a valid number.';
      } else if (numericGross <= 0) {
        nextErrors.gross = 'Monthly gross salary must be greater than 0.';
      } else if (numericGross > GROSS_MAX) {
        nextErrors.gross = 'Monthly gross salary cannot exceed $10,000,000.';
      }
    }

    return nextErrors;
  }

  function openCreate() {
    setEditing(null);
    setCreating(true);
    setName('');
    setRole('');
    setDept('Nursing');
    setShift('Day');
    setGross('6500');
    setErrors({});
  }

  function openEdit(employee: HrmsEmployee) {
    setCreating(false);
    setEditing(employee);
    setName(employee.name);
    setRole(employee.role);
    setDept(employee.dept);
    setShift(employee.shift);
    setGross(String(employee.gross));
    setErrors({});
  }

  function closeModal() {
    setCreating(false);
    setEditing(null);
    setErrors({});
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const numericGross = Number(gross.trim());
    setErrors({});
    setSaving(true);
    try {
      await onSaveEmployee(
        {
          name: name.trim(),
          role: role.trim() || 'Staff',
          dept,
          shift,
          gross: numericGross,
        },
        editing ?? undefined
      );
      closeModal();
    } finally {
      setSaving(false);
    }
  }

  const specialPct = 100 - salaryConfig.basic - salaryConfig.hra;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by role category"
          value={roleFilter}
          onChange={(ev) => setRoleFilter(ev.target.value)}
          className={FILTER_CONTROL_CLASS}
        >
          <option value="All">All categories</option>
          {roleOptions.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by department"
          value={deptFilter}
          onChange={(ev) => setDeptFilter(ev.target.value)}
          className={FILTER_CONTROL_CLASS}
        >
          <option value="All">All departments</option>
          {deptOptions.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <input
          type="search"
          aria-label="Search staff"
          maxLength={SEARCH_MAX_LENGTH}
          value={search}
          onChange={(ev) => setSearch(ev.target.value.slice(0, SEARCH_MAX_LENGTH))}
          placeholder="Search staff…"
          className={`${FILTER_CONTROL_CLASS} min-w-[200px]`}
        />

        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-[var(--ink-secondary)]">
            {loading
              ? 'Loading staff…'
              : `Showing ${filteredEmployees.length} of ${employees.length} staff`}
          </span>
          {onOpenBulkModal && (
            <button
              type="button"
              onClick={onOpenBulkModal}
              className="h-9 px-3 rounded-md border border-[var(--rule-strong)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30"
            >
              Bulk Import / Export
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="h-9 px-3.5 rounded-md bg-[var(--accent)] text-white text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30"
          >
            + Add employee
          </button>
        </div>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--ink-muted)]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">ID</th>
                <th className="text-left px-4 py-2.5 font-medium">Name</th>
                <th className="text-left px-4 py-2.5 font-medium">Department</th>
                <th className="text-left px-4 py-2.5 font-medium">Category / Role</th>
                <th className="text-left px-4 py-2.5 font-medium">Shift</th>
                <th className="text-right px-4 py-2.5 font-medium">Monthly gross</th>
                <th className="text-right px-4 py-2.5 font-medium">
                  {PAYROLL_COMPONENT_LABELS.basic}
                </th>
                <th className="text-right px-4 py-2.5 font-medium">
                  {PAYROLL_COMPONENT_LABELS.hra}
                </th>
                <th className="text-right px-4 py-2.5 font-medium">
                  {PAYROLL_COMPONENT_LABELS.special}
                </th>
                <th className="text-right px-4 py-2.5 font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
                    {loading
                      ? 'Loading staff directory…'
                      : 'No staff members match the selected category or search.'}
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 font-mono text-xs text-[var(--ink-muted)]">
                      {e.id}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[var(--ink)]">
                      <div>{e.name}</div>
                      {e.userId && (
                        <div className="text-[11px] text-[var(--ink-muted)]">Portal account</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{e.dept}</td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded-full text-xs bg-[var(--surface-subtle)] text-[var(--ink-secondary)]">
                        {e.role}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{e.shift}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink)]">
                      {formatUsd(e.gross)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd((e.gross * salaryConfig.basic) / 100)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd((e.gross * salaryConfig.hra) / 100)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                      {formatUsd((e.gross * specialPct) / 100)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(e)}
                        className="px-2.5 py-1 rounded-md border border-[var(--rule-strong)] text-xs text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30"
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {(creating || editing) && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            noValidate
            onSubmit={(ev) => void handleSubmit(ev)}
            className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 w-full max-w-lg space-y-4"
          >
            <h3 className="text-base font-semibold text-[var(--ink)]">
              {editing ? `Edit employee · ${editing.id}` : 'Add employee'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Full name</span>
                <input
                  value={name}
                  maxLength={NAME_MAX_LENGTH}
                  aria-invalid={Boolean(errors.name)}
                  onChange={(ev) => {
                    setName(ev.target.value);
                    clearFieldError('name');
                  }}
                  onBlur={() => setName((prev) => smartTitleCase(prev))}
                  className={getFieldClassName(Boolean(errors.name))}
                />
                {errors.name && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.name}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Category / Designation</span>
                <input
                  value={role}
                  maxLength={ROLE_MAX_LENGTH}
                  aria-invalid={Boolean(errors.role)}
                  onChange={(ev) => {
                    setRole(ev.target.value);
                    clearFieldError('role');
                  }}
                  onBlur={() => setRole((prev) => smartTitleCase(prev))}
                  placeholder="e.g. Doctor, FrontDesk, Staff Nurse"
                  className={getFieldClassName(Boolean(errors.role))}
                />
                {errors.role && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.role}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Department</span>
                <select
                  value={dept}
                  aria-invalid={Boolean(errors.dept)}
                  onChange={(ev) => {
                    setDept(ev.target.value);
                    clearFieldError('dept');
                  }}
                  className={getFieldClassName(Boolean(errors.dept))}
                >
                  {deptOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                {errors.dept && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.dept}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Shift</span>
                <select
                  value={shift}
                  aria-invalid={Boolean(errors.shift)}
                  onChange={(ev) => {
                    setShift(ev.target.value as ShiftType);
                    clearFieldError('shift');
                  }}
                  className={getFieldClassName(Boolean(errors.shift))}
                >
                  <option value="Day">Day</option>
                  <option value="Night">Night</option>
                </select>
                {errors.shift && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.shift}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Monthly gross ($)</span>
                <input
                  type="number"
                  min={0.01}
                  max={GROSS_MAX}
                  step="any"
                  value={gross}
                  aria-invalid={Boolean(errors.gross)}
                  onChange={(ev) => {
                    setGross(ev.target.value);
                    clearFieldError('gross');
                  }}
                  className={getFieldClassName(Boolean(errors.gross))}
                />
                {errors.gross && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.gross}
                  </p>
                )}
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeModal}
                className="px-3 py-1.5 rounded-md border border-[var(--rule-strong)] text-xs text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3 py-1.5 rounded-md bg-[var(--accent)] text-white text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

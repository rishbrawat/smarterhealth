import { useState } from 'react';
import { toast } from 'sonner';
import { HRMS_DEPARTMENTS } from '../data/hrmsConfig';
import type { HrmsEmployee, SalaryConfig, ShiftType } from '../types/hrms.types';
import { formatInr } from '../utils/hrmsFormatters';

interface HrmsEmployeesTabProps {
  employees: HrmsEmployee[];
  salaryConfig: SalaryConfig;
  onSaveEmployee: (employee: Omit<HrmsEmployee, 'id'>, existingId?: string) => void;
}

export function HrmsEmployeesTab({
  employees,
  salaryConfig,
  onSaveEmployee,
}: HrmsEmployeesTabProps) {
  const [editing, setEditing] = useState<HrmsEmployee | null>(null);
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [dept, setDept] = useState('Nursing');
  const [shift, setShift] = useState<ShiftType>('Day');
  const [gross, setGross] = useState('30000');

  function openCreate() {
    setEditing(null);
    setCreating(true);
    setName('');
    setRole('');
    setDept('Nursing');
    setShift('Day');
    setGross('30000');
  }

  function openEdit(employee: HrmsEmployee) {
    setCreating(false);
    setEditing(employee);
    setName(employee.name);
    setRole(employee.role);
    setDept(employee.dept);
    setShift(employee.shift);
    setGross(String(employee.gross));
  }

  function closeModal() {
    setCreating(false);
    setEditing(null);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const numericGross = Number(gross);
    if (!name.trim() || !(numericGross > 0)) {
      toast.error('Name and monthly gross salary are required.');
      return;
    }

    onSaveEmployee(
      {
        name: name.trim(),
        role: role.trim() || 'Staff',
        dept,
        shift,
        gross: numericGross,
      },
      editing?.id
    );
    closeModal();
  }

  const specialPct = 100 - salaryConfig.basic - salaryConfig.hra;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[var(--ink-secondary)]">
          Showing {employees.length} staff members and their monthly salary breakup.
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="px-3 py-1.5 rounded-md bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90"
        >
          + Add employee
        </button>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--ink-muted)]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">ID</th>
                <th className="text-left px-4 py-2.5 font-medium">Name</th>
                <th className="text-left px-4 py-2.5 font-medium">Department</th>
                <th className="text-left px-4 py-2.5 font-medium">Role</th>
                <th className="text-left px-4 py-2.5 font-medium">Shift</th>
                <th className="text-right px-4 py-2.5 font-medium">Monthly gross</th>
                <th className="text-right px-4 py-2.5 font-medium">Basic</th>
                <th className="text-right px-4 py-2.5 font-medium">HRA</th>
                <th className="text-right px-4 py-2.5 font-medium">Special</th>
                <th className="text-right px-4 py-2.5 font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {employees.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5 font-mono text-xs text-[var(--ink-muted)]">{e.id}</td>
                  <td className="px-4 py-2.5 font-medium text-[var(--ink)]">{e.name}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{e.dept}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{e.role}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{e.shift}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink)]">
                    {formatInr(e.gross)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                    {formatInr((e.gross * salaryConfig.basic) / 100)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                    {formatInr((e.gross * salaryConfig.hra) / 100)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--ink-secondary)]">
                    {formatInr((e.gross * specialPct) / 100)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(e)}
                      className="px-2.5 py-1 rounded border border-[var(--rule)] text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {(creating || editing) && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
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
                  onChange={(ev) => setName(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                />
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Designation</span>
                <input
                  value={role}
                  onChange={(ev) => setRole(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                />
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Department</span>
                <select
                  value={dept}
                  onChange={(ev) => setDept(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                >
                  {HRMS_DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>Shift</span>
                <select
                  value={shift}
                  onChange={(ev) => setShift(ev.target.value as ShiftType)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                >
                  <option value="Day">Day</option>
                  <option value="Night">Night</option>
                </select>
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Monthly gross (₹)</span>
                <input
                  type="number"
                  min={1}
                  value={gross}
                  onChange={(ev) => setGross(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeModal}
                className="px-3 py-1.5 rounded border border-[var(--rule)] text-xs text-[var(--ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[var(--accent)] text-white text-xs font-medium"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

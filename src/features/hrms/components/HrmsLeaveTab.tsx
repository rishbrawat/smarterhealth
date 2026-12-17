import { useState } from 'react';
import { toast } from 'sonner';
import { getTodayDateKey } from '../data/hrmsConfig';
import type { HrmsEmployee, HrmsLeaveRequest, LeaveType } from '../types/hrms.types';

interface HrmsLeaveTabProps {
  employees: HrmsEmployee[];
  leaves: HrmsLeaveRequest[];
  onCreateLeave: (leave: Omit<HrmsLeaveRequest, 'id' | 'st'>) => void;
  onDecision: (leaveId: number, approved: boolean) => void;
}

export function HrmsLeaveTab({
  employees,
  leaves,
  onCreateLeave,
  onDecision,
}: HrmsLeaveTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [type, setType] = useState<LeaveType>('Casual');
  const [from, setFrom] = useState(getTodayDateKey);
  const [to, setTo] = useState(getTodayDateKey);
  const [reason, setReason] = useState('');

  function openModal() {
    if (employees.length === 0) {
      toast.error('Add at least one employee first.');
      return;
    }
    setEmpId(employees[0].id);
    setType('Casual');
    setFrom(getTodayDateKey());
    setTo(getTodayDateKey());
    setReason('');
    setModalOpen(true);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!empId || !from || !to || !reason.trim()) {
      toast.error('All fields are required.');
      return;
    }
    if (to < from) {
      toast.error('End date cannot be before start date.');
      return;
    }

    onCreateLeave({ empId, type, from, to, reason: reason.trim() });
    setModalOpen(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[var(--ink-secondary)]">
          {leaves.length} leave request{leaves.length === 1 ? '' : 's'} recorded.
        </p>
        <button
          type="button"
          onClick={openModal}
          className="px-3 py-1.5 rounded-md bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90"
        >
          + Request leave
        </button>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface-subtle)] text-xs text-[var(--ink-muted)]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Employee</th>
                <th className="text-left px-4 py-2.5 font-medium">Type</th>
                <th className="text-left px-4 py-2.5 font-medium">From</th>
                <th className="text-left px-4 py-2.5 font-medium">To</th>
                <th className="text-left px-4 py-2.5 font-medium">Reason</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-right px-4 py-2.5 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {leaves.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-xs text-[var(--ink-muted)] text-center">
                    No leave requests yet.
                  </td>
                </tr>
              ) : (
                leaves.map((leave) => {
                  const employee = employees.find((e) => e.id === leave.empId);
                  const badgeClass =
                    leave.st === 'Approved'
                      ? 'bg-[var(--alert-success-bg)] text-[var(--alert-success-ink)]'
                      : leave.st === 'Rejected'
                        ? 'bg-[var(--alert-error-bg)] text-[var(--alert-error-ink)]'
                        : 'bg-[var(--alert-warn-bg)] text-[var(--alert-warn-ink)]';

                  return (
                    <tr key={leave.id}>
                      <td className="px-4 py-2.5 text-[var(--ink)]">
                        {employee?.name ?? leave.empId}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{leave.type}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-[var(--ink-secondary)]">
                        {leave.from}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-[var(--ink-secondary)]">
                        {leave.to}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{leave.reason}</td>
                      <td className="px-4 py-2.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${badgeClass}`}>
                          {leave.st}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        {leave.st === 'Pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onDecision(leave.id, true)}
                              className="px-2.5 py-1 rounded bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => onDecision(leave.id, false)}
                              className="px-2.5 py-1 rounded border border-[var(--rule)] text-[var(--alert-error-ink)] text-xs font-medium hover:bg-[var(--surface-subtle)]"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-[var(--rule)] text-xs text-[var(--ink-muted)]">
          Approving writes <b>L</b> (paid leave) or <b>A</b> (unpaid / loss of pay) onto the
          attendance grid, which flows directly into payroll.
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 w-full max-w-md space-y-4"
          >
            <h3 className="text-base font-semibold text-[var(--ink)]">Request leave</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Employee</span>
                <select
                  value={empId}
                  onChange={(ev) => setEmpId(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.id})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Leave type</span>
                <select
                  value={type}
                  onChange={(ev) => setType(ev.target.value as LeaveType)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                >
                  <option value="Casual">Casual</option>
                  <option value="Sick">Sick</option>
                  <option value="Earned">Earned</option>
                  <option value="Unpaid">Unpaid</option>
                </select>
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>From</span>
                <input
                  type="date"
                  value={from}
                  onChange={(ev) => setFrom(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                />
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>To</span>
                <input
                  type="date"
                  value={to}
                  onChange={(ev) => setTo(ev.target.value)}
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                />
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Reason</span>
                <input
                  value={reason}
                  onChange={(ev) => setReason(ev.target.value)}
                  placeholder="Reason for leave"
                  className="w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3 py-1.5 rounded border border-[var(--rule)] text-xs text-[var(--ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[var(--accent)] text-white text-xs font-medium"
              >
                Submit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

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

type LeaveStatusFilter = 'All' | 'Pending' | 'Approved' | 'Rejected';

const STATUS_FILTERS: LeaveStatusFilter[] = ['All', 'Pending', 'Approved', 'Rejected'];

const LEAVE_STATUS_STYLES: Record<
  HrmsLeaveRequest['st'],
  { pill: string; dot: string }
> = {
  Approved: {
    pill: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-500',
  },
  Rejected: {
    pill: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dot: 'bg-rose-500',
  },
  Pending: {
    pill: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
  },
};

export function HrmsLeaveTab({
  employees,
  leaves,
  onCreateLeave,
  onDecision,
}: HrmsLeaveTabProps) {
  const [statusFilter, setStatusFilter] = useState<LeaveStatusFilter>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [empId, setEmpId] = useState('');
  const [type, setType] = useState<LeaveType>('Casual');
  const [from, setFrom] = useState(getTodayDateKey);
  const [to, setTo] = useState(getTodayDateKey);
  const [reason, setReason] = useState('');

  const statusCounts: Record<LeaveStatusFilter, number> = {
    All: leaves.length,
    Pending: leaves.filter((l) => l.st === 'Pending').length,
    Approved: leaves.filter((l) => l.st === 'Approved').length,
    Rejected: leaves.filter((l) => l.st === 'Rejected').length,
  };

  const filteredLeaves =
    statusFilter === 'All' ? leaves : leaves.filter((l) => l.st === statusFilter);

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Filter leave requests by status"
            className="inline-flex items-center rounded-md border border-[var(--rule)] bg-[var(--surface-subtle)] p-0.5"
          >
            {STATUS_FILTERS.map((filter) => {
              const active = statusFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setStatusFilter(filter)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{filter}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      active ? 'text-[var(--ink-secondary)]' : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {statusCounts[filter]}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            {statusFilter === 'All'
              ? `${leaves.length} leave request${leaves.length === 1 ? '' : 's'} recorded.`
              : `Showing ${filteredLeaves.length} of ${leaves.length} requests.`}
          </p>
        </div>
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
              {filteredLeaves.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-xs text-[var(--ink-muted)] text-center">
                    {leaves.length === 0
                      ? 'No leave requests yet.'
                      : `No ${statusFilter.toLowerCase()} leave requests.`}
                  </td>
                </tr>
              ) : (
                filteredLeaves.map((leave) => {
                  const employee = employees.find((e) => e.id === leave.empId);
                  const statusStyle = LEAVE_STATUS_STYLES[leave.st];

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
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium ${statusStyle.pill}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} />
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

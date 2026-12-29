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
const VALID_LEAVE_TYPES: readonly LeaveType[] = ['Casual', 'Sick', 'Earned', 'Unpaid'];
const REASON_MAX_LENGTH = 300;
const MAX_LEAVE_SPAN_DAYS = 365;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

type LeaveFormField = 'empId' | 'type' | 'from' | 'to' | 'reason';
type LeaveFormErrors = Partial<Record<LeaveFormField, string>>;

const MODAL_FIELD_CLASS =
  'w-full px-3 py-2 rounded border border-[var(--rule)] bg-[var(--canvas)] text-sm text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20';

const MODAL_FIELD_ERROR_CLASS =
  'border-[var(--status-denied)] focus:border-[var(--status-denied)] focus:ring-[var(--status-denied)]/20';

function getFieldClassName(hasError: boolean): string {
  return hasError ? `${MODAL_FIELD_CLASS} ${MODAL_FIELD_ERROR_CLASS}` : MODAL_FIELD_CLASS;
}

function parseCalendarDate(value: string): Date | null {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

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
  const [errors, setErrors] = useState<LeaveFormErrors>({});

  const statusCounts: Record<LeaveStatusFilter, number> = {
    All: leaves.length,
    Pending: leaves.filter((l) => l.st === 'Pending').length,
    Approved: leaves.filter((l) => l.st === 'Approved').length,
    Rejected: leaves.filter((l) => l.st === 'Rejected').length,
  };

  const filteredLeaves =
    statusFilter === 'All' ? leaves : leaves.filter((l) => l.st === statusFilter);

  function clearFieldError(...fields: LeaveFormField[]) {
    setErrors((prev) => {
      if (!fields.some((f) => prev[f])) return prev;
      const next = { ...prev };
      for (const f of fields) delete next[f];
      return next;
    });
  }

  function validateForm(): LeaveFormErrors {
    const nextErrors: LeaveFormErrors = {};

    if (!empId.trim()) {
      nextErrors.empId = 'Please select an employee.';
    } else if (!employees.some((e) => e.id === empId)) {
      nextErrors.empId = 'Please select a valid employee.';
    }

    if (!VALID_LEAVE_TYPES.includes(type)) {
      nextErrors.type = 'Please select a valid leave type.';
    }

    const fromDate = from ? parseCalendarDate(from) : null;
    if (!from) {
      nextErrors.from = 'Start date is required.';
    } else if (!fromDate) {
      nextErrors.from = 'Enter a valid calendar date (YYYY-MM-DD).';
    }

    const toDate = to ? parseCalendarDate(to) : null;
    if (!to) {
      nextErrors.to = 'End date is required.';
    } else if (!toDate) {
      nextErrors.to = 'Enter a valid calendar date (YYYY-MM-DD).';
    }

    if (fromDate && toDate) {
      if (toDate.getTime() < fromDate.getTime()) {
        nextErrors.to = 'End date cannot be before start date.';
      } else {
        const spanDays = Math.floor((toDate.getTime() - fromDate.getTime()) / 86_400_000) + 1;
        if (spanDays > MAX_LEAVE_SPAN_DAYS) {
          nextErrors.to = `Leave span cannot exceed ${MAX_LEAVE_SPAN_DAYS} days.`;
        }
      }
    }

    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      nextErrors.reason = 'Reason is required.';
    } else if (trimmedReason.length > REASON_MAX_LENGTH) {
      nextErrors.reason = `Reason must be ${REASON_MAX_LENGTH} characters or fewer.`;
    }

    return nextErrors;
  }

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
    setErrors({});
    setModalOpen(true);
  }

  function closeModal() {
    setErrors({});
    setModalOpen(false);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setErrors({});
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
            noValidate
            onSubmit={handleSubmit}
            className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 w-full max-w-md space-y-4"
          >
            <h3 className="text-base font-semibold text-[var(--ink)]">Request leave</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Employee</span>
                <select
                  value={empId}
                  aria-invalid={Boolean(errors.empId)}
                  onChange={(ev) => {
                    setEmpId(ev.target.value);
                    clearFieldError('empId');
                  }}
                  className={getFieldClassName(Boolean(errors.empId))}
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name} ({e.id})
                    </option>
                  ))}
                </select>
                {errors.empId && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.empId}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <span>Leave type</span>
                <select
                  value={type}
                  aria-invalid={Boolean(errors.type)}
                  onChange={(ev) => {
                    setType(ev.target.value as LeaveType);
                    clearFieldError('type');
                  }}
                  className={getFieldClassName(Boolean(errors.type))}
                >
                  <option value="Casual">Casual</option>
                  <option value="Sick">Sick</option>
                  <option value="Earned">Earned</option>
                  <option value="Unpaid">Unpaid</option>
                </select>
                {errors.type && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.type}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>From</span>
                <input
                  type="date"
                  value={from}
                  aria-invalid={Boolean(errors.from)}
                  onChange={(ev) => {
                    setFrom(ev.target.value);
                    clearFieldError('from', 'to');
                  }}
                  className={getFieldClassName(Boolean(errors.from))}
                />
                {errors.from && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.from}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1">
                <span>To</span>
                <input
                  type="date"
                  value={to}
                  aria-invalid={Boolean(errors.to)}
                  onChange={(ev) => {
                    setTo(ev.target.value);
                    clearFieldError('to');
                  }}
                  className={getFieldClassName(Boolean(errors.to))}
                />
                {errors.to && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.to}
                  </p>
                )}
              </label>
              <label className="text-xs text-[var(--ink-secondary)] space-y-1 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span>Reason</span>
                  <span className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                    {reason.length}/{REASON_MAX_LENGTH}
                  </span>
                </div>
                <input
                  value={reason}
                  maxLength={REASON_MAX_LENGTH}
                  aria-invalid={Boolean(errors.reason)}
                  onChange={(ev) => {
                    setReason(ev.target.value);
                    clearFieldError('reason');
                  }}
                  placeholder="Reason for leave"
                  className={getFieldClassName(Boolean(errors.reason))}
                />
                {errors.reason && (
                  <p role="alert" className="text-[11px] text-[var(--alert-error-ink)]">
                    {errors.reason}
                  </p>
                )}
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
                Submit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

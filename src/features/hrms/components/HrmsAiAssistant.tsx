import { useMemo, useState } from 'react';
import {
  Copy,
  FileSpreadsheet,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '../../../shared/api/apiClient';
import { SegmentedControl } from '../../../shared/ui/Primitives';
import type {
  CustomSalaryComponent,
  HrmsEmployee,
  HrmsLeaveRequest,
  SalaryConfig,
} from '../types/hrms.types';
import type { AttendanceOverrides } from '../utils/hrmsEngine';
import {
  analyzeLeaveImpact,
  auditStatutoryCompliance,
  computeDepartmentBurn,
  computeFatigueRisks,
  detectHrmsAnomalies,
  findShiftReplacements,
  generateHrMemo,
  generateSmartRoster,
  parseLocalAiCommand,
  simulateSalaryWhatIf,
  type LocalAiAction,
} from '../utils/hrmsAiUtils';
import { formatUsd, formatMonthLabel } from '../utils/hrmsFormatters';

interface HrmsAiAssistantProps {
  open: boolean;
  onClose: () => void;
  employees: HrmsEmployee[];
  leaves: HrmsLeaveRequest[];
  payMonth: string;
  todayKey: string;
  overrides: AttendanceOverrides;
  salaryConfig: SalaryConfig;
  customComponents: CustomSalaryComponent[];
  onExecuteAction: (action: LocalAiAction) => void;
  onApplyRosterOverrides?: (patch: AttendanceOverrides) => void;
  onOpenBulkModal?: () => void;
}

type DrawerSection = 'assistant' | 'workforce' | 'planning';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export function HrmsAiAssistant({
  open,
  onClose,
  employees,
  leaves,
  payMonth,
  todayKey,
  overrides,
  salaryConfig,
  customComponents,
  onExecuteAction,
  onApplyRosterOverrides,
  onOpenBulkModal,
}: HrmsAiAssistantProps) {
  const [section, setSection] = useState<DrawerSection>('assistant');
  const [swapTargetId, setSwapTargetId] = useState<string>('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'Ask about payroll totals, attendance flags, leave impact, or run quick actions like "Approve all pending sick leaves" or "Set OT rate to 2.5".',
    },
  ]);
  const [memoKind, setMemoKind] = useState<'executive_summary' | 'late_warning' | 'lop_notice'>(
    'executive_summary'
  );

  const anomalies = useMemo(
    () =>
      detectHrmsAnomalies(
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        customComponents
      ),
    [employees, payMonth, todayKey, overrides, salaryConfig, customComponents]
  );

  const deptBurn = useMemo(
    () =>
      computeDepartmentBurn(
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        customComponents
      ),
    [employees, payMonth, todayKey, overrides, salaryConfig, customComponents]
  );

  const simulations = useMemo(
    () => [
      simulateSalaryWhatIf(
        'Night shift differential +$15',
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        { night: salaryConfig.night + 15 },
        customComponents
      ),
      simulateSalaryWhatIf(
        'OT multiplier → 2.5x',
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        { otMult: 2.5 },
        customComponents
      ),
      simulateSalaryWhatIf(
        'Base pay +5% (Housing/Benefits -5%)',
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        { basic: salaryConfig.basic + 5, hra: Math.max(0, salaryConfig.hra - 5) },
        customComponents
      ),
    ],
    [employees, payMonth, todayKey, overrides, salaryConfig, customComponents]
  );

  const leaveImpacts = useMemo(
    () => analyzeLeaveImpact(leaves, employees),
    [leaves, employees]
  );

  const memoText = useMemo(
    () =>
      generateHrMemo(
        memoKind,
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        customComponents
      ),
    [memoKind, employees, payMonth, todayKey, overrides, salaryConfig, customComponents]
  );

  const fatigueRisks = useMemo(
    () => computeFatigueRisks(employees, payMonth, todayKey, overrides, salaryConfig),
    [employees, payMonth, todayKey, overrides, salaryConfig]
  );

  const statutoryFindings = useMemo(
    () => auditStatutoryCompliance(employees, salaryConfig),
    [employees, salaryConfig]
  );

  const activeSwapTarget = swapTargetId || employees[0]?.id || '';
  const swapCandidates = useMemo(
    () =>
      activeSwapTarget
        ? findShiftReplacements(
            activeSwapTarget,
            employees,
            payMonth,
            todayKey,
            overrides,
            salaryConfig
          )
        : [],
    [activeSwapTarget, employees, payMonth, todayKey, overrides, salaryConfig]
  );

  const smartRoster = useMemo(
    () => generateSmartRoster(employees, payMonth, todayKey),
    [employees, payMonth, todayKey]
  );

  if (!open) return null;

  const handleSend = async (promptText?: string) => {
    const q = (promptText ?? input).trim();
    if (!q || loading) return;
    if (!promptText) setInput('');

    setMessages((prev) => [...prev, { role: 'user', text: q }]);

    const local = parseLocalAiCommand(q, employees);
    if (local) {
      if (local.action) onExecuteAction(local.action);
      setMessages((prev) => [...prev, { role: 'assistant', text: local.reply }]);
      return;
    }

    setLoading(true);
    try {
      const contextSummary = generateHrMemo(
        'executive_summary',
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        customComponents
      );
      const res = await apiClient.askHrmsAi({
        prompt: q,
        month: payMonth,
        contextSummary: `${contextSummary}\nFlags: ${anomalies.length}\nPending Leaves: ${leaveImpacts.length}`,
      });
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `${formatMonthLabel(payMonth)} snapshot: ${anomalies.length} attendance flags, ${leaveImpacts.length} pending leaves. You can also run commands like "Approve all pending sick leaves" or "Set OT rate to 2.5".`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[var(--scrim)]" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-[var(--rule)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--rule)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">HR Assistant</h3>
              <p className="text-xs text-[var(--ink-muted)]">
                {formatMonthLabel(payMonth)} · {anomalies.length} flags · {leaveImpacts.length}{' '}
                pending leaves
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenBulkModal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBulkModal();
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--accent)]" />
                Bulk Data
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Clean 3-mode switcher */}
        <div className="border-b border-[var(--rule)] bg-[var(--surface-subtle)] px-5 py-2.5">
          <SegmentedControl
            ariaLabel="HR Assistant section"
            value={section}
            onChange={setSection}
            options={[
              { value: 'assistant', label: 'Ask HR' },
              { value: 'workforce', label: `Workforce (${anomalies.length})` },
              { value: 'planning', label: 'Forecast & Memos' },
            ]}
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {section === 'assistant' && (
            <div className="flex h-full flex-col justify-between gap-4">
              <div className="space-y-3">
                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'ml-10 bg-[var(--accent-cta)] text-white'
                        : 'mr-6 border border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink)]'
                    }`}
                  >
                    {m.text}
                  </div>
                ))}
                {loading && (
                  <div className="mr-6 rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs text-[var(--ink-muted)]">
                    Analyzing records...
                  </div>
                )}
              </div>

              <div className="space-y-2.5 border-t border-[var(--rule)] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Summarize payroll & risks',
                    'Approve all pending sick leaves',
                    'Set OT rate to 2.5',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleSend(chip)}
                      className="rounded-md border border-[var(--rule)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs text-[var(--ink-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--ink)]"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                    placeholder="Ask a question or give a command..."
                    className="flex-1 rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSend()}
                    className="inline-flex items-center justify-center rounded-md bg-[var(--accent-cta)] px-3.5 text-white hover:bg-[var(--accent-cta-hover)] disabled:opacity-45"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {section === 'workforce' && (
            <div className="space-y-6">
              {/* Attention & Statutory */}
              <section className="space-y-2.5">
                <h4 className="text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  Needs Attention & Compliance
                </h4>
                {anomalies.length === 0 && statutoryFindings.length === 0 ? (
                  <p className="rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)] p-3 text-xs text-[var(--ink-secondary)]">
                    No attendance flags or compliance issues for {formatMonthLabel(payMonth)}.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)]">
                    {anomalies.slice(0, 6).map((a) => (
                      <div key={a.id} className="p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--ink)]">{a.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-medium uppercase ${
                              a.severity === 'high'
                                ? 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-ink)]'
                                : 'bg-[var(--alert-warn-bg)] border-[var(--alert-warn-border)] text-[var(--alert-warn-ink)]'
                            }`}
                          >
                            {a.category}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--ink-secondary)]">{a.detail}</p>
                      </div>
                    ))}
                    {statutoryFindings.map((f) => (
                      <div key={f.id} className="p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--ink)]">{f.title}</span>
                          <span className="px-2 py-0.5 rounded-full border border-[var(--rule)] bg-[var(--surface-subtle)] text-[10px] font-medium uppercase text-[var(--ink-secondary)]">
                            Audit
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--ink-secondary)]">{f.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Fatigue Watch */}
              <section className="space-y-2.5">
                <h4 className="text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  Shift Fatigue Watch
                </h4>
                <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)]">
                  {fatigueRisks.slice(0, 5).map((f) => (
                    <div key={f.employeeId} className="flex items-center justify-between p-3 text-xs">
                      <div className="min-w-0 pr-3">
                        <div className="font-medium text-[var(--ink)]">
                          {f.employeeName}{' '}
                          <span className="font-normal text-[var(--ink-muted)]">
                            · {f.dept} ({f.shift})
                          </span>
                        </div>
                        <div className="mt-0.5 text-[var(--ink-secondary)]">
                          {f.drivers.length > 0 ? f.drivers.join(' · ') : f.recommendation}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${
                          f.level === 'Critical'
                            ? 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-ink)]'
                            : f.level === 'Elevated'
                            ? 'bg-[var(--alert-warn-bg)] border-[var(--alert-warn-border)] text-[var(--alert-warn-ink)]'
                            : 'bg-[var(--alert-success-bg)] border-[var(--alert-success-border)] text-[var(--alert-success-ink)]'
                        }`}
                      >
                        {f.score}/100
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Shift Cover & Smart Roster */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                    Shift Cover & Roster
                  </h4>
                  {onApplyRosterOverrides && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyRosterOverrides(smartRoster.overridesPatch);
                        toast.success('Balanced roster applied to attendance');
                      }}
                      className="rounded-md bg-[var(--accent-cta)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--accent-cta-hover)]"
                    >
                      Apply Smart Roster
                    </button>
                  )}
                </div>

                <select
                  aria-label="Find shift cover for employee"
                  value={activeSwapTarget}
                  onChange={(e) => setSwapTargetId(e.target.value)}
                  className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)]"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      Find cover for: {e.name} ({e.dept} · {e.shift})
                    </option>
                  ))}
                </select>

                <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)]">
                  {swapCandidates.slice(0, 3).map((c) => (
                    <div
                      key={c.employee.id}
                      className="flex items-center justify-between gap-2 p-3 text-xs"
                    >
                      <div>
                        <div className="font-medium text-[var(--ink)]">
                          {c.employee.name}{' '}
                          <span className="text-[var(--accent)]">({c.matchScore}% match)</span>
                        </div>
                        <div className="mt-0.5 text-[var(--ink-muted)]">{c.reason}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(c.draftInvite);
                          toast.success(`Copied invite for ${c.employee.name}`);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                      >
                        <Copy className="h-3 w-3" />
                        Invite
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {section === 'planning' && (
            <div className="space-y-6">
              {/* What-if Scenarios */}
              <section className="space-y-2.5">
                <h4 className="text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  Payroll What-If Scenarios
                </h4>
                <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)]">
                  {simulations.map((s) => (
                    <div key={s.label} className="p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[var(--ink)]">{s.label}</span>
                        <span className="font-semibold tabular-nums text-[var(--ink)]">
                          {s.netDelta >= 0 ? '+' : ''}
                          {formatUsd(s.netDelta)} / mo
                        </span>
                      </div>
                      <div className="mt-0.5 text-[var(--ink-muted)]">
                        Projected Net: {formatUsd(s.projectedTotalNet)} · SS delta:{' '}
                        {s.pfDelta >= 0 ? '+' : ''}
                        {formatUsd(s.pfDelta)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Department Cost */}
              <section className="space-y-2.5">
                <h4 className="text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                  Department Payroll Cost
                </h4>
                <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)]">
                  {deptBurn.map((d) => (
                    <div
                      key={d.dept}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <span className="text-[var(--ink)]">
                        <span className="font-medium">{d.dept}</span>{' '}
                        <span className="text-[var(--ink-muted)]">({d.headcount})</span>
                      </span>
                      <span className="font-medium tabular-nums text-[var(--ink)]">
                        {formatUsd(d.totalNet)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Memos & Leave Impact */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <select
                    aria-label="Memo template"
                    value={memoKind}
                    onChange={(e) =>
                      setMemoKind(
                        e.target.value as 'executive_summary' | 'late_warning' | 'lop_notice'
                      )
                    }
                    className="rounded-md border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)]"
                  >
                    <option value="executive_summary">Executive Payroll Brief</option>
                    <option value="late_warning">Punctuality Advisory</option>
                    <option value="lop_notice">Unpaid Leave Notice</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(memoText);
                      toast.success('Memo copied');
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
                <pre className="whitespace-pre-wrap rounded-lg border border-[var(--rule)] bg-[var(--surface-subtle)] p-3 font-mono text-xs leading-relaxed text-[var(--ink)]">
                  {memoText}
                </pre>

                {leaveImpacts.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <h4 className="text-xs font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                      Pending Leave Coverage ({leaveImpacts.length})
                    </h4>
                    <div className="divide-y divide-[var(--rule)] rounded-lg border border-[var(--rule)]">
                      {leaveImpacts.map((l) => (
                        <div key={l.leaveId} className="p-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-[var(--ink)]">
                              {l.employeeName} ({l.type})
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${
                                l.recommendation === 'Safe to Approve'
                                  ? 'bg-[var(--alert-success-bg)] border-[var(--alert-success-border)] text-[var(--alert-success-ink)]'
                                  : 'bg-[var(--alert-warn-bg)] border-[var(--alert-warn-border)] text-[var(--alert-warn-ink)]'
                              }`}
                            >
                              {l.recommendation}
                            </span>
                          </div>
                          <p className="mt-1 text-[var(--ink-muted)]">{l.reason}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

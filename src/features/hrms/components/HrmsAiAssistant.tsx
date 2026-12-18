import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Calculator,
  CalendarClock,
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  Send,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { formatInr, formatMonthLabel } from '../utils/hrmsFormatters';
import { apiClient } from '../../../shared/api/apiClient';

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

type AiPanelTab = 'chat' | 'anomalies' | 'fatigue' | 'roster' | 'simulator' | 'memos';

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
  const [tab, setTab] = useState<AiPanelTab>('chat');
  const [swapTargetId, setSwapTargetId] = useState<string>('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'Hi! I am your Smart Hospital HRMS AI Agent. Ask me to analyze payroll, detect attendance anomalies, simulate salary changes, or run actions like "Approve all pending sick leaves" or "Set OT rate to 2.5".',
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
        'Night allowance +₹500',
        employees,
        payMonth,
        todayKey,
        overrides,
        salaryConfig,
        { night: salaryConfig.night + 500 },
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
        'Basic +5% (HRA -5%)',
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
        contextSummary: `${contextSummary}\nAnomalies: ${anomalies.length}\nPending Leaves: ${leaveImpacts.length}`,
      });
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Here is a live local summary for ${formatMonthLabel(payMonth)}: ${anomalies.length} anomalies detected, ${leaveImpacts.length} pending leaves. Try commands like "Approve all pending sick leaves", "Set OT rate to 2.5", or "Add 1500 Medical allowance".`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e8f6f3] text-[#2DA995]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">HRMS AI Agent & Utils</h3>
              <p className="text-xs text-slate-500">
                {anomalies.length} anomalies · {formatMonthLabel(payMonth)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenBulkModal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBulkModal();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#2DA995]" />
                Bulk Data
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 px-4 py-2">
          {(
            [
              { id: 'chat', label: 'AI Agent', icon: Bot },
              { id: 'anomalies', label: `Anomalies (${anomalies.length})`, icon: AlertTriangle },
              { id: 'fatigue', label: 'Fatigue', icon: Activity },
              { id: 'roster', label: 'Roster & Swap', icon: CalendarClock },
              { id: 'simulator', label: 'What-If & Audit', icon: Calculator },
              { id: 'memos', label: 'Memos & Leave', icon: FileText },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  tab === t.id
                    ? 'bg-white text-[#1f8474] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'chat' && (
            <div className="flex h-full flex-col justify-between gap-4">
              <div className="space-y-3">
                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'ml-8 bg-[#2DA995] text-white'
                        : 'mr-6 border border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    {m.text}
                  </div>
                ))}
                {loading && (
                  <div className="mr-6 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
                    Thinking...
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Approve all pending sick leaves',
                    'Set OT rate to 2.5',
                    'Add 1500 Medical allowance',
                    'Summarize payroll & risks',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleSend(chip)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-[#2DA995] hover:text-[#1f8474]"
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
                    placeholder="Ask or command HRMS AI..."
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#2DA995]"
                  />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSend()}
                    className="inline-flex items-center justify-center rounded-xl bg-[#2DA995] px-3.5 text-white hover:bg-[#1f8474] disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'anomalies' && (
            <div className="space-y-3">
              {anomalies.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  No attendance or staffing anomalies detected for {formatMonthLabel(payMonth)}.
                </div>
              ) : (
                anomalies.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{a.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          a.severity === 'high'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {a.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{a.detail}</p>
                    <p className="mt-2 text-xs font-medium text-[#1f8474]">
                      Suggested: {a.suggestedAction}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'fatigue' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                Clinical Burnout Guardrail scores night-shift load, overtime hours, and missing rest
                days to protect ICU/ward safety.
              </div>
              {fatigueRisks.map((f) => (
                <div key={f.employeeId} className="rounded-xl border border-slate-200 p-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-semibold text-slate-900">
                        {f.employeeName}
                      </span>
                      <span className="ml-1.5 text-xs text-slate-500">
                        {f.dept} · {f.shift}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        f.level === 'Critical'
                          ? 'bg-rose-100 text-rose-700'
                          : f.level === 'Elevated'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {f.score}/100 · {f.level}
                    </span>
                  </div>
                  {f.drivers.length > 0 && (
                    <div className="mt-1.5 text-xs text-slate-500">
                      Signals: {f.drivers.join(' · ')}
                    </div>
                  )}
                  <div className="mt-1.5 text-xs font-medium text-[#1f8474]">
                    {f.recommendation}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'roster' && (
            <div className="space-y-5">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Autonomous Shift-Swap Finder
                </h4>
                <select
                  value={activeSwapTarget}
                  onChange={(e) => setSwapTargetId(e.target.value)}
                  className="mb-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      Find cover for: {e.name} ({e.dept} · {e.shift})
                    </option>
                  ))}
                </select>
                <div className="space-y-2">
                  {swapCandidates.map((c) => (
                    <div key={c.employee.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">
                          {c.employee.name} ({c.employee.id})
                        </span>
                        <span className="rounded-full bg-[#e8f6f3] px-2 py-0.5 font-bold text-[#1f8474]">
                          {c.matchScore}% match
                        </span>
                      </div>
                      <p className="mt-1 text-slate-500">{c.reason}</p>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(c.draftInvite);
                          toast.success(`Copied swap invite for ${c.employee.name}`);
                        }}
                        className="mt-2 inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3 w-3" />
                        Copy swap invite
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    AI Smart Monthly Roster ({formatMonthLabel(payMonth)})
                  </h4>
                  {onApplyRosterOverrides && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyRosterOverrides(smartRoster.overridesPatch);
                        toast.success('AI smart roster applied to attendance grid');
                      }}
                      className="rounded-lg bg-[#2DA995] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1f8474]"
                    >
                      Apply to Attendance
                    </button>
                  )}
                </div>
                <div className="max-h-48 space-y-1.5 overflow-y-auto">
                  {smartRoster.summary.map((r) => (
                    <div
                      key={r.employeeId}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-1.5 text-xs"
                    >
                      <span className="font-medium text-slate-800">
                        {r.employeeName} ({r.shift})
                      </span>
                      <span className="text-slate-500">
                        {r.plannedPresent} shifts · {r.plannedOff} offs
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'simulator' && (
            <div className="space-y-5">
              <div>
                <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <TrendingUp className="h-3.5 w-3.5" />
                  What-If Payroll Scenarios
                </h4>
                <div className="space-y-2.5">
                  {simulations.map((s) => (
                    <div key={s.label} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-900">{s.label}</span>
                        <span
                          className={`text-xs font-bold ${
                            s.netDelta >= 0 ? 'text-rose-600' : 'text-emerald-600'
                          }`}
                        >
                          {s.netDelta >= 0 ? '+' : ''}
                          {formatInr(s.netDelta)} / mo
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        Projected Net: {formatInr(s.projectedTotalNet)} (PF delta:{' '}
                        {s.pfDelta >= 0 ? '+' : ''}
                        {formatInr(s.pfDelta)})
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Statutory & Salary-Rule Auditor
                </h4>
                <div className="space-y-2">
                  {statutoryFindings.map((f) => (
                    <div key={f.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{f.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            f.severity === 'high'
                              ? 'bg-rose-100 text-rose-700'
                              : f.severity === 'medium'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-700'
                          }`}
                        >
                          {f.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{f.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Department Cost Burn
                </h4>
                <div className="space-y-2">
                  {deptBurn.map((d) => (
                    <div
                      key={d.dept}
                      className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{d.dept}</span>{' '}
                        <span className="text-slate-500">({d.headcount} staff)</span>
                      </div>
                      <div className="font-semibold text-slate-900 tabular-nums">
                        {formatInr(d.totalNet)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'memos' && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <select
                    value={memoKind}
                    onChange={(e) =>
                      setMemoKind(
                        e.target.value as 'executive_summary' | 'late_warning' | 'lop_notice'
                      )
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
                  >
                    <option value="executive_summary">Executive Payroll Brief</option>
                    <option value="late_warning">Punctuality Advisory</option>
                    <option value="lop_notice">LOP Notice</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(memoText);
                      toast('Memo copied to clipboard');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
                <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
                  {memoText}
                </pre>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  AI Leave Impact Analyzer ({leaveImpacts.length} pending)
                </h4>
                <div className="space-y-2">
                  {leaveImpacts.length === 0 ? (
                    <div className="text-xs text-slate-400">No pending leave requests.</div>
                  ) : (
                    leaveImpacts.map((l) => (
                      <div key={l.leaveId} className="rounded-xl border border-slate-200 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">
                            {l.employeeName} ({l.type})
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                              l.recommendation === 'Safe to Approve'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            <Check className="h-3 w-3" />
                            {l.recommendation}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-500">{l.reason}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

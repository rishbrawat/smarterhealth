import { useMemo, useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  CustomSalaryComponent,
  HrmsEmployee,
  SalaryConfig,
} from '../types/hrms.types';
import { calculateMonthlyPayroll, type AttendanceOverrides } from '../utils/hrmsEngine';
import { formatUsd, formatMonthLabel } from '../utils/hrmsFormatters';

interface HrmsSalarySetupTabProps {
  employees: HrmsEmployee[];
  payMonth: string;
  todayKey: string;
  salaryConfig: SalaryConfig;
  customComponents: CustomSalaryComponent[];
  overrides: AttendanceOverrides;
  onUpdateConfig: (patch: Partial<SalaryConfig>) => void;
  onResetConfig: () => void;
  onAddCustomComponent: (component: CustomSalaryComponent) => void;
  onRemoveCustomComponent: (index: number) => void;
}

const MAX_CURRENCY_AMOUNT = 10_000_000;
const MAX_COMPONENT_NAME_LENGTH = 80;

export function HrmsSalarySetupTab({
  employees,
  payMonth,
  todayKey: _todayKey,
  salaryConfig,
  customComponents,
  overrides,
  onUpdateConfig,
  onResetConfig,
  onAddCustomComponent,
  onRemoveCustomComponent,
}: HrmsSalarySetupTabProps) {
  const [compName, setCompName] = useState('');
  const [compType, setCompType] = useState<'E' | 'D'>('E');
  const [compMode, setCompMode] = useState<'fix' | 'pct'>('fix');
  const [compVal, setCompVal] = useState('');
  const [earningsError, setEarningsError] = useState<string | null>(null);
  const [compError, setCompError] = useState<string | null>(null);

  const specialPct = Number((100 - salaryConfig.basic - salaryConfig.hra).toFixed(2));

  const previewEmployee = employees[3] ?? employees[0];
  const preview = useMemo(() => {
    if (!previewEmployee) return null;
    return calculateMonthlyPayroll(
      previewEmployee,
      payMonth,
      overrides,
      salaryConfig,
      customComponents
    );
  }, [previewEmployee, payMonth, overrides, salaryConfig, customComponents]);

  const handleAddComponent = () => {
    const name = compName.trim();
    if (!name) {
      setCompError('Component name is required.');
      return;
    }
    if (name.length > MAX_COMPONENT_NAME_LENGTH) {
      setCompError(`Component name must be ${MAX_COMPONENT_NAME_LENGTH} characters or fewer.`);
      return;
    }
    const isDuplicate = customComponents.some(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (isDuplicate) {
      setCompError(`A component named "${name}" already exists.`);
      return;
    }
    const val = Number(compVal);
    if (!compVal.trim() || !Number.isFinite(val) || val <= 0) {
      setCompError('Value must be a positive number greater than 0.');
      return;
    }
    if (compMode === 'pct' && val > 100) {
      setCompError('Percentage value cannot exceed 100%.');
      return;
    }
    if (compMode === 'fix' && val > MAX_CURRENCY_AMOUNT) {
      setCompError(`Fixed value cannot exceed ${formatUsd(MAX_CURRENCY_AMOUNT)}.`);
      return;
    }
    setCompError(null);
    onAddCustomComponent({
      name,
      type: compType,
      mode: compMode,
      val,
    });
    setCompName('');
    setCompVal('');
  };

  const renderNumberField = (
    key: keyof SalaryConfig,
    label: string,
    suffix: string,
    step = 1,
    max = MAX_CURRENCY_AMOUNT
  ) => (
    <label className="block">
      <span className="mb-1 block text-xs text-[var(--ink-secondary)]">{label}</span>
      <div className="flex overflow-hidden rounded-md border border-[var(--rule)] bg-[var(--surface)] focus-within:border-[var(--accent)]">
        <input
          type="number"
          min={0}
          max={max}
          step={step}
          value={Number(salaryConfig[key])}
          onChange={(e) => {
            const raw = Number(e.target.value);
            const clamped = Number.isFinite(raw) ? Math.min(max, Math.max(0, raw)) : 0;
            if (key === 'basic' || key === 'hra') {
              const nextBasic = key === 'basic' ? clamped : salaryConfig.basic;
              const nextHra = key === 'hra' ? clamped : salaryConfig.hra;
              if (nextBasic + nextHra > 100) {
                setEarningsError(
                  `Base Pay + Housing / Benefits (${Number((nextBasic + nextHra).toFixed(2))}%) cannot exceed 100% — differential / stipend cannot be negative.`
                );
                return;
              }
              setEarningsError(null);
            }
            onUpdateConfig({ [key]: clamped });
          }}
          className="w-full bg-transparent px-3 py-1.5 text-sm text-[var(--ink)] outline-none tabular-nums"
        />
        <span className="flex items-center border-l border-[var(--rule)] bg-[var(--surface-subtle)] px-2.5 text-xs text-[var(--ink-muted)]">
          {suffix}
        </span>
      </div>
    </label>
  );

  const renderToggle = (key: keyof SalaryConfig, label: string) => (
    <label className="mb-2.5 flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--ink)]">
      <input
        type="checkbox"
        checked={Boolean(salaryConfig[key])}
        onChange={(e) => onUpdateConfig({ [key]: e.target.checked })}
        className="h-4 w-4 accent-[var(--accent)]"
      />
      {label}
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--ink-secondary)]">
          Configure earnings structure, overtime rates, and statutory deductions. Changes apply to
          live projections immediately.
        </p>
        <button
          type="button"
          onClick={() => {
            setEarningsError(null);
            onResetConfig();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset to defaults
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5">
          <h3 className="mb-3 text-sm font-medium text-[var(--ink)]">
            Earnings structure{' '}
            <span className="font-normal text-[var(--ink-muted)]">(% of monthly gross)</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {renderNumberField('basic', 'Base Pay', '%', 1, 100)}
            {renderNumberField('hra', 'Housing / Benefits', '%', 1, 100)}
            <label className="block">
              <span className="mb-1 block text-xs text-[var(--ink-secondary)]">
                Differential / Stipend
              </span>
              <div className="flex overflow-hidden rounded-md border border-[var(--rule)] bg-[var(--surface-subtle)]">
                <input
                  value={specialPct}
                  disabled
                  className="w-full bg-transparent px-3 py-1.5 text-sm text-[var(--ink-muted)] outline-none tabular-nums"
                />
                <span className="flex items-center border-l border-[var(--rule)] px-2.5 text-xs text-[var(--ink-muted)]">
                  %
                </span>
              </div>
            </label>
          </div>
          {(earningsError || specialPct < 0) && (
            <div className="mt-3 rounded-md border border-[var(--alert-error-border)] bg-[var(--alert-error-bg)] px-3 py-2 text-xs text-[var(--alert-error-ink)]">
              {earningsError ?? 'Base Pay + Housing / Benefits exceed 100% — differential / stipend would be negative.'}
            </div>
          )}

          <div className="mt-5 border-t border-dashed border-[var(--rule)] pt-4">
            <h3 className="mb-3 text-sm font-medium text-[var(--ink)]">Overtime & night shift</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {renderNumberField('otAfter', 'OT starts after', 'h / day', 0.5, 24)}
              {renderNumberField('otMult', 'OT rate', '× hourly', 0.25, 10)}
              {renderNumberField('night', 'Night differential', '$ / night', 1, MAX_CURRENCY_AMOUNT)}
            </div>
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5">
          <h3 className="mb-3 text-sm font-medium text-[var(--ink)]">Statutory deductions</h3>
          {renderToggle('pfOn', 'Social Security (SS)')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {renderNumberField('pf', 'Social Security rate (of base pay)', '%', 1, 100)}
            {renderNumberField('pfCap', 'Social Security cap', '$ / month', 1, MAX_CURRENCY_AMOUNT)}
          </div>

          <div className="mt-4 border-t border-dashed border-[var(--rule)] pt-4">
            {renderToggle('esiOn', 'Medicare')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {renderNumberField('esi', 'Medicare rate', '%', 0.05, 100)}
              {renderNumberField('esiLimit', 'Medicare applies if gross ≤', '$', 1, MAX_CURRENCY_AMOUNT)}
            </div>
          </div>

          <div className="mt-4 border-t border-dashed border-[var(--rule)] pt-4">
            {renderToggle('ptOn', 'State / Benefits')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {renderNumberField('pt', 'State / Benefits deduction', '$ / month', 1, MAX_CURRENCY_AMOUNT)}
              {renderNumberField('ptMin', 'Applies if earnings >', '$', 1, MAX_CURRENCY_AMOUNT)}
            </div>
          </div>

          <div className="mt-4 border-t border-dashed border-[var(--rule)] pt-4">
            {renderToggle('tdsOn', 'Federal Tax')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {renderNumberField('std', 'Standard deduction', '$ / year', 1, MAX_CURRENCY_AMOUNT)}
              {renderNumberField('cess', 'Local Surcharge', '%', 1, 100)}
            </div>
          </div>
        </div>
      </div>

      {/* Custom Components */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5">
        <h3 className="mb-3 text-sm font-medium text-[var(--ink)]">
          Additional earnings & deductions
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--rule)] text-xs text-[var(--ink-muted)]">
                <th className="py-2 pr-3 text-left font-medium">Component</th>
                <th className="px-3 py-2 text-left font-medium">Type</th>
                <th className="px-3 py-2 text-left font-medium">Calculation</th>
                <th className="px-3 py-2 text-right font-medium">Value</th>
                <th className="py-2 pl-3 text-right font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {customComponents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-xs text-[var(--ink-muted)]">
                    No custom components yet — add allowances or recoveries below.
                  </td>
                </tr>
              ) : (
                customComponents.map((c, idx) => (
                  <tr key={`${c.name}-${idx}`}>
                    <td className="py-2.5 pr-3 font-medium text-[var(--ink)]">{c.name}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-xs font-medium ${
                          c.type === 'E'
                            ? 'bg-[var(--alert-success-bg)] border-[var(--alert-success-border)] text-[var(--alert-success-ink)]'
                            : 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-ink)]'
                        }`}
                      >
                        {c.type === 'E' ? 'Earning' : 'Deduction'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--ink-secondary)]">
                      {c.mode === 'pct' ? '% of gross (pro-rated)' : 'Fixed per month'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[var(--ink)]">
                      {c.mode === 'pct' ? `${c.val}%` : formatUsd(c.val)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => onRemoveCustomComponent(idx)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--alert-error-border)] text-xs font-medium text-[var(--alert-error-ink)] hover:bg-[var(--alert-error-bg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-5 items-end gap-3 border-t border-dashed border-[var(--rule)] pt-4">
          <label className="block">
            <span className="mb-1 block text-xs text-[var(--ink-secondary)]">Component name</span>
            <input
              type="text"
              maxLength={MAX_COMPONENT_NAME_LENGTH}
              placeholder="e.g. Medical allowance"
              value={compName}
              onChange={(e) => {
                setCompName(e.target.value);
                if (compError) setCompError(null);
              }}
              className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[var(--ink-secondary)]">Type</span>
            <select
              value={compType}
              onChange={(e) => setCompType(e.target.value as 'E' | 'D')}
              className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)]"
            >
              <option value="E">Earning</option>
              <option value="D">Deduction</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[var(--ink-secondary)]">Calculation</span>
            <select
              value={compMode}
              onChange={(e) => {
                setCompMode(e.target.value as 'fix' | 'pct');
                if (compError) setCompError(null);
              }}
              className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)]"
            >
              <option value="fix">Fixed $ / month</option>
              <option value="pct">% of gross</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[var(--ink-secondary)]">Value</span>
            <input
              type="number"
              min={0}
              max={compMode === 'pct' ? 100 : MAX_CURRENCY_AMOUNT}
              step={compMode === 'pct' ? 0.5 : 1}
              placeholder="0"
              value={compVal}
              onChange={(e) => {
                setCompVal(e.target.value);
                if (compError) setCompError(null);
              }}
              className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)]"
            />
          </label>
          <button
            type="button"
            onClick={handleAddComponent}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[var(--accent-cta)] text-xs font-medium text-white hover:bg-[var(--accent-cta-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add component
          </button>
        </div>
        {compError && (
          <div className="mt-3 rounded-md border border-[var(--alert-error-border)] bg-[var(--alert-error-bg)] px-3 py-2 text-xs text-[var(--alert-error-ink)]">
            {compError}
          </div>
        )}
      </div>

      {/* Live Preview */}
      {preview && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5">
          <h3 className="mb-3 text-sm font-medium text-[var(--ink)]">
            Live preview · {preview.employee.name} ({formatMonthLabel(payMonth)})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="text-xs text-[var(--ink-muted)]">Gross earnings</div>
              <div className="text-lg font-semibold tabular-nums text-[var(--ink)]">
                {formatUsd(preview.grossEarnings)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--ink-muted)]">Deductions</div>
              <div className="text-lg font-semibold tabular-nums text-[var(--ink)]">
                {formatUsd(preview.totalDeductions)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--ink-muted)]">Net pay</div>
              <div className="text-lg font-semibold tabular-nums text-[var(--accent)]">
                {formatUsd(preview.netPay)}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

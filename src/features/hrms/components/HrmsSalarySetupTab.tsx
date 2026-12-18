import { useMemo, useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  CustomSalaryComponent,
  HrmsEmployee,
  SalaryConfig,
} from '../types/hrms.types';
import { calculateMonthlyPayroll, type AttendanceOverrides } from '../utils/hrmsEngine';
import { formatInr, formatMonthLabel } from '../utils/hrmsFormatters';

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
    const val = Number(compVal);
    if (!compName.trim() || !(val > 0)) return;
    onAddCustomComponent({
      name: compName.trim(),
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
    step = 1
  ) => (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
      <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-[#2DA995]">
        <input
          type="number"
          min={0}
          step={step}
          value={Number(salaryConfig[key])}
          onChange={(e) => onUpdateConfig({ [key]: Math.max(0, Number(e.target.value) || 0) })}
          className="w-full px-3 py-1.5 text-sm outline-none"
        />
        <span className="flex items-center bg-slate-50 px-2.5 text-xs text-slate-500">
          {suffix}
        </span>
      </div>
    </label>
  );

  const renderToggle = (key: keyof SalaryConfig, label: string) => (
    <label className="mb-2.5 flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
      <input
        type="checkbox"
        checked={Boolean(salaryConfig[key])}
        onChange={(e) => onUpdateConfig({ [key]: e.target.checked })}
        className="h-4 w-4 accent-[#2DA995]"
      />
      {label}
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Salary setup</h2>
          <p className="text-xs text-slate-500">
            Configure earnings structure, overtime, and statutory deductions
          </p>
        </div>
        <button
          type="button"
          onClick={onResetConfig}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-4 w-4" />
          Reset to defaults
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Earnings & OT */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            Earnings structure <span className="font-normal text-slate-500">(% of monthly gross)</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {renderNumberField('basic', 'Basic', '%')}
            {renderNumberField('hra', 'HRA', '%')}
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">
                Special allowance
              </span>
              <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                <input
                  value={specialPct}
                  disabled
                  className="w-full bg-transparent px-3 py-1.5 text-sm text-slate-500 outline-none"
                />
                <span className="flex items-center px-2.5 text-xs text-slate-500">%</span>
              </div>
            </label>
          </div>
          {specialPct < 0 && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Basic + HRA exceed 100% — special allowance would be negative.
            </div>
          )}

          <div className="mt-5 border-t border-dashed border-slate-200 pt-4">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Overtime & night shift</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {renderNumberField('otAfter', 'OT starts after', 'h / day', 0.5)}
              {renderNumberField('otMult', 'OT rate', '× hourly', 0.25)}
              {renderNumberField('night', 'Night allowance', '₹ / night')}
            </div>
          </div>
        </div>

        {/* Statutory Deductions */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Statutory deductions</h3>
          {renderToggle('pfOn', 'Provident fund (PF)')}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {renderNumberField('pf', 'PF rate (of basic)', '%')}
            {renderNumberField('pfCap', 'PF cap', '₹ / month')}
          </div>

          <div className="mt-4 border-t border-dashed border-slate-200 pt-4">
            {renderToggle('esiOn', 'ESI')}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {renderNumberField('esi', 'ESI rate', '%', 0.05)}
              {renderNumberField('esiLimit', 'Applies if gross ≤', '₹')}
            </div>
          </div>

          <div className="mt-4 border-t border-dashed border-slate-200 pt-4">
            {renderToggle('ptOn', 'Professional tax')}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {renderNumberField('pt', 'PT amount', '₹ / month')}
              {renderNumberField('ptMin', 'Applies if earnings >', '₹')}
            </div>
          </div>

          <div className="mt-4 border-t border-dashed border-slate-200 pt-4">
            {renderToggle('tdsOn', 'Income tax (TDS)')}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {renderNumberField('std', 'Standard deduction', '₹ / year')}
              {renderNumberField('cess', 'Cess', '%')}
            </div>
          </div>
        </div>
      </div>

      {/* Custom Components */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">
          Additional earnings & deductions
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-2 pr-3">Component</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Calculation</th>
                <th className="px-3 py-2 text-right">Value</th>
                <th className="py-2 pl-3 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customComponents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-xs text-slate-400">
                    None yet — add e.g. Medical allowance, Uniform allowance, Canteen recovery,
                    Salary advance.
                  </td>
                </tr>
              ) : (
                customComponents.map((c, idx) => (
                  <tr key={`${c.name}-${idx}`}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{c.name}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          c.type === 'E'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {c.type === 'E' ? 'Earning' : 'Deduction'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {c.mode === 'pct' ? '% of gross (pro-rated)' : 'Fixed per month'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {c.mode === 'pct' ? `${c.val}%` : formatInr(c.val)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => onRemoveCustomComponent(idx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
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

        <div className="mt-4 grid grid-cols-1 items-end gap-3 border-t border-dashed border-slate-200 pt-4 sm:grid-cols-5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Component name</span>
            <input
              type="text"
              placeholder="e.g. Medical allowance"
              value={compName}
              onChange={(e) => setCompName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-[#2DA995]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Type</span>
            <select
              value={compType}
              onChange={(e) => setCompType(e.target.value as 'E' | 'D')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
            >
              <option value="E">Earning</option>
              <option value="D">Deduction</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Calculation</span>
            <select
              value={compMode}
              onChange={(e) => setCompMode(e.target.value as 'fix' | 'pct')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm"
            >
              <option value="fix">Fixed ₹ / month</option>
              <option value="pct">% of gross</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Value</span>
            <input
              type="number"
              min={0}
              placeholder="0"
              value={compVal}
              onChange={(e) => setCompVal(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-[#2DA995]"
            />
          </label>
          <button
            type="button"
            onClick={handleAddComponent}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2DA995] px-3.5 py-1.5 text-sm font-medium text-white hover:bg-[#1f8474]"
          >
            <Plus className="h-4 w-4" />
            Add component
          </button>
        </div>
      </div>

      {/* Live Preview */}
      {preview && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            Live preview · {preview.employee.name} ({formatMonthLabel(payMonth)})
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <div className="text-xs text-slate-500">Gross earnings</div>
              <div className="text-lg font-bold text-slate-900">{formatInr(preview.grossEarnings)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Deductions</div>
              <div className="text-lg font-bold text-slate-900">{formatInr(preview.totalDeductions)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Net pay</div>
              <div className="text-lg font-bold text-[#2DA995]">{formatInr(preview.netPay)}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

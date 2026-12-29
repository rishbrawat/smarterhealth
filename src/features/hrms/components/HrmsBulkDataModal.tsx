import { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileSpreadsheet,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiClient } from '../../../shared/api/apiClient';
import type {
  CustomSalaryComponent,
  HrmsEmployee,
  SalaryConfig,
} from '../types/hrms.types';
import type { AttendanceOverrides } from '../utils/hrmsEngine';
import {
  BULK_LIMITS,
  exportEmployeesData,
  parseBulkStaffInput,
  validateBulkDrafts,
  type BulkEmployeeDraft,
  type BulkExportFormat,
} from '../utils/hrmsBulkUtils';
import { formatInr } from '../utils/hrmsFormatters';

interface HrmsBulkDataModalProps {
  open: boolean;
  onClose: () => void;
  employees: HrmsEmployee[];
  payMonth: string;
  todayKey: string;
  overrides: AttendanceOverrides;
  salaryConfig: SalaryConfig;
  customComponents: CustomSalaryComponent[];
  onImported: (created: HrmsEmployee[]) => void;
}

const SAMPLE_MIXED_TEXT = `Dr. Meera Iyer, Medical, Senior Surgeon, Night, 210000
Add Karan Malhotra to Radiology as MRI Technician on Day shift salary 44000
Anjali Verma - Nursing - ICU Nurse - Night - 48000`;

export function HrmsBulkDataModal({
  open,
  onClose,
  employees,
  payMonth,
  todayKey,
  overrides,
  salaryConfig,
  customComponents,
  onImported,
}: HrmsBulkDataModalProps) {
  const [mode, setMode] = useState<'import' | 'export'>('import');
  const [rawText, setRawText] = useState('');
  const [drafts, setDrafts] = useState<BulkEmployeeDraft[]>([]);
  const [aiParsing, setAiParsing] = useState(false);
  const [importing, setImporting] = useState(false);

  const [exportFormat, setExportFormat] = useState<BulkExportFormat>('csv');
  const [includePayroll, setIncludePayroll] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const exportOutput = useMemo(
    () =>
      exportEmployeesData(employees, exportFormat, {
        includePayroll,
        month: payMonth,
        todayKey,
        overrides,
        salaryConfig,
        customComponents,
      }),
    [employees, exportFormat, includePayroll, payMonth, todayKey, overrides, salaryConfig, customComponents]
  );

  if (!open) return null;

  const handleTextChange = (val: string) => {
    setRawText(val);
    setDrafts(parseBulkStaffInput(val));
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      handleTextChange(content);
      toast.success(`Loaded ${file.name}`);
    };
    reader.readAsText(file);
  };

  const handleAiParse = async () => {
    if (!rawText.trim()) {
      toast.error('Paste text or upload a file first.');
      return;
    }
    setAiParsing(true);
    try {
      const res = await apiClient.parseHrmsStaffText(rawText);
      if (res.employees.length > 0) {
        const validated = validateBulkDrafts(
          res.employees.map((e, i) => ({
            ...e,
            sourceLine: i + 1,
          }))
        );
        setDrafts(validated);
        toast.success(
          res.usedGemini
            ? `Extracted ${validated.length} staff records with AI`
            : `Extracted ${validated.length} records`
        );
      } else {
        const local = parseBulkStaffInput(rawText);
        setDrafts(local);
        toast.info(`Parsed ${local.length} records`);
      }
    } catch {
      const local = parseBulkStaffInput(rawText);
      setDrafts(local);
      toast.info(`Parsed ${local.length} records`);
    } finally {
      setAiParsing(false);
    }
  };

  const validDrafts = drafts.filter(
    (d) =>
      !d.issue &&
      d.name.trim().length >= BULK_LIMITS.minName &&
      d.name.trim().length <= BULK_LIMITS.maxName &&
      d.dept.trim().length <= BULK_LIMITS.maxDept &&
      d.role.trim().length <= BULK_LIMITS.maxRole &&
      Number.isFinite(d.gross) &&
      d.gross > 0 &&
      d.gross <= BULK_LIMITS.maxGross
  );
  const invalidCount = drafts.length - validDrafts.length;

  const handleCommitImport = async () => {
    if (validDrafts.length === 0) return;
    setImporting(true);
    try {
      const created = await apiClient.bulkCreateHrmsEmployees(
        validDrafts.map((d) => ({
          name: d.name,
          dept: d.dept,
          role: d.role,
          shift: d.shift,
          gross: d.gross,
        }))
      );
      const mapped: HrmsEmployee[] = created.map((r) => ({
        id: r.employeeCode,
        employeeId: r.employeeId,
        userId: r.userId,
        name: r.name,
        dept: r.dept,
        role: r.role,
        shift: r.shift === 'Night' ? 'Night' : 'Day',
        gross: Number(r.gross),
      }));
      onImported(mapped);
      toast.success(`Imported ${mapped.length} staff records`);
      setRawText('');
      setDrafts([]);
      onClose();
    } catch {
      toast.error('Failed to import staff batch');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadExport = () => {
    const extMap: Record<BulkExportFormat, string> = {
      csv: 'csv',
      json: 'json',
      tsv: 'tsv',
      text: 'txt',
    };
    const blob = new Blob([exportOutput], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smarterhealth-staff-${payMonth}.${extMap[exportFormat]}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[var(--rule)] bg-[var(--surface)] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--rule)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h3 className="text-base font-semibold text-[var(--ink)]">
                Staff Data Import & Export
              </h3>
              <p className="text-xs text-[var(--ink-muted)]">
                Import multiple staff from CSV, JSON, or pasted notes · Export directory & payroll
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[var(--rule)] bg-[var(--surface-subtle)] px-6 py-2.5">
          <button
            type="button"
            onClick={() => setMode('import')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'import'
                ? 'bg-[var(--accent-cta)] text-white'
                : 'bg-[var(--surface)] border border-[var(--rule)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Import Staff
          </button>
          <button
            type="button"
            onClick={() => setMode('export')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'export'
                ? 'bg-[var(--accent-cta)] text-white'
                : 'bg-[var(--surface)] border border-[var(--rule)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            Export ({employees.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {mode === 'import' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".csv,.json,.txt,.tsv"
                    hidden
                    onChange={handleFileUpload}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choose File
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTextChange(SAMPLE_MIXED_TEXT)}
                    className="rounded-md border border-[var(--rule)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)]"
                  >
                    Try Sample
                  </button>
                </div>

                <button
                  type="button"
                  disabled={aiParsing}
                  onClick={handleAiParse}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-border)] bg-[var(--accent-tint)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-tint-hover)] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {aiParsing ? 'Extracting...' : 'Smart Extract'}
                </button>
              </div>

              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder="Paste CSV rows, Excel columns, JSON, or plain notes (e.g. 'Add Dr. Meera Iyer to Medical as Surgeon on Night shift salary 180000')..."
                className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface)] p-3 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-placeholder)] outline-none focus:border-[var(--accent)]"
              />

              {drafts.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[var(--ink-secondary)]">
                    Preview ({validDrafts.length} valid
                    {invalidCount > 0 ? `, ${invalidCount} invalid/skipped` : ''} of {drafts.length})
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-md border border-[var(--rule)]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--surface-subtle)] text-[var(--ink-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Name</th>
                          <th className="px-3 py-2 font-medium">Dept</th>
                          <th className="px-3 py-2 font-medium">Role</th>
                          <th className="px-3 py-2 font-medium">Shift</th>
                          <th className="px-3 py-2 text-right font-medium">Gross</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                          <th className="px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rule)]">
                        {drafts.map((d, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-medium text-[var(--ink)]">
                              {d.name || '—'}
                            </td>
                            <td className="px-3 py-2 text-[var(--ink-secondary)]">{d.dept}</td>
                            <td className="px-3 py-2 text-[var(--ink-secondary)]">{d.role}</td>
                            <td className="px-3 py-2 text-[var(--ink-secondary)]">{d.shift}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-[var(--ink)]">
                              {formatInr(d.gross)}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${
                                  d.issue
                                    ? 'bg-[var(--alert-error-bg)] border-[var(--alert-error-border)] text-[var(--alert-error-ink)]'
                                    : 'bg-[var(--alert-success-bg)] border-[var(--alert-success-border)] text-[var(--alert-success-ink)]'
                                }`}
                              >
                                {d.issue ?? 'Ready'}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setDrafts((prev) =>
                                    validateBulkDrafts(prev.filter((_, i) => i !== idx))
                                  )
                                }
                                className="text-[var(--ink-muted)] hover:text-[var(--alert-error-ink)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[var(--rule)] bg-[var(--surface)] px-4 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={validDrafts.length === 0 || importing}
                  onClick={handleCommitImport}
                  className="rounded-md bg-[var(--accent-cta)] px-4 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-cta-hover)] disabled:opacity-45"
                >
                  {importing ? 'Importing...' : `Import ${validDrafts.length} Employees`}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  {(['csv', 'json', 'tsv', 'text'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportFormat(fmt)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium uppercase ${
                        exportFormat === fmt
                          ? 'border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--accent)]'
                          : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink-secondary)]">
                  <input
                    type="checkbox"
                    checked={includePayroll}
                    onChange={(e) => setIncludePayroll(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Include {payMonth} payroll summary
                </label>
              </div>

              <textarea
                readOnly
                rows={10}
                value={exportOutput}
                className="w-full rounded-md border border-[var(--rule)] bg-[var(--surface-subtle)] p-3 font-mono text-xs text-[var(--ink)] outline-none"
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(exportOutput);
                    toast.success('Copied to clipboard');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--rule)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-hover)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExport}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-cta)] px-4 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-cta-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download {exportFormat.toUpperCase()}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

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
  exportEmployeesData,
  parseBulkStaffInput,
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
      toast.error('Paste some text or upload a file first.');
      return;
    }
    setAiParsing(true);
    try {
      const res = await apiClient.parseHrmsStaffText(rawText);
      if (res.employees.length > 0) {
        setDrafts(
          res.employees.map((e, i) => ({
            ...e,
            sourceLine: i + 1,
            issue: !e.name ? 'Missing name' : e.gross <= 0 ? 'Gross must be > 0' : undefined,
          }))
        );
        toast.success(
          res.usedGemini
            ? `Gemini AI extracted ${res.employees.length} staff records`
            : `Extracted ${res.employees.length} records`
        );
      } else {
        const local = parseBulkStaffInput(rawText);
        setDrafts(local);
        toast.info(`Parsed ${local.length} records using local engine`);
      }
    } catch {
      const local = parseBulkStaffInput(rawText);
      setDrafts(local);
      toast.info(`Parsed ${local.length} records locally`);
    } finally {
      setAiParsing(false);
    }
  };

  const validDrafts = drafts.filter((d) => !d.issue && d.name && d.gross > 0);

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
      toast.success(`Imported ${mapped.length} staff records to database`);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-[#2DA995]" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Multi-People Data Importer & Exporter
              </h3>
              <p className="text-xs text-slate-500">
                Import from CSV, JSON, TSV, or unstructured text · Export full directory & payroll
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
          <button
            type="button"
            onClick={() => setMode('import')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              mode === 'import'
                ? 'bg-[#2DA995] text-white'
                : 'bg-white text-slate-600 hover:text-slate-900'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Bulk Import (Files / Text)
          </button>
          <button
            type="button"
            onClick={() => setMode('export')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              mode === 'export'
                ? 'bg-[#2DA995] text-white'
                : 'bg-white text-slate-600 hover:text-slate-900'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            Bulk Export ({employees.length} staff)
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload CSV / JSON / TXT
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTextChange(SAMPLE_MIXED_TEXT)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Load mixed text sample
                  </button>
                </div>

                <button
                  type="button"
                  disabled={aiParsing}
                  onClick={handleAiParse}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#e8f6f3] px-3 py-1.5 text-xs font-semibold text-[#1f8474] hover:bg-[#d5efe9] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {aiParsing ? 'AI Extracting...' : 'AI Smart Extract (Gemini)'}
                </button>
              </div>

              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder="Paste CSV, Excel tab-separated rows, JSON array, or plain English lines (e.g. 'Add Dr. Meera Iyer to Medical as Surgeon on Night shift salary 180000')..."
                className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs outline-none focus:border-[#2DA995]"
              />

              {drafts.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">
                      Preview ({validDrafts.length} ready / {drafts.length} total)
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">Dept</th>
                          <th className="px-3 py-2">Role</th>
                          <th className="px-3 py-2">Shift</th>
                          <th className="px-3 py-2 text-right">Gross</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-2 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drafts.map((d, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-medium text-slate-900">{d.name || '—'}</td>
                            <td className="px-3 py-2">{d.dept}</td>
                            <td className="px-3 py-2">{d.role}</td>
                            <td className="px-3 py-2">{d.shift}</td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatInr(d.gross)}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  d.issue
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-emerald-100 text-emerald-700'
                                }`}
                              >
                                {d.issue ?? 'Ready'}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setDrafts((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-slate-400 hover:text-rose-600"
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
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={validDrafts.length === 0 || importing}
                  onClick={handleCommitImport}
                  className="rounded-lg bg-[#2DA995] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f8474] disabled:opacity-45"
                >
                  {importing ? 'Importing...' : `Import ${validDrafts.length} Employees`}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {(['csv', 'json', 'tsv', 'text'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setExportFormat(fmt)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase ${
                        exportFormat === fmt
                          ? 'border-[#2DA995] bg-[#e8f6f3] text-[#1f8474]'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={includePayroll}
                    onChange={(e) => setIncludePayroll(e.target.checked)}
                    className="h-4 w-4 accent-[#2DA995]"
                  />
                  Include {payMonth} payroll metrics
                </label>
              </div>

              <textarea
                readOnly
                rows={10}
                value={exportOutput}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 outline-none"
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(exportOutput);
                    toast.success('Copied exported data to clipboard');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Text
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExport}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2DA995] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1f8474]"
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

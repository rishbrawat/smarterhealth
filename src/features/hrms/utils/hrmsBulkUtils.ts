import { HRMS_DEPARTMENTS } from '../data/hrmsConfig';
import type {
  CustomSalaryComponent,
  HrmsEmployee,
  SalaryConfig,
  ShiftType,
} from '../types/hrms.types';
import { calculateMonthlyPayroll, type AttendanceOverrides } from './hrmsEngine';

export interface BulkEmployeeDraft {
  name: string;
  dept: string;
  role: string;
  shift: ShiftType;
  gross: number;
  sourceLine?: number;
  issue?: string;
}

export type BulkExportFormat = 'csv' | 'json' | 'tsv' | 'text';

export const BULK_LIMITS = {
  minName: 2,
  maxName: 150,
  maxDept: 80,
  maxRole: 80,
  maxGross: 10_000_000,
} as const;

export function getBulkDraftIssue(
  draft: Pick<BulkEmployeeDraft, 'name' | 'dept' | 'role' | 'gross'>,
  existingIssue?: string
): string | undefined {
  const name = (draft.name ?? '').trim();
  const dept = (draft.dept ?? '').trim();
  const role = (draft.role ?? '').trim();
  const gross = draft.gross;

  if (!name) return existingIssue || 'Missing name';
  if (name.length < BULK_LIMITS.minName) {
    return `Name must be at least ${BULK_LIMITS.minName} characters`;
  }
  if (name.length > BULK_LIMITS.maxName) {
    return `Name must be at most ${BULK_LIMITS.maxName} characters`;
  }
  if (dept.length > BULK_LIMITS.maxDept) {
    return `Dept must be at most ${BULK_LIMITS.maxDept} characters`;
  }
  if (role.length > BULK_LIMITS.maxRole) {
    return `Role must be at most ${BULK_LIMITS.maxRole} characters`;
  }
  if (!Number.isFinite(gross) || gross <= 0) {
    return existingIssue || 'Missing/invalid gross salary';
  }
  if (gross > BULK_LIMITS.maxGross) {
    return `Gross must be <= ${BULK_LIMITS.maxGross.toLocaleString()}`;
  }
  return existingIssue;
}

export function validateBulkDrafts(drafts: BulkEmployeeDraft[]): BulkEmployeeDraft[] {
  const seen = new Set<string>();
  return drafts.map((draft) => {
    const name = draft.name.trim();
    const dept = draft.dept.trim();
    const role = draft.role.trim() || 'Staff';
    const gross = Number.isFinite(draft.gross) ? draft.gross : 0;
    const baseIssue =
      draft.issue === 'Duplicate employee name in batch' ? undefined : draft.issue;

    let issue = getBulkDraftIssue({ name, dept, role, gross }, baseIssue);
    const key = name.toLowerCase();
    if (!issue && key) {
      if (seen.has(key)) {
        issue = 'Duplicate employee name in batch';
      } else {
        seen.add(key);
      }
    }

    return {
      ...draft,
      name,
      dept,
      role,
      gross,
      issue,
    };
  });
}

const KNOWN_DEPTS = HRMS_DEPARTMENTS;

function normalizeDept(raw?: string): string {
  const val = (raw ?? '').trim();
  if (!val) return 'Admin';
  const match = KNOWN_DEPTS.find((d) => d.toLowerCase() === val.toLowerCase());
  if (match) return match;
  if (/nurs|ward|icu/i.test(val)) return 'Nursing';
  if (/doc|med|surg|cardio|ortho|pedi/i.test(val)) return 'Medical';
  if (/pharm/i.test(val)) return 'Pharmacy';
  if (/lab|path/i.test(val)) return 'Laboratory';
  if (/rad|xray|mri|ct/i.test(val)) return 'Radiology';
  if (/house|clean|attendant|support|sec/i.test(val)) return 'Support';
  return val;
}

function normalizeShift(raw?: string): ShiftType {
  return /night/i.test(raw ?? '') ? 'Night' : 'Day';
}

function parseGross(raw?: string | number): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '').replace(/[$,\s]|usd/gi, '');
  const kMatch = cleaned.match(/^(\d+(?:\.\d+)?)k$/i);
  if (kMatch) return Math.round(Number(kMatch[1]) * 1000);
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function exportEmployeesData(
  employees: HrmsEmployee[],
  format: BulkExportFormat,
  options?: {
    includePayroll?: boolean;
    month?: string;
    todayKey?: string;
    overrides?: AttendanceOverrides;
    salaryConfig?: SalaryConfig;
    customComponents?: CustomSalaryComponent[];
  }
): string {
  const withPay = Boolean(
    options?.includePayroll &&
      options.month &&
      options.overrides &&
      options.salaryConfig
  );

  const enriched = employees.map((e) => {
    const pay = withPay
      ? calculateMonthlyPayroll(
          e,
          options!.month!,
          options!.overrides!,
          options!.salaryConfig!,
          options!.customComponents ?? []
        )
      : null;
    return { e, pay };
  });

  if (format === 'json') {
    return JSON.stringify(
      enriched.map(({ e, pay }) => ({
        id: e.id,
        name: e.name,
        dept: e.dept,
        role: e.role,
        shift: e.shift,
        gross: e.gross,
        ...(pay
          ? {
              paidDays: pay.attendance.paid,
              lopDays: pay.attendance.lop,
              otHours: pay.attendance.ot,
              netPay: Math.round(pay.netPay),
            }
          : {}),
      })),
      null,
      2
    );
  }

  if (format === 'text') {
    return enriched
      .map(({ e, pay }) =>
        pay
          ? `${e.id} | ${e.name} | ${e.dept} | ${e.role} | ${e.shift} | Gross $${e.gross} | Net $${Math.round(pay.netPay)}`
          : `${e.id} | ${e.name} | ${e.dept} | ${e.role} | ${e.shift} | $${e.gross}`
      )
      .join('\n');
  }

  const delim = format === 'tsv' ? '\t' : ',';
  const headers = withPay
    ? ['Emp ID', 'Name', 'Dept', 'Role', 'Shift', 'Gross', 'Paid Days', 'Unpaid', 'OT Hours', 'Net Pay']
    : ['Emp ID', 'Name', 'Dept', 'Role', 'Shift', 'Gross'];

  const rows = enriched.map(({ e, pay }) => {
    const base = [
      e.id,
      format === 'csv' ? `"${e.name.replace(/"/g, '""')}"` : e.name,
      e.dept,
      e.role,
      e.shift,
      String(e.gross),
    ];
    if (pay) {
      base.push(
        String(pay.attendance.paid),
        String(pay.attendance.lop),
        String(pay.attendance.ot),
        String(Math.round(pay.netPay))
      );
    }
    return base.join(delim);
  });

  return [headers.join(delim), ...rows].join('\n');
}

export function parseBulkStaffInput(rawInput: string): BulkEmployeeDraft[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];

  // 1. Try JSON array or object
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return validateBulkDrafts(
        list.map((item, idx) => {
          const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          const name = String(obj.name ?? obj.fullName ?? '').trim();
          const gross = parseGross(
            (obj.gross ?? obj.salary ?? obj.monthlyGross) as string | number | undefined
          );
          return {
            name,
            dept: normalizeDept(obj.dept ?? obj.department ? String(obj.dept ?? obj.department) : undefined),
            role: String(obj.role ?? obj.roleTitle ?? 'Staff').trim() || 'Staff',
            shift: normalizeShift(
              obj.shift ?? obj.shiftType ? String(obj.shift ?? obj.shiftType) : undefined
            ),
            gross,
            sourceLine: idx + 1,
            issue: !name ? 'Missing name' : gross <= 0 ? 'Gross must be > 0' : undefined,
          };
        })
      );
    } catch {
      // Fall through to text/CSV parsing
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  // Detect delimited table (TSV, CSV, Pipe, Dash)
  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes('|')
    ? '|'
    : firstLine.includes(',')
    ? ','
    : null;

  if (delimiter) {
    const firstCols = splitCsvLine(firstLine, delimiter).map((c) => c.toLowerCase());
    const hasHeader =
      firstCols.some((c) => /name|employee/.test(c)) &&
      firstCols.some((c) => /dept|department|gross|salary|role/.test(c));

    const dataLines = hasHeader ? lines.slice(1) : lines;
    const idxName = hasHeader ? firstCols.findIndex((c) => /name/.test(c)) : -1;
    const idxDept = hasHeader ? firstCols.findIndex((c) => /dept|department/.test(c)) : -1;
    const idxRole = hasHeader ? firstCols.findIndex((c) => /role|designation|title/.test(c)) : -1;
    const idxShift = hasHeader ? firstCols.findIndex((c) => /shift/.test(c)) : -1;
    const idxGross = hasHeader ? firstCols.findIndex((c) => /gross|salary|pay/.test(c)) : -1;

    return validateBulkDrafts(
      dataLines.map((line, i) => {
        const cols = splitCsvLine(line, delimiter);
        let name = '';
        let dept = 'Admin';
        let role = 'Staff';
        let shift: ShiftType = 'Day';
        let gross = 0;

        if (hasHeader) {
          name = cols[idxName] ?? '';
          dept = normalizeDept(idxDept > -1 ? cols[idxDept] : undefined);
          role = (idxRole > -1 ? cols[idxRole] : '') || 'Staff';
          shift = normalizeShift(idxShift > -1 ? cols[idxShift] : undefined);
          gross = parseGross(idxGross > -1 ? cols[idxGross] : 0);
        } else {
          // Support both [Name, Dept, Role, Shift, Gross] and [EmpID, Name, Dept, Role, Shift, Gross]
          const offset = /^E\d+$/i.test(cols[0] ?? '') ? 1 : 0;
          name = cols[offset] ?? '';
          dept = normalizeDept(cols[offset + 1]);
          role = cols[offset + 2] || 'Staff';
          const maybeShiftOrGross = cols[offset + 3] ?? '';
          if (/day|night/i.test(maybeShiftOrGross)) {
            shift = normalizeShift(maybeShiftOrGross);
            gross = parseGross(cols[offset + 4]);
          } else {
            gross = parseGross(maybeShiftOrGross || cols[offset + 4]);
          }
        }

        return {
          name: name.trim(),
          dept,
          role: role.trim() || 'Staff',
          shift,
          gross,
          sourceLine: i + (hasHeader ? 2 : 1),
          issue: !name.trim()
            ? 'Missing name'
            : gross <= 0
            ? 'Missing/invalid gross salary'
            : undefined,
        };
      })
    );
  }

  // Fallback: freeform / dash-separated natural text lines
  return validateBulkDrafts(
    lines.map((line, idx) => {
      if (line.includes(' - ')) {
        const parts = line.split(' - ').map((p) => p.trim());
        const grossMatch = line.match(/(?:\$|usd\s*)?(\d[\d,]*k?)/i);
        const gross = parseGross(parts.find((p) => /^\d|\$|usd/i.test(p)) ?? grossMatch?.[1] ?? 0);
        return {
          name: parts[0] ?? '',
          dept: normalizeDept(parts[1]),
          role: parts[2] || 'Staff',
          shift: normalizeShift(line),
          gross,
          sourceLine: idx + 1,
          issue: !parts[0] ? 'Missing name' : gross <= 0 ? 'Missing salary' : undefined,
        };
      }

      // Natural language line e.g. "Add Dr. Meera Iyer to Medical as Surgeon on Night shift salary $15000"
      const salaryMatch = line.match(/(?:\$|usd|salary|gross|pay)\s*[:=]?\s*(?:\$|usd\s*)?([\d,]+k?)/i);
      const gross = parseGross(salaryMatch?.[1] ?? 0);
      const deptMatch = KNOWN_DEPTS.find((d) =>
        new RegExp(`\\b${d}\\b`, 'i').test(line)
      );
      const roleMatch = line.match(/\bas\s+([a-z\s]+?)(?:\s+(?:on|in|for|salary|gross|\$|usd)|$)/i);
      const cleanName = line
        .replace(/^(?:add|hire|onboard)\s+/i, '')
        .replace(/\s+(?:to|in|at|as|on|salary|gross|pay|\$|usd).*$/i, '')
        .trim();

      return {
        name: cleanName,
        dept: normalizeDept(deptMatch),
        role: roleMatch?.[1]?.trim() || 'Staff',
        shift: normalizeShift(line),
        gross,
        sourceLine: idx + 1,
        issue: !cleanName ? 'Could not detect name' : gross <= 0 ? 'Missing salary' : undefined,
      };
    })
  );
}

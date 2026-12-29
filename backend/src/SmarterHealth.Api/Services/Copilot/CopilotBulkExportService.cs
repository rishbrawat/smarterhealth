using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;

namespace SmarterHealth.Api.Services.Copilot;

/// <summary>
/// Queries role-scoped bulk SQL datasets and generates CSV (with formula-injection protection)
/// or JSON export envelopes for Scopilot downloads, along with SHA-256 and file-slug helpers.
/// Registered as a scoped service via <c>AddCopilotServices()</c>.
/// </summary>
public sealed partial class CopilotBulkExportService(
    IApplicationReadDbContext readDb,
    IHrmsEmployeeRepository hrmsEmployees,
    IHrmsLeaveRepository hrmsLeaves,
    IHrmsAttendanceRepository hrmsAttendance,
    IHrmsPayrollRepository hrmsPayroll,
    ICurrentUserService currentUser,
    IConfiguration configuration)
{
    private readonly byte[] _refKey = CopilotReferenceIdFormatter.ResolveKey(configuration);
    /// <summary>Generated bulk export file artifact ready for HTTP download and auditing.</summary>
    public sealed record BulkExportArtifact(
        string Dataset,
        string Format,
        int RowCount,
        byte[] FileBytes,
        string ContentType,
        string FileName,
        string Sha256Hash);

    /// <summary>Normalizes requested bulk export format strings to <c>json</c>, <c>xlsx</c>, <c>pdf</c>, or <c>csv</c>.</summary>
    public static string NormalizeBulkExportFormat(string? rawFormat)
    {
        var normalized = rawFormat?.Trim().ToLowerInvariant() ?? "csv";
        return normalized switch
        {
            "json" => "json",
            "xlsx" or "excel" => "xlsx",
            "pdf" => "pdf",
            _ => "csv"
        };
    }

    /// <summary>Queries the specified dataset and serializes it into a hashed CSV or JSON export envelope.</summary>
    public async Task<BulkExportArtifact> BuildBulkExportAsync(
        string dataset,
        string? rawFormat,
        string actualRole,
        CancellationToken ct)
    {
        var format = NormalizeBulkExportFormat(rawFormat);
        var (columns, rows, jsonPayload) = await QueryBulkDatasetAsync(dataset, ct);
        var nowUtc = DateTime.UtcNow;
        var timestamp = nowUtc.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);

        byte[] fileBytes;
        string contentType;
        string fileName;

        if (format is "json" or "xlsx" or "pdf")
        {
            var envelope = new
            {
                dataset,
                requestedFormat = format,
                exportedAtUtc = nowUtc.ToString("O", CultureInfo.InvariantCulture),
                role = actualRole,
                rowCount = rows.Count,
                columns,
                rows = rows.Select(r => r.Select(v => v switch
                {
                    null => string.Empty,
                    DateTime dt => dt.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture),
                    DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    _ => Convert.ToString(v, CultureInfo.InvariantCulture) ?? string.Empty
                }).ToList()).ToList(),
                data = jsonPayload
            };
            fileBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(envelope, new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
                WriteIndented = format == "json"
            }));
            contentType = "application/json; charset=utf-8";
            fileName = $"{dataset}-export-{timestamp}.json";
        }
        else
        {
            var csv = new StringBuilder();
            csv.AppendLine(string.Join(',', columns.Select(EscapeCsvCell)));
            foreach (var row in rows)
            {
                csv.AppendLine(string.Join(',', row.Select(EscapeCsvCell)));
            }
            fileBytes = Encoding.UTF8.GetBytes(csv.ToString());
            contentType = "text/csv; charset=utf-8";
            fileName = $"{dataset}-export-{timestamp}.csv";
        }

        var fileHash = ComputeSha256Hex(fileBytes);
        return new BulkExportArtifact(
            Dataset: dataset,
            Format: format,
            RowCount: rows.Count,
            FileBytes: fileBytes,
            ContentType: contentType,
            FileName: fileName,
            Sha256Hash: fileHash);
    }

    /// <summary>Loads tabular columns, rows, and structured JSON payload for the requested bulk dataset.</summary>
    public async Task<(IReadOnlyList<string> Columns, IReadOnlyList<IReadOnlyList<object?>> Rows, object JsonPayload)> QueryBulkDatasetAsync(
        string dataset,
        CancellationToken ct)
    {
        switch (dataset)
        {
            case "patients":
            {
                var patients = await readDb.Patients
                    .OrderBy(p => p.MRN)
                    .ToListAsync(ct);

                string[] cols =
                [
                    "mrn", "firstName", "middleName", "lastName", "dateOfBirth", "gender",
                    "phone", "email", "bloodGroup", "allergies", "city", "stateProvince", "postalCode",
                    "country", "primaryInsuranceProvider", "insurancePolicyNumber", "registrationSource",
                    "isActive", "createdAt", "updatedAt"
                ];
                var rows = patients.Select(p => (IReadOnlyList<object?>)
                [
                    p.MRN, p.FirstName, p.MiddleName, p.LastName, p.DateOfBirth, p.Gender,
                    p.Contact.Phone, p.Contact.Email, p.BloodGroup, p.Allergies, p.ResidentialAddress.City,
                    p.ResidentialAddress.StateProvince, p.ResidentialAddress.PostalCode, p.ResidentialAddress.Country,
                    p.Insurance.PrimaryProvider, p.Insurance.PolicyNumber, p.RegistrationSource,
                    p.IsActive, AsUtc(p.CreatedAt), AsUtc(p.UpdatedAt)
                ]).ToList();
                var json = patients.Select(p => new
                {
                    p.MRN, p.FirstName, p.MiddleName, p.LastName,
                    dateOfBirth = p.DateOfBirth.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    p.Gender, phone = p.Contact.Phone, email = p.Contact.Email,
                    p.BloodGroup, p.Allergies,
                    city = p.ResidentialAddress.City, stateProvince = p.ResidentialAddress.StateProvince,
                    postalCode = p.ResidentialAddress.PostalCode, country = p.ResidentialAddress.Country,
                    primaryInsuranceProvider = p.Insurance.PrimaryProvider,
                    insurancePolicyNumber = p.Insurance.PolicyNumber,
                    p.RegistrationSource, p.IsActive,
                    createdAt = AsUtc(p.CreatedAt), updatedAt = AsUtc(p.UpdatedAt)
                }).ToList();
                return (cols, rows, json);
            }

            case "preauths":
            {
                var items = await readDb.PreAuthorizations
                    .Join(readDb.Patients,
                        pa => pa.PatientId,
                        p => p.PatientId,
                        (pa, p) => new { pa, p.MRN, PatientName = p.FirstName + " " + p.LastName })
                    .OrderByDescending(x => x.pa.CreatedAt)
                    .ToListAsync(ct);

                string[] cols =
                [
                    "referenceNumber", "patientMrn", "patientName",
                    "insuranceProvider", "policyNumber", "requestingPhysician", "facilityName",
                    "diagnosisCode", "diagnosisDescription", "procedureCode", "procedureDescription",
                    "requestedServiceDate", "urgencyLevel", "estimatedCost", "status",
                    "payerAuthorizationCode", "createdAt", "updatedAt"
                ];
                var rows = items.Select(x => (IReadOnlyList<object?>)
                [
                    x.pa.ReferenceNumber, x.MRN, x.PatientName,
                    x.pa.InsuranceProvider, x.pa.PolicyNumber, x.pa.RequestingPhysician, x.pa.FacilityName,
                    x.pa.DiagnosisCode, x.pa.DiagnosisDescription, x.pa.ProcedureCode, x.pa.ProcedureDescription,
                    x.pa.RequestedServiceDate, x.pa.UrgencyLevel, x.pa.EstimatedCost, x.pa.Status,
                    x.pa.PayerAuthorizationCode, AsUtc(x.pa.CreatedAt), AsUtc(x.pa.UpdatedAt)
                ]).ToList();
                var json = items.Select(x => new
                {
                    x.pa.ReferenceNumber, patientMrn = x.MRN, patientName = x.PatientName,
                    x.pa.InsuranceProvider, x.pa.PolicyNumber, x.pa.RequestingPhysician, x.pa.FacilityName,
                    x.pa.DiagnosisCode, x.pa.DiagnosisDescription, x.pa.ProcedureCode, x.pa.ProcedureDescription,
                    requestedServiceDate = x.pa.RequestedServiceDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    x.pa.UrgencyLevel, x.pa.EstimatedCost, x.pa.Status,
                    x.pa.PayerAuthorizationCode,
                    createdAt = AsUtc(x.pa.CreatedAt), updatedAt = AsUtc(x.pa.UpdatedAt)
                }).ToList();
                return (cols, rows, json);
            }

            case "users":
            {
                var users = await readDb.Users
                    .Include(u => u.Role)
                    .OrderBy(u => u.Email)
                    .ToListAsync(ct);

                string[] cols = ["userRef", "fullName", "email", "role", "department", "isActive", "createdAt"];
                var rows = users.Select(u => (IReadOnlyList<object?>)
                [
                    FormatUserRef(u.UserId), u.FullName, u.Email, u.Role.RoleName, u.Department, u.IsActive, AsUtc(u.CreatedAt)
                ]).ToList();
                var json = users.Select(u => new
                {
                    userRef = FormatUserRef(u.UserId), u.FullName, u.Email, role = u.Role.RoleName,
                    u.Department, u.IsActive, createdAt = AsUtc(u.CreatedAt)
                }).ToList();
                return (cols, rows, json);
            }

            case "hrms_employees":
            {
                var emps = await hrmsEmployees.GetActiveEmployeesAsync(ct);
                string[] cols = ["employeeCode", "fullName", "departmentName", "roleTitle", "shiftType", "monthlyGross", "isActive", "createdAt"];
                var rows = emps.Select(e => (IReadOnlyList<object?>)
                [
                    e.EmployeeCode, e.FullName, e.DepartmentName, e.RoleTitle, e.ShiftType, e.MonthlyGross, e.IsActive, AsUtc(e.CreatedAt)
                ]).ToList();
                var json = emps.Select(e => new
                {
                    e.EmployeeCode, e.FullName, e.DepartmentName, e.RoleTitle, e.ShiftType, e.MonthlyGross, e.IsActive,
                    createdAt = AsUtc(e.CreatedAt)
                }).ToList();
                return (cols, rows, json);
            }

            case "hrms_leaves":
            {
                var leaves = await hrmsLeaves.GetLeavesAsync(top: null, ct);
                string[] cols = ["leaveRef", "employeeCode", "employeeName", "leaveType", "fromDate", "toDate", "reason", "status", "createdAt"];
                var rows = leaves.Select(l => (IReadOnlyList<object?>)
                [
                    FormatLeaveRef(l.LeaveRequestId), l.EmployeeCode, l.EmployeeName, l.LeaveType, l.FromDate, l.ToDate, l.Reason, l.Status, AsUtc(l.CreatedAt)
                ]).ToList();
                var json = leaves.Select(l => new
                {
                    leaveRef = FormatLeaveRef(l.LeaveRequestId), l.EmployeeCode, l.EmployeeName, l.LeaveType,
                    fromDate = l.FromDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    toDate = l.ToDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    l.Reason, l.Status, createdAt = AsUtc(l.CreatedAt)
                }).ToList();
                return (cols, rows, json);
            }

            case "hrms_attendance":
            {
                var records = await hrmsAttendance.GetAttendanceAsync(null, null, ct);
                string[] cols = ["attendanceRef", "employeeCode", "attendanceDate", "status", "checkInTime", "checkOutTime", "hoursWorked", "isLate", "isManual"];
                var rows = records.Select(r => (IReadOnlyList<object?>)
                [
                    FormatAttendanceRef(r.AttendanceId), r.EmployeeCode, r.AttendanceDate, r.Status,
                    r.CheckInTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
                    r.CheckOutTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
                    r.HoursWorked, r.IsLate, r.IsManual
                ]).ToList();
                var json = records.Select(r => new
                {
                    attendanceRef = FormatAttendanceRef(r.AttendanceId), r.EmployeeCode,
                    attendanceDate = r.AttendanceDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    r.Status,
                    checkInTime = r.CheckInTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
                    checkOutTime = r.CheckOutTime?.ToString("HH:mm", CultureInfo.InvariantCulture),
                    r.HoursWorked, r.IsLate, r.IsManual
                }).ToList();
                return (cols, rows, json);
            }

            case "hrms_payroll":
            {
                var statuses = await hrmsPayroll.GetPayrollStatusesAsync(ct);
                string[] cols = ["payMonth", "status"];
                var ordered = statuses.OrderByDescending(kvp => kvp.Key, StringComparer.Ordinal).ToList();
                var rows = ordered.Select(kvp => (IReadOnlyList<object?>)[kvp.Key, kvp.Value]).ToList();
                var json = ordered.Select(kvp => new { payMonth = kvp.Key, status = kvp.Value }).ToList();
                return (cols, rows, json);
            }

            case "my_records":
            default:
            {
                var email = currentUser.Email?.Trim().ToLowerInvariant();
                var patient = string.IsNullOrWhiteSpace(email)
                    ? null
                    : await readDb.Patients.FirstOrDefaultAsync(p => p.IsActive && p.Contact.Email == email, ct);

                if (patient is null)
                {
                    string[] emptyCols = ["recordType", "reference", "summary", "status", "date"];
                    return (emptyCols, [], new { profile = (object?)null, preAuthorizations = Array.Empty<object>() });
                }

                var preAuths = await readDb.PreAuthorizations
                    .Where(pa => pa.PatientId == patient.PatientId)
                    .OrderByDescending(pa => pa.CreatedAt)
                    .ToListAsync(ct);

                string[] cols = ["recordType", "reference", "summary", "status", "date"];
                var rows = new List<IReadOnlyList<object?>>
                {
                    new object?[]
                    {
                        "Patient Profile",
                        patient.MRN,
                        $"{patient.FirstName} {patient.LastName} | DOB {patient.DateOfBirth:yyyy-MM-dd} | Insurance {patient.Insurance.PrimaryProvider ?? "None"}",
                        "Active",
                        AsUtc(patient.UpdatedAt)
                    }
                };
                foreach (var pa in preAuths)
                {
                    rows.Add(new object?[]
                    {
                        "Pre-Authorization",
                        pa.ReferenceNumber,
                        $"{pa.ProcedureCode} - {pa.ProcedureDescription} ({pa.UrgencyLevel})",
                        pa.Status,
                        AsUtc(pa.CreatedAt)
                    });
                }

                var json = new
                {
                    profile = new
                    {
                        patient.MRN,
                        patient.FirstName,
                        patient.LastName,
                        dateOfBirth = patient.DateOfBirth.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                        patient.Gender,
                        phone = patient.Contact.Phone,
                        email = patient.Contact.Email,
                        patient.BloodGroup,
                        patient.Allergies,
                        primaryInsuranceProvider = patient.Insurance.PrimaryProvider,
                        insurancePolicyNumber = patient.Insurance.PolicyNumber
                    },
                    preAuthorizations = preAuths.Select(pa => new
                    {
                        pa.ReferenceNumber,
                        pa.ProcedureCode,
                        pa.ProcedureDescription,
                        pa.DiagnosisCode,
                        pa.DiagnosisDescription,
                        pa.UrgencyLevel,
                        pa.Status,
                        requestedServiceDate = pa.RequestedServiceDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                        createdAt = AsUtc(pa.CreatedAt)
                    }).ToList()
                };
                return (cols, rows, json);
            }
        }
    }

    /// <summary>Formats and escapes a single CSV cell with formula-injection protection.</summary>
    public static string EscapeCsvCell(object? raw)
    {
        var s = raw switch
        {
            null => string.Empty,
            DateTime dt => AsUtc(dt).ToString("O", CultureInfo.InvariantCulture),
            DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            bool b => b ? "true" : "false",
            IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
            _ => raw.ToString() ?? string.Empty
        };

        // CSV formula injection protection
        if (s.Length > 0 && s[0] is '=' or '+' or '-' or '@' or '\t' or '\r')
        {
            s = "'" + s;
        }

        if (s.Contains('"') || s.Contains(',') || s.Contains('\n') || s.Contains('\r'))
        {
            return "\"" + s.Replace("\"", "\"\"") + "\"";
        }

        return s;
    }

    private string FormatUserRef(Guid userId) =>
        CopilotReferenceIdFormatter.Format("USR", "user", userId.ToString("N"), _refKey);

    private string FormatLeaveRef(int leaveRequestId) =>
        CopilotReferenceIdFormatter.Format("LV", "leave", leaveRequestId.ToString(CultureInfo.InvariantCulture), _refKey);

    private string FormatAttendanceRef(int attendanceId) =>
        CopilotReferenceIdFormatter.Format("ATT", "attendance", attendanceId.ToString(CultureInfo.InvariantCulture), _refKey);

    /// <summary>Computes a lowercase hexadecimal SHA-256 digest of the supplied bytes.</summary>
    public static string ComputeSha256Hex(byte[] bytes) =>
        Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    /// <summary>Builds a safe lowercase filename slug from a report title.</summary>
    public static string BuildFileSlug(string title)
    {
        var slug = NonSlugRegex().Replace(title.ToLowerInvariant(), "-").Trim('-');
        return string.IsNullOrWhiteSpace(slug) ? "scopilot-report" : (slug.Length > 48 ? slug[..48].TrimEnd('-') : slug);
    }

    /// <summary>Ensures a <see cref="DateTime"/> value is tagged with <see cref="DateTimeKind.Utc"/>.</summary>
    public static DateTime AsUtc(DateTime value) =>
        value.Kind == DateTimeKind.Utc ? value : DateTime.SpecifyKind(value, DateTimeKind.Utc);

    /// <summary>Ensures a nullable <see cref="DateTime"/> value is tagged with <see cref="DateTimeKind.Utc"/>.</summary>
    public static DateTime? AsUtc(DateTime? value) =>
        value.HasValue ? AsUtc(value.Value) : null;

    [GeneratedRegex(@"[^a-z0-9]+")]
    private static partial Regex NonSlugRegex();
}

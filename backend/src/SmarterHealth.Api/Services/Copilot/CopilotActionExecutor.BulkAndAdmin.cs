using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Services;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Application.Common.Behaviors;
using SmarterHealth.Application.Features.Auth;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services.Copilot;

public sealed partial class CopilotActionExecutor
{
    private async Task<ExecutionOutcome> ExecuteBulkRegisterPatientsAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var itemsJson = GetParam(p, "itemsJson");
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return new ExecutionOutcome(false, "itemsJson is required (JSON array of patient objects).");
        }

        List<Dictionary<string, JsonElement>>? rawItems;
        try
        {
            rawItems = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(itemsJson);
        }
        catch (Exception)
        {
            return new ExecutionOutcome(false, "itemsJson must be a valid JSON array.");
        }

        if (rawItems is null || rawItems.Count == 0)
        {
            return new ExecutionOutcome(false, "itemsJson must contain at least one patient.");
        }

        if (rawItems.Count > MaxBulkPatients)
        {
            return new ExecutionOutcome(false, $"Bulk registration is limited to {MaxBulkPatients} patients per request.");
        }

        var created = new List<object>();
        var errors = new List<string>();
        string? firstPatientId = null;
        string? firstMrn = null;

        for (var i = 0; i < rawItems.Count; i++)
        {
            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var kvp in rawItems[i])
            {
                var strVal = kvp.Value.ValueKind == JsonValueKind.String
                    ? kvp.Value.GetString()
                    : kvp.Value.ToString();
                if (!string.IsNullOrWhiteSpace(strVal))
                {
                    dict[kvp.Key.Trim()] = strVal.Trim();
                }
            }

            try
            {
                var res = await ExecuteRegisterPatientAsync(dict, ct);
                if (res.Success)
                {
                    created.Add(new
                    {
                        index = i + 1,
                        mrn = res.ResolvedTargetId,
                        patientId = res.Outputs?.GetValueOrDefault("patientId"),
                        message = res.Message
                    });
                    firstPatientId ??= res.Outputs?.GetValueOrDefault("patientId");
                    firstMrn ??= res.ResolvedTargetId;
                }
                else
                {
                    errors.Add($"Row {i + 1}: {res.Message}");
                }
            }
            catch (ValidationException vex)
            {
                errors.Add($"Row {i + 1}: {string.Join("; ", vex.Errors.SelectMany(e => e.Value).Distinct())}");
            }
        }

        if (created.Count == 0)
        {
            return new ExecutionOutcome(false, $"No patients registered. {string.Join(" | ", errors.Take(5))}");
        }

        var outputs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["createdCount"] = created.Count.ToString(CultureInfo.InvariantCulture)
        };
        if (!string.IsNullOrWhiteSpace(firstPatientId)) outputs["patientId"] = firstPatientId;
        if (!string.IsNullOrWhiteSpace(firstMrn)) outputs["mrn"] = firstMrn;

        var msg = errors.Count == 0
            ? $"Registered {created.Count} patient(s)."
            : $"Registered {created.Count} of {rawItems.Count} patient(s); {errors.Count} failed ({string.Join(" | ", errors.Take(3))}).";

        return new ExecutionOutcome(true, msg, new { createdCount = created.Count, failedCount = errors.Count, created, errors }, firstMrn, outputs);
    }

    private async Task<ExecutionOutcome> ExecuteBulkCreateEmployeesAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var itemsJson = GetParam(p, "itemsJson");
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return new ExecutionOutcome(false, "itemsJson is required (JSON array of employee objects).");
        }

        List<Dictionary<string, JsonElement>>? rawItems;
        try
        {
            rawItems = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(itemsJson);
        }
        catch (Exception)
        {
            return new ExecutionOutcome(false, "itemsJson must be a valid JSON array.");
        }

        if (rawItems is null || rawItems.Count == 0)
        {
            return new ExecutionOutcome(false, "itemsJson must contain at least one employee.");
        }

        if (rawItems.Count > MaxBulkEmployees)
        {
            return new ExecutionOutcome(false, $"Bulk employee creation is limited to {MaxBulkEmployees} staff per request.");
        }

        var writeItems = new List<HrmsEmployeeWriteItem>(rawItems.Count);
        var errors = new List<string>();
        for (var i = 0; i < rawItems.Count; i++)
        {
            var row = rawItems[i];
            var fullName = ReadJsonString(row, "fullName") ?? ReadJsonString(row, "name");
            var dept = ReadJsonString(row, "departmentName") ?? ReadJsonString(row, "dept") ?? "Admin";
            var roleTitle = ReadJsonString(row, "roleTitle") ?? ReadJsonString(row, "role") ?? "Staff";
            var rawShift = ReadJsonString(row, "shiftType") ?? ReadJsonString(row, "shift");
            var rawGross = ReadJsonString(row, "monthlyGross") ?? ReadJsonString(row, "gross");

            if (string.IsNullOrWhiteSpace(fullName) || fullName.Length < MinEmployeeNameLength || fullName.Length > MaxEmployeeNameLength)
            {
                errors.Add($"Row {i + 1}: fullName must be {MinEmployeeNameLength}..{MaxEmployeeNameLength} characters.");
                continue;
            }

            if (string.IsNullOrWhiteSpace(dept) || dept.Length > MaxDepartmentLength)
            {
                errors.Add($"Row {i + 1}: departmentName must be non-empty and at most {MaxDepartmentLength} characters.");
                continue;
            }

            if (roleTitle.Length > MaxRoleTitleLength)
            {
                errors.Add($"Row {i + 1}: roleTitle must be at most {MaxRoleTitleLength} characters.");
                continue;
            }

            if (!TryNormalizeStrictShift(rawShift, defaultToDay: true, out var shift))
            {
                errors.Add($"Row {i + 1}: shiftType must be strictly 'Day' or 'Night'.");
                continue;
            }

            if (ParseCurrencyAmount(rawGross) is not { } gross || gross <= 0)
            {
                errors.Add($"Row {i + 1}: monthlyGross must be a positive number.");
                continue;
            }

            if (gross > MaxEmployeeGross)
            {
                errors.Add($"Row {i + 1}: monthlyGross cannot exceed ${MaxEmployeeGross:N0}.");
                continue;
            }

            if (gross > MaxAllowedMonthlyGrossUsd)
            {
                errors.Add($"Row {i + 1}: monthlyGross (${gross:N0}) exceeds the ${MaxAllowedMonthlyGrossUsd:N0}/month Scopilot limit.");
                continue;
            }

            writeItems.Add(new HrmsEmployeeWriteItem(fullName, dept, roleTitle, shift, gross));
        }

        if (errors.Count > 0)
        {
            return new ExecutionOutcome(
                false,
                $"Bulk employee validation failed for {errors.Count} row(s): {string.Join(" | ", errors.Take(5))}");
        }

        if (writeItems.Count == 0)
        {
            return new ExecutionOutcome(false, "No valid employee entries found (fullName and positive monthlyGross required).");
        }

        var created = await hrmsEmployees.BulkCreateEmployeesAsync(writeItems, ct);
        var first = created.FirstOrDefault();
        var outputs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["createdCount"] = created.Count.ToString(CultureInfo.InvariantCulture)
        };
        if (first is not null)
        {
            outputs["employeeId"] = first.EmployeeId.ToString(CultureInfo.InvariantCulture);
            outputs["employeeCode"] = first.EmployeeCode;
        }

        return new ExecutionOutcome(
            true,
            $"Created {created.Count} HRMS employee(s).",
            created,
            first?.EmployeeCode,
            outputs);
    }

    private async Task<ExecutionOutcome> ExecuteBulkUpsertAttendanceAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var itemsJson = GetParam(p, "itemsJson");
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return new ExecutionOutcome(false, "itemsJson is required (JSON array of attendance objects).");
        }

        List<Dictionary<string, JsonElement>>? rawItems;
        try
        {
            rawItems = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(itemsJson);
        }
        catch (Exception)
        {
            return new ExecutionOutcome(false, "itemsJson must be a valid JSON array.");
        }

        if (rawItems is null || rawItems.Count == 0)
        {
            return new ExecutionOutcome(false, "itemsJson must contain at least one attendance entry.");
        }

        if (rawItems.Count > MaxBulkAttendance)
        {
            return new ExecutionOutcome(false, $"Bulk attendance is limited to {MaxBulkAttendance} rows per request.");
        }

        var requestedCodes = rawItems
            .Select(r => ReadJsonString(r, "employeeCode"))
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c!.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var empList = await hrmsEmployees.GetEmployeesByCodesAsync(requestedCodes, ct);
        var empByCode = empList.ToDictionary(e => e.EmployeeCode, StringComparer.OrdinalIgnoreCase);

        var validated = new List<HrmsAttendanceWriteItem>(rawItems.Count);
        var errors = new List<string>();
        var todayUtc = DateOnly.FromDateTime(DateTime.UtcNow);

        for (var i = 0; i < rawItems.Count; i++)
        {
            var row = rawItems[i];
            var empCode = ReadJsonString(row, "employeeCode");
            var rawDate = ReadJsonString(row, "date");
            var rawSt = ReadJsonString(row, "st") ?? ReadJsonString(row, "status");
            var status = CopilotActionCatalog.NormalizeAttendanceStatus(rawSt);

            if (string.IsNullOrWhiteSpace(empCode) || !empByCode.TryGetValue(empCode.Trim(), out var employee))
            {
                errors.Add($"Row {i + 1}: employee '{empCode ?? "missing"}' not found.");
                continue;
            }

            if (!TryParseDate(rawDate, out var date))
            {
                errors.Add($"Row {i + 1}: date must be a valid calendar date in yyyy-MM-dd format.");
                continue;
            }

            if (date > todayUtc)
            {
                errors.Add($"Row {i + 1}: future date ({date:yyyy-MM-dd}) is not allowed.");
                continue;
            }

            if (date.DayOfWeek == DayOfWeek.Sunday)
            {
                errors.Add($"Row {i + 1}: Sunday ({date:yyyy-MM-dd}) attendance is not allowed.");
                continue;
            }

            if (status is null)
            {
                errors.Add($"Row {i + 1}: status must be one of P, A, H, L, WO, HO.");
                continue;
            }

            if (!TryValidateAttendanceTimes(ReadJsonString(row, "inT"), ReadJsonString(row, "out"), out var inTime, out var outTime, out var timeError))
            {
                errors.Add($"Row {i + 1}: {timeError}");
                continue;
            }

            if (!TryValidateAttendanceHours(ReadJsonString(row, "hrs"), status, out var hoursWorked, out var hrsError))
            {
                errors.Add($"Row {i + 1}: {hrsError}");
                continue;
            }

            var rawLate = ReadJsonString(row, "late");
            var isLate = false;
            if (!string.IsNullOrWhiteSpace(rawLate) && !bool.TryParse(rawLate, out isLate))
            {
                errors.Add($"Row {i + 1}: late must be 'true' or 'false'.");
                continue;
            }

            validated.Add(new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                inTime,
                outTime,
                hoursWorked,
                isLate,
                IsManual: true));
        }

        if (errors.Count > 0)
        {
            return new ExecutionOutcome(
                false,
                $"Bulk attendance validation failed for {errors.Count} row(s): {string.Join(" | ", errors.Take(5))}");
        }

        if (validated.Count == 0)
        {
            return new ExecutionOutcome(false, "No valid attendance rows found (valid employeeCode, date, and st required).");
        }

        var payMonths = validated
            .Select(v => v.AttendanceDate.ToString("yyyy-MM", CultureInfo.InvariantCulture))
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (await hrmsPayroll.AnyPayrollLockedAsync(payMonths, ct))
        {
            return new ExecutionOutcome(false, "Attendance is locked for one or more target months — unlock payroll first.");
        }

        var saved = await hrmsAttendance.BulkUpsertAttendanceAsync(validated, ct);
        return new ExecutionOutcome(
            true,
            $"Updated {saved.Count} attendance record(s).",
            saved,
            saved.FirstOrDefault()?.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["updatedCount"] = saved.Count.ToString(CultureInfo.InvariantCulture)
            });
    }

    private async Task<ExecutionOutcome> ExecuteRegisterUserAsync(
        IReadOnlyDictionary<string, string> p,
        string actualRole,
        string? clientIp,
        CancellationToken ct)
    {
        if (!string.Equals(actualRole, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(false, "Only Administrators can register new user accounts.");
        }

        var fullName = GetParam(p, "fullName");
        var email = GetParam(p, "email");
        var password = GetParam(p, "password");
        var role = CopilotActionCatalog.NormalizeUserRole(GetParam(p, "role"));
        var department = GetParam(p, "department");

        if (string.IsNullOrWhiteSpace(fullName) || string.IsNullOrWhiteSpace(email))
        {
            return new ExecutionOutcome(false, "fullName and email are required.");
        }

        if (fullName.Length < 2 || fullName.Length > 150)
        {
            return new ExecutionOutcome(false, "fullName must be between 2 and 150 characters.");
        }

        if (email.Length > 256)
        {
            return new ExecutionOutcome(false, "email must be at most 256 characters.");
        }

        if (string.IsNullOrWhiteSpace(password) || password.Length < 8)
        {
            return new ExecutionOutcome(false, "password must be at least 8 characters.");
        }

        if (role is null || !UserRoles.All.Contains(role))
        {
            return new ExecutionOutcome(false, "role must be one of: Admin, Doctor, FrontDesk, Patient.");
        }

        var result = await sender.Send(new RegisterUserCommand(
            FullName: fullName,
            Email: email,
            Password: password,
            Role: role,
            Department: department,
            ClientIp: clientIp), ct);

        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to register user account.");
        }

        // Security: never expose accessToken, refreshToken, or password in ResultData / Audit!
        var u = result.Value.Response.User;
        var safeUser = new
        {
            userId = u.UserId,
            fullName = u.FullName,
            email = u.Email,
            role = u.Role,
            department = u.Department,
            createdAt = CopilotBulkExportService.AsUtc(u.CreatedAt)
        };

        return new ExecutionOutcome(
            true,
            $"Registered {u.Role} account for {u.FullName} ({u.Email}).",
            safeUser,
            u.Email,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["userId"] = u.UserId.ToString(),
                ["email"] = u.Email
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdateUserRoleAsync(
        IReadOnlyDictionary<string, string> p,
        string actualRole,
        CancellationToken ct)
    {
        if (!string.Equals(actualRole, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(false, "Only Administrators can update user roles.");
        }

        var roleName = CopilotActionCatalog.NormalizeUserRole(GetParam(p, "role"));
        if (roleName is null || !UserRoles.All.Contains(roleName))
        {
            return new ExecutionOutcome(false, "role must be one of: Admin, Doctor, FrontDesk, Patient.");
        }

        var targetUser = await FindMutableUserAsync(p, ct);
        if (targetUser is null)
        {
            return new ExecutionOutcome(false, "Target user account was not found (provide a valid email or userId).");
        }

        if (currentUser.UserId.HasValue &&
            targetUser.UserId == currentUser.UserId.Value &&
            !string.Equals(roleName, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(false, "You cannot remove your own Administrator role.");
        }

        var targetRole = await writeDb.Roles
            .FirstOrDefaultAsync(r => r.RoleName == roleName, ct);
        if (targetRole is null)
        {
            return new ExecutionOutcome(false, $"Role '{roleName}' does not exist in the database.");
        }

        var hasDepartment = p.TryGetValue("department", out var rawDept);
        var previousRole = targetUser.Role?.RoleName ?? "Unknown";
        targetUser.ChangeRole(targetRole.RoleId, rawDept, updateDepartment: hasDepartment);
        await writeDb.SaveChangesAsync(ct);

        var summary = new
        {
            email = targetUser.Email,
            fullName = targetUser.FullName,
            previousRole,
            role = targetRole.RoleName,
            department = targetUser.Department,
            isActive = targetUser.IsActive
        };

        return new ExecutionOutcome(
            true,
            $"Updated {targetUser.FullName} ({targetUser.Email}) role from {previousRole} to {targetRole.RoleName}.",
            summary,
            targetUser.Email,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["email"] = targetUser.Email,
                ["role"] = targetRole.RoleName
            });
    }

    private async Task<ExecutionOutcome> ExecuteSetUserStatusAsync(
        IReadOnlyDictionary<string, string> p,
        string actualRole,
        CancellationToken ct)
    {
        if (!string.Equals(actualRole, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(false, "Only Administrators can activate or deactivate user accounts.");
        }

        var rawActive = GetParam(p, "isActive");
        if (!bool.TryParse(rawActive, out var isActive))
        {
            return new ExecutionOutcome(false, "isActive must be 'true' or 'false'.");
        }

        var targetUser = await FindMutableUserAsync(p, ct);
        if (targetUser is null)
        {
            return new ExecutionOutcome(false, "Target user account was not found (provide a valid email or userId).");
        }

        if (!isActive && currentUser.UserId.HasValue && targetUser.UserId == currentUser.UserId.Value)
        {
            return new ExecutionOutcome(false, "You cannot deactivate your own account.");
        }

        targetUser.SetActive(isActive);
        await writeDb.SaveChangesAsync(ct);

        var stateLabel = isActive ? "Activated" : "Deactivated";
        return new ExecutionOutcome(
            true,
            $"{stateLabel} account for {targetUser.FullName} ({targetUser.Email}).",
            new
            {
                email = targetUser.Email,
                fullName = targetUser.FullName,
                role = targetUser.Role?.RoleName,
                isActive = targetUser.IsActive
            },
            targetUser.Email,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["email"] = targetUser.Email,
                ["isActive"] = targetUser.IsActive ? "true" : "false"
            });
    }

    private async Task<User?> FindMutableUserAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var email = GetParam(p, "email")?.Trim().ToLowerInvariant();
        if (!string.IsNullOrWhiteSpace(email))
        {
            return await writeDb.Users
                .Include(u => u.Role)
                .FirstOrDefaultAsync(u => u.Email == email, ct);
        }

        var rawId = GetParam(p, "userId");
        if (Guid.TryParse(rawId, out var userId))
        {
            return await writeDb.Users
                .Include(u => u.Role)
                .FirstOrDefaultAsync(u => u.UserId == userId, ct);
        }

        return null;
    }

    private Task<ExecutionOutcome> ExecutePrepareBulkExportAsync(
        IReadOnlyDictionary<string, string> p,
        string actualRole,
        string effectiveRole)
    {
        var dataset = GetParam(p, "dataset")?.ToLowerInvariant();
        var format = CopilotBulkExportService.NormalizeBulkExportFormat(GetParam(p, "format"));

        if (!CopilotActionCatalog.IsBulkDatasetAllowed(dataset, actualRole) ||
            !CopilotActionCatalog.IsBulkDatasetAllowed(dataset, effectiveRole))
        {
            return Task.FromResult(new ExecutionOutcome(
                false,
                $"Dataset '{dataset}' is not permitted for role '{actualRole}'."));
        }

        return Task.FromResult(new ExecutionOutcome(
            true,
            $"Ready to download full '{dataset}' dataset as {format.ToUpperInvariant()}.",
            new { dataset, format, downloadUrl = "/api/ai/copilot/export-bulk" },
            dataset,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["dataset"] = dataset!,
                ["format"] = format
            }));
    }
}

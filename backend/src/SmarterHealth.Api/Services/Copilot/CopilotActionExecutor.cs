using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Services;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Api.Services.Copilot;

/// <summary>
/// Dispatches validated Scopilot write-action proposals to existing CQRS commands and Dapper repositories.
/// Registered as a scoped service via <c>AddCopilotServices()</c>.
/// </summary>
public sealed partial class CopilotActionExecutor(
    ISender sender,
    IApplicationReadDbContext readDb,
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser,
    IHrmsEmployeeRepository hrmsEmployees,
    IHrmsLeaveRepository hrmsLeaves,
    IHrmsAttendanceRepository hrmsAttendance,
    IHrmsPayrollRepository hrmsPayroll)
{
    private const int MaxBulkPatients = 50;
    private const int MaxBulkEmployees = 50;
    private const int MaxBulkAttendance = 200;

    /// <summary>Maximum monthly gross salary (USD) permitted when creating employees through Scopilot.</summary>
    public const decimal MaxAllowedMonthlyGrossUsd = 250_000m;

    private const decimal MaxEmployeeGross = 10_000_000m; // USD hard sanity ceiling ($10,000,000/month)
    private const decimal MaxPreAuthEstimatedCost = 10_000_000m; // USD hard sanity ceiling ($10,000,000)
    private const int MinEmployeeNameLength = 2;
    private const int MaxEmployeeNameLength = 150;
    private const int MaxDepartmentLength = 80;
    private const int MaxRoleTitleLength = 80;
    private const int MaxLeaveDurationDays = 365;
    private const int MaxLeaveReasonLength = 300;

    /// <summary>Outcome produced by executing a single Scopilot action proposal.</summary>
    public sealed record ExecutionOutcome(
        bool Success,
        string Message,
        object? ResultData = null,
        string? ResolvedTargetId = null,
        Dictionary<string, string>? Outputs = null);

    /// <summary>Routes a sanitized proposal to its corresponding domain command or repository handler.</summary>
    public Task<ExecutionOutcome> DispatchActionAsync(
        CopilotActionProposalDto proposal,
        string actualRole,
        string effectiveRole,
        string? clientIp,
        CancellationToken ct) =>
        proposal.ActionType switch
        {
            CopilotActionCatalog.PreAuthCreate => ExecuteCreatePreAuthAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PreAuthUpdateStatus => ExecuteUpdatePreAuthStatusAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientRegister => ExecuteRegisterPatientAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientBulkRegister => ExecuteBulkRegisterPatientsAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientUpdate => ExecuteUpdatePatientAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientDeactivate => ExecuteDeactivatePatientAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsEmployeeCreate => ExecuteCreateEmployeeAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsEmployeeBulkCreate => ExecuteBulkCreateEmployeesAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsEmployeeUpdate => ExecuteUpdateEmployeeAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsLeaveCreate => ExecuteCreateLeaveAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsLeaveDecide => ExecuteDecideLeaveAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsAttendanceUpsert => ExecuteUpsertAttendanceAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsAttendanceBulkUpsert => ExecuteBulkUpsertAttendanceAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsPayrollUpdateStatus => ExecuteUpdatePayrollStatusAsync(proposal.Parameters, ct),
            CopilotActionCatalog.AdminUserRegister => ExecuteRegisterUserAsync(proposal.Parameters, actualRole, clientIp, ct),
            CopilotActionCatalog.AdminUserUpdateRole => ExecuteUpdateUserRoleAsync(proposal.Parameters, actualRole, ct),
            CopilotActionCatalog.AdminUserSetStatus => ExecuteSetUserStatusAsync(proposal.Parameters, actualRole, ct),
            CopilotActionCatalog.ExportBulk => ExecutePrepareBulkExportAsync(proposal.Parameters, actualRole, effectiveRole),
            _ => Task.FromResult(new ExecutionOutcome(false, $"Unsupported action type '{proposal.ActionType}'."))
        };

    /// <summary>
    /// Strips USD currency symbols and decorators (<c>$</c>, <c>USD</c>), grouping commas,
    /// and whitespace so numeric amounts can be parsed consistently while rejecting non-USD currencies.
    /// </summary>
    public static string StripCurrencyDecorators(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        return CurrencyDecoratorRegex().Replace(raw, string.Empty).Trim();
    }

    /// <summary>
    /// Strips currency decorators and parses a numeric amount using invariant decimal formatting.
    /// Returns <c>null</c> when <paramref name="raw"/> is empty or cannot be parsed as a valid number.
    /// </summary>
    public static decimal? ParseCurrencyAmount(string? raw)
    {
        var cleaned = StripCurrencyDecorators(raw);
        if (string.IsNullOrWhiteSpace(cleaned))
        {
            return null;
        }

        return decimal.TryParse(cleaned, NumberStyles.Number, CultureInfo.InvariantCulture, out var amount)
            ? amount
            : null;
    }

    private async Task<Patient?> FindPatientAsync(string? patientIdRaw, string? mrnRaw, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(patientIdRaw) && Guid.TryParse(patientIdRaw, out var patientId))
        {
            return await readDb.Patients.FirstOrDefaultAsync(p => p.PatientId == patientId && p.IsActive, ct);
        }

        if (!string.IsNullOrWhiteSpace(mrnRaw))
        {
            var mrn = mrnRaw.Trim();
            return await readDb.Patients.FirstOrDefaultAsync(p => p.MRN == mrn && p.IsActive, ct);
        }

        return null;
    }

    private async Task<PreAuthorization?> FindPreAuthAsync(string? preAuthIdRaw, string? refRaw, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(preAuthIdRaw) && Guid.TryParse(preAuthIdRaw, out var preAuthId))
        {
            return await readDb.PreAuthorizations.FirstOrDefaultAsync(pa => pa.PreAuthId == preAuthId, ct);
        }

        if (!string.IsNullOrWhiteSpace(refRaw))
        {
            var reference = refRaw.Trim();
            return await readDb.PreAuthorizations.FirstOrDefaultAsync(pa => pa.ReferenceNumber == reference, ct);
        }

        return null;
    }

    private async Task<HrmsEmployeeDto?> FindEmployeeAsync(string? employeeIdRaw, string? employeeCodeRaw, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(employeeCodeRaw))
        {
            return await hrmsEmployees.GetEmployeeByCodeAsync(employeeCodeRaw.Trim(), ct);
        }

        if (!string.IsNullOrWhiteSpace(employeeIdRaw) && int.TryParse(employeeIdRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var employeeId))
        {
            return await hrmsEmployees.GetEmployeeByIdAsync(employeeId, ct);
        }

        return null;
    }

    private static string? ReadJsonString(IReadOnlyDictionary<string, JsonElement> dict, string key)
    {
        foreach (var kvp in dict)
        {
            if (string.Equals(kvp.Key, key, StringComparison.OrdinalIgnoreCase))
            {
                return kvp.Value.ValueKind switch
                {
                    JsonValueKind.String => kvp.Value.GetString()?.Trim(),
                    JsonValueKind.Null or JsonValueKind.Undefined => null,
                    _ => kvp.Value.ToString().Trim()
                };
            }
        }
        return null;
    }

    private static string? GetParam(IReadOnlyDictionary<string, string> p, string key) =>
        p.TryGetValue(key, out var val) && !string.IsNullOrWhiteSpace(val) ? val.Trim() : null;

    private static bool TryParseDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(
            value?.Trim(),
            "yyyy-MM-dd",
            CultureInfo.InvariantCulture,
            DateTimeStyles.None,
            out date);

    private static bool TryNormalizeStrictShift(string? raw, bool defaultToDay, out string normalized)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            normalized = "Day";
            return defaultToDay;
        }

        var trimmed = raw.Trim();
        if (string.Equals(trimmed, "Day", StringComparison.OrdinalIgnoreCase))
        {
            normalized = "Day";
            return true;
        }

        if (string.Equals(trimmed, "Night", StringComparison.OrdinalIgnoreCase))
        {
            normalized = "Night";
            return true;
        }

        normalized = string.Empty;
        return false;
    }

    private static bool TryValidateAttendanceTimes(
        string? rawIn,
        string? rawOut,
        out TimeOnly? inTime,
        out TimeOnly? outTime,
        out string? error)
    {
        inTime = null;
        outTime = null;
        error = null;

        if (!string.IsNullOrWhiteSpace(rawIn))
        {
            if (!TryParseStrictHours(rawIn, out var parsedIn))
            {
                error = "inT (clock-in time) must be a number in [0, 24).";
                return false;
            }
            inTime = parsedIn;
        }

        if (!string.IsNullOrWhiteSpace(rawOut))
        {
            if (!TryParseStrictHours(rawOut, out var parsedOut))
            {
                error = "out (clock-out time) must be a number in [0, 24).";
                return false;
            }
            outTime = parsedOut;
        }

        if (inTime.HasValue && outTime.HasValue && outTime.Value < inTime.Value)
        {
            error = "out (clock-out time) cannot be earlier than inT (clock-in time).";
            return false;
        }

        return true;
    }

    private static bool TryValidateAttendanceHours(
        string? rawHrs,
        string status,
        out decimal hoursWorked,
        out string? error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(rawHrs))
        {
            hoursWorked = status switch { "P" => 9m, "H" => 4.5m, _ => 0m };
            return true;
        }

        if (!decimal.TryParse(rawHrs.Trim(), NumberStyles.Number, CultureInfo.InvariantCulture, out var parsedHrs) ||
            parsedHrs < 0m || parsedHrs > 24m)
        {
            hoursWorked = 0m;
            error = "hrs (hours worked) must be a number between 0 and 24.";
            return false;
        }

        hoursWorked = Math.Round(parsedHrs, 2);
        return true;
    }

    private static bool TryParseStrictHours(string raw, out TimeOnly time)
    {
        time = default;
        if (!decimal.TryParse(raw.Trim(), NumberStyles.Number, CultureInfo.InvariantCulture, out var hours) ||
            hours < 0m || hours >= 24m)
        {
            return false;
        }

        var totalMinutes = (int)Math.Round(hours * 60m, MidpointRounding.AwayFromZero);
        if (totalMinutes < 0 || totalMinutes >= 24 * 60)
        {
            return false;
        }

        time = TimeOnly.FromTimeSpan(TimeSpan.FromMinutes(totalMinutes));
        return true;
    }

    private static bool IsPayrollTransitionValid(string currentStatus, string nextStatus)
    {
        if (string.Equals(currentStatus, nextStatus, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return (currentStatus.ToLowerInvariant(), nextStatus.ToLowerInvariant()) switch
        {
            ("draft", "locked") => true,
            ("locked", "approved") => true,
            ("locked", "draft") => true,
            ("approved", "paid") => true,
            ("approved", "draft") => true,
            _ => false
        };
    }

    private static List<string> EnumeratePayMonths(DateOnly fromDate, DateOnly toDate)
    {
        var months = new List<string>();
        var cursor = new DateOnly(fromDate.Year, fromDate.Month, 1);
        var end = new DateOnly(toDate.Year, toDate.Month, 1);
        while (cursor <= end)
        {
            months.Add(cursor.ToString("yyyy-MM", CultureInfo.InvariantCulture));
            cursor = cursor.AddMonths(1);
        }
        return months;
    }

    [GeneratedRegex(@"^\d{4}-(0[1-9]|1[0-2])$")]
    private static partial Regex PayMonthRegex();

    [GeneratedRegex(@"(?:\$|,|\s|(?<![a-zA-Z])USD(?![a-zA-Z]))", RegexOptions.IgnoreCase)]
    private static partial Regex CurrencyDecoratorRegex();
}

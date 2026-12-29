using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes administrator endpoints for HRMS attendance tracking, leave requests, and payroll run statuses using Dapper.
/// </summary>
[Route("api/hrms")]
[Authorize(Roles = UserRoles.Admin)]
public sealed partial class HrmsOperationsController(
    IHrmsEmployeeRepository employees,
    IHrmsAttendanceRepository attendance,
    IHrmsLeaveRepository leaves,
    IHrmsPayrollRepository payroll) : ApiControllerBase
{
    private static readonly HashSet<string> ValidAttendanceStatuses =
        new(StringComparer.OrdinalIgnoreCase) { "P", "A", "H", "L", "WO", "HO" };

    private static readonly Dictionary<string, string> CanonicalLeaveTypes =
        new(StringComparer.OrdinalIgnoreCase)
        {
            ["Sick"] = "Sick",
            ["Casual"] = "Casual",
            ["Earned"] = "Earned",
            ["Unpaid"] = "Unpaid"
        };

    private static readonly HashSet<string> ValidPayrollStatuses =
        new(StringComparer.OrdinalIgnoreCase) { "draft", "locked", "approved", "paid" };

    private const int MaxLeaveDays = 365;

    private static readonly Dictionary<string, HashSet<string>> AllowedPayrollTransitions =
        new(StringComparer.Ordinal)
        {
            ["draft"] = new(StringComparer.Ordinal) { "locked" },
            ["locked"] = new(StringComparer.Ordinal) { "approved", "draft" },
            ["approved"] = new(StringComparer.Ordinal) { "paid", "draft" },
            ["paid"] = new(StringComparer.Ordinal)
        };

    /// <summary>Returns attendance records, optionally filtered to a YYYY-MM month.</summary>
    [HttpGet("attendance")]
    public async Task<ActionResult<IReadOnlyList<AttendanceRecordResponse>>> GetAttendance(
        [FromQuery] string? month,
        CancellationToken ct)
    {
        DateOnly? startDate = null;
        DateOnly? endDate = null;

        if (!string.IsNullOrWhiteSpace(month))
        {
            if (!TryParsePayMonth(month.Trim(), out var s, out var e))
            {
                return BadRequest(new { error = "Month must be in YYYY-MM format." });
            }

            startDate = s;
            endDate = e;
        }

        var rows = await attendance.GetAttendanceAsync(startDate, endDate, ct);
        return Ok(rows.Select(ToAttendanceResponse).ToList());
    }

    /// <summary>Creates or updates a single employee attendance record for a given date.</summary>
    [HttpPut("attendance")]
    public async Task<ActionResult<AttendanceRecordResponse>> UpsertAttendance(
        [FromBody] UpsertAttendanceRequest request,
        CancellationToken ct)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (!TryValidateAttendance(request, today, out var code, out var date, out var status, out var inTime, out var outTime, out var hours, out var error))
        {
            return BadRequest(new { error });
        }

        var employee = await employees.GetEmployeeByCodeAsync(code, ct);
        if (employee is null)
        {
            return NotFound(new { error = $"Employee '{code}' not found." });
        }

        var payMonth = date.ToString("yyyy-MM", CultureInfo.InvariantCulture);
        if (await payroll.IsPayrollLockedAsync(payMonth, ct))
        {
            return Conflict(new { error = "Attendance is locked — unlock payroll to edit." });
        }

        var saved = await attendance.UpsertAttendanceAsync(
            new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                inTime,
                outTime,
                hours,
                request.Late ?? false,
                IsManual: true),
            ct);

        return Ok(ToAttendanceResponse(saved));
    }

    /// <summary>Creates or updates multiple employee attendance records in a single batch.</summary>
    [HttpPost("attendance/bulk")]
    public async Task<ActionResult<IReadOnlyList<AttendanceRecordResponse>>> BulkUpsertAttendance(
        [FromBody] IReadOnlyList<UpsertAttendanceRequest> requests,
        CancellationToken ct)
    {
        if (requests is null || requests.Count == 0)
        {
            return BadRequest(new { error = "At least one attendance record is required." });
        }

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var requestedCodes = requests
            .Where(r => r is not null && !string.IsNullOrWhiteSpace(r.EmployeeCode))
            .Select(r => r.EmployeeCode.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var employeeList = requestedCodes.Count > 0
            ? await employees.GetEmployeesByCodesAsync(requestedCodes, ct)
            : [];
        var employeesByCode = employeeList.ToDictionary(e => e.EmployeeCode, StringComparer.OrdinalIgnoreCase);

        var validated = new List<HrmsAttendanceWriteItem>(requests.Count);
        var errors = new List<object>();

        for (var i = 0; i < requests.Count; i++)
        {
            var request = requests[i];
            if (!TryValidateAttendance(request, today, out var code, out var date, out var status, out var inTime, out var outTime, out var hours, out var error))
            {
                errors.Add(new { row = i, employeeCode = request?.EmployeeCode, date = request?.Date, error });
                continue;
            }

            if (!employeesByCode.TryGetValue(code, out var employee))
            {
                errors.Add(new { row = i, employeeCode = code, date = request.Date, error = $"Employee '{code}' not found." });
                continue;
            }

            validated.Add(new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                inTime,
                outTime,
                hours,
                request.Late ?? false,
                IsManual: true));
        }

        if (errors.Count > 0)
        {
            return BadRequest(new
            {
                error = $"{errors.Count} attendance row(s) failed validation.",
                errors
            });
        }

        var payMonths = validated
            .Select(v => v.AttendanceDate.ToString("yyyy-MM", CultureInfo.InvariantCulture))
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (await payroll.AnyPayrollLockedAsync(payMonths, ct))
        {
            return Conflict(new { error = "Attendance is locked — unlock payroll to edit." });
        }

        var saved = await attendance.BulkUpsertAttendanceAsync(validated, ct);
        return Ok(saved.Select(ToAttendanceResponse).ToList());
    }

    /// <summary>Returns all leave requests ordered by creation timestamp descending.</summary>
    [HttpGet("leaves")]
    public async Task<ActionResult<IReadOnlyList<LeaveRequestResponse>>> GetLeaves(CancellationToken ct)
    {
        var rows = await leaves.GetLeavesAsync(ct: ct);
        return Ok(rows.Select(ToLeaveResponse).ToList());
    }

    /// <summary>Submits a new pending leave request for an employee.</summary>
    [HttpPost("leaves")]
    public async Task<ActionResult<LeaveRequestResponse>> CreateLeave(
        [FromBody] CreateLeaveRequestPayload request,
        CancellationToken ct)
    {
        if (request is null || string.IsNullOrWhiteSpace(request.EmpId))
        {
            return BadRequest(new { error = "Employee code (empId) is required." });
        }

        if (string.IsNullOrWhiteSpace(request.Type) || !CanonicalLeaveTypes.TryGetValue(request.Type.Trim(), out var leaveType))
        {
            return BadRequest(new { error = "Leave type must be one of Sick, Casual, Earned, Unpaid." });
        }

        if (!TryParseDate(request.From, out var fromDate) || !TryParseDate(request.To, out var toDate))
        {
            return BadRequest(new { error = "From and To dates must be in yyyy-MM-dd format." });
        }

        if (fromDate > toDate)
        {
            return BadRequest(new { error = "From date cannot be after To date." });
        }

        var durationDays = toDate.DayNumber - fromDate.DayNumber + 1;
        if (durationDays > MaxLeaveDays)
        {
            return BadRequest(new { error = $"Leave duration cannot exceed {MaxLeaveDays} days." });
        }

        var reason = request.Reason?.Trim() ?? string.Empty;
        if (string.IsNullOrEmpty(reason))
        {
            return BadRequest(new { error = "Leave reason is required." });
        }

        if (reason.Length > 300)
        {
            return BadRequest(new { error = "Leave reason cannot exceed 300 characters." });
        }

        var empCode = request.EmpId.Trim();
        var employee = await employees.GetEmployeeByCodeAsync(empCode, ct);
        if (employee is null)
        {
            return NotFound(new { error = $"Employee '{empCode}' not found." });
        }

        var existingLeaves = await leaves.GetLeavesAsync(ct: ct);
        var hasOverlap = existingLeaves.Any(l =>
            l.EmployeeId == employee.EmployeeId &&
            (string.Equals(l.Status, "Pending", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(l.Status, "Approved", StringComparison.OrdinalIgnoreCase)) &&
            l.FromDate <= toDate &&
            l.ToDate >= fromDate);

        if (hasOverlap)
        {
            return Conflict(new { error = "Employee already has an overlapping pending or approved leave request." });
        }

        var created = await leaves.CreateLeaveAsync(
            employee.EmployeeId,
            employee.EmployeeCode,
            employee.FullName,
            leaveType,
            fromDate,
            toDate,
            reason,
            ct);

        return CreatedAtAction(nameof(GetLeaves), ToLeaveResponse(created));
    }

    /// <summary>Approves or rejects a leave request, updating attendance rows when approved.</summary>
    [HttpPatch("leaves/{leaveRequestId:int}/decision")]
    public async Task<ActionResult<LeaveRequestResponse>> DecideLeave(
        int leaveRequestId,
        [FromBody] LeaveDecisionRequest request,
        CancellationToken ct)
    {
        var allLeaves = await leaves.GetLeavesAsync(ct: ct);
        var existing = allLeaves.FirstOrDefault(l => l.LeaveRequestId == leaveRequestId);
        if (existing is null)
        {
            return NotFound(new { error = "Leave request not found." });
        }

        if (!string.Equals(existing.Status, "Pending", StringComparison.OrdinalIgnoreCase))
        {
            return Conflict(new { error = $"Leave request has already been {existing.Status.ToLowerInvariant()}." });
        }

        var leaveMonths = GetMonthsInRange(existing.FromDate, existing.ToDate);
        if (await payroll.AnyPayrollLockedAsync(leaveMonths, ct))
        {
            return Conflict(new { error = "Cannot decide leave because payroll is locked for one or more months in the leave range." });
        }

        var updated = await leaves.DecideLeaveAsync(leaveRequestId, request.Approved, ct);
        if (updated is null)
        {
            return NotFound(new { error = "Leave request not found." });
        }

        return Ok(ToLeaveResponse(updated));
    }

    /// <summary>Returns a mapping of payroll month (YYYY-MM) to workflow status.</summary>
    [HttpGet("payroll/statuses")]
    public async Task<ActionResult<Dictionary<string, string>>> GetPayrollStatuses(CancellationToken ct)
    {
        var statuses = await payroll.GetPayrollStatusesAsync(ct);
        return Ok(statuses);
    }

    /// <summary>Creates or updates the payroll workflow status for a given YYYY-MM month.</summary>
    [HttpPut("payroll/statuses/{payMonth}")]
    public async Task<ActionResult<object>> UpdatePayrollStatus(
        string payMonth,
        [FromBody] UpdatePayrollStatusRequest request,
        CancellationToken ct)
    {
        var normalizedMonth = payMonth?.Trim() ?? string.Empty;
        if (!PayMonthRegex().IsMatch(normalizedMonth))
        {
            return BadRequest(new { error = "Pay month must be in YYYY-MM format." });
        }

        if (request is null || string.IsNullOrWhiteSpace(request.Status))
        {
            return BadRequest(new { error = "Status is required." });
        }

        var normalizedStatus = request.Status.Trim().ToLowerInvariant();
        if (!ValidPayrollStatuses.Contains(normalizedStatus))
        {
            return BadRequest(new { error = "Status must be one of draft, locked, approved, paid." });
        }

        var statuses = await payroll.GetPayrollStatusesAsync(ct);
        var currentStatus = statuses.TryGetValue(normalizedMonth, out var existingStatus) &&
                            !string.IsNullOrWhiteSpace(existingStatus)
            ? existingStatus.Trim().ToLowerInvariant()
            : "draft";

        if (!string.Equals(currentStatus, normalizedStatus, StringComparison.Ordinal))
        {
            if (!AllowedPayrollTransitions.TryGetValue(currentStatus, out var allowedNext) ||
                !allowedNext.Contains(normalizedStatus))
            {
                return Conflict(new
                {
                    error = $"Invalid payroll status transition from '{currentStatus}' to '{normalizedStatus}'."
                });
            }

            if (string.Equals(normalizedStatus, "locked", StringComparison.Ordinal))
            {
                var currentUtcMonth = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
                if (string.CompareOrdinal(normalizedMonth, currentUtcMonth) >= 0)
                {
                    return BadRequest(new
                    {
                        error = "Cannot lock payroll for the current or a future month."
                    });
                }
            }
        }

        var updated = await payroll.UpsertPayrollStatusAsync(normalizedMonth, normalizedStatus, ct);
        return Ok(new { payMonth = updated.PayMonth, status = updated.Status });
    }

    private static bool TryParsePayMonth(string value, out DateOnly startDate, out DateOnly endDate)
    {
        startDate = default;
        endDate = default;

        if (!PayMonthRegex().IsMatch(value))
        {
            return false;
        }

        var year = int.Parse(value.AsSpan(0, 4), NumberStyles.None, CultureInfo.InvariantCulture);
        var month = int.Parse(value.AsSpan(5, 2), NumberStyles.None, CultureInfo.InvariantCulture);
        startDate = new DateOnly(year, month, 1);
        endDate = new DateOnly(year, month, DateTime.DaysInMonth(year, month));
        return true;
    }

    private static bool TryParseDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(
            value?.Trim(),
            "yyyy-MM-dd",
            CultureInfo.InvariantCulture,
            DateTimeStyles.None,
            out date);

    private static bool TryNormalizeAttendanceStatus(string? raw, out string normalized)
    {
        normalized = raw?.Trim().ToUpperInvariant() ?? string.Empty;
        return ValidAttendanceStatuses.Contains(normalized);
    }

    private static bool TryValidateAttendance(
        UpsertAttendanceRequest? request,
        DateOnly today,
        out string code,
        out DateOnly date,
        out string status,
        out TimeOnly? inTime,
        out TimeOnly? outTime,
        out decimal hours,
        out string? error)
    {
        code = string.Empty;
        date = default;
        status = string.Empty;
        inTime = null;
        outTime = null;
        hours = 0m;
        error = null;

        if (request is null ||
            string.IsNullOrWhiteSpace(request.EmployeeCode) ||
            !TryParseDate(request.Date, out date))
        {
            error = "Valid employeeCode and date (yyyy-MM-dd) are required.";
            return false;
        }

        if (date > today)
        {
            error = "Attendance date cannot be in the future.";
            return false;
        }

        if (date.DayOfWeek == DayOfWeek.Sunday)
        {
            error = "Attendance cannot be recorded on Sundays.";
            return false;
        }

        if (!TryNormalizeAttendanceStatus(request.St, out status))
        {
            error = "Attendance status must be one of P, A, H, L, WO, HO.";
            return false;
        }

        if (request.Hrs.HasValue && (request.Hrs.Value < 0m || request.Hrs.Value > 24m))
        {
            error = "Hours worked (hrs) must be between 0 and 24.";
            return false;
        }

        if (request.InT.HasValue && (request.InT.Value < 0m || request.InT.Value >= 24m))
        {
            error = "Check-in time (inT) must be at least 0 and less than 24.";
            return false;
        }

        if (request.Out.HasValue && (request.Out.Value < 0m || request.Out.Value >= 24m))
        {
            error = "Check-out time (out) must be at least 0 and less than 24.";
            return false;
        }

        if (request.InT.HasValue && request.Out.HasValue && request.Out.Value < request.InT.Value)
        {
            error = "Check-out time (out) cannot be earlier than check-in time (inT).";
            return false;
        }

        code = request.EmployeeCode.Trim();
        inTime = ToTimeOnly(request.InT);
        outTime = ToTimeOnly(request.Out);
        hours = ResolveHours(status, request.Hrs);
        return true;
    }

    private static List<string> GetMonthsInRange(DateOnly fromDate, DateOnly toDate)
    {
        var months = new List<string>();
        var cursor = new DateOnly(fromDate.Year, fromDate.Month, 1);
        var last = new DateOnly(toDate.Year, toDate.Month, 1);

        while (cursor <= last)
        {
            months.Add(cursor.ToString("yyyy-MM", CultureInfo.InvariantCulture));
            cursor = cursor.AddMonths(1);
        }

        return months;
    }

    private static decimal ResolveHours(string status, decimal? requestedHours)
    {
        if (requestedHours.HasValue)
        {
            return Math.Round(requestedHours.Value, 2);
        }

        return status switch
        {
            "P" => 9m,
            "H" => 4.5m,
            _ => 0m
        };
    }

    private static TimeOnly? ToTimeOnly(decimal? hours)
    {
        if (!hours.HasValue)
        {
            return null;
        }

        var totalMinutes = (int)Math.Round(hours.Value * 60m, MidpointRounding.AwayFromZero);
        if (totalMinutes >= 24 * 60)
        {
            totalMinutes = (24 * 60) - 1;
        }

        return TimeOnly.FromTimeSpan(TimeSpan.FromMinutes(totalMinutes));
    }

    private static decimal? ToDecimalHours(TimeOnly? time) =>
        time.HasValue
            ? Math.Round(time.Value.Hour + (time.Value.Minute / 60m), 2)
            : null;

    private static AttendanceRecordResponse ToAttendanceResponse(HrmsAttendanceDto record) =>
        new(
            record.EmployeeCode,
            record.AttendanceDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            record.Status,
            ToDecimalHours(record.CheckInTime),
            ToDecimalHours(record.CheckOutTime),
            record.HoursWorked,
            record.IsLate,
            record.IsManual);

    private static LeaveRequestResponse ToLeaveResponse(HrmsLeaveDto leave) =>
        new(
            leave.LeaveRequestId,
            leave.EmployeeCode,
            leave.LeaveType,
            leave.FromDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            leave.ToDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            leave.Reason,
            leave.Status);

    [GeneratedRegex(@"^\d{4}-(0[1-9]|1[0-2])$")]
    private static partial Regex PayMonthRegex();
}

/// <summary>Response payload representing an HRMS attendance record.</summary>
public sealed record AttendanceRecordResponse(
    string EmployeeCode,
    string Date,
    string St,
    decimal? InT,
    decimal? Out,
    decimal Hrs,
    bool Late,
    bool Manual);

/// <summary>Request payload for creating or updating an HRMS attendance record.</summary>
public sealed record UpsertAttendanceRequest(
    string EmployeeCode,
    string Date,
    string St,
    decimal? InT,
    decimal? Out,
    decimal? Hrs,
    bool? Late);

/// <summary>Response payload representing an HRMS leave request.</summary>
public sealed record LeaveRequestResponse(
    int Id,
    string EmpId,
    string Type,
    string From,
    string To,
    string Reason,
    string St);

/// <summary>Request payload for submitting a new HRMS leave request.</summary>
public sealed record CreateLeaveRequestPayload(
    string EmpId,
    string Type,
    string From,
    string To,
    string Reason);

/// <summary>Request payload for approving or rejecting a leave request.</summary>
public sealed record LeaveDecisionRequest(bool Approved);

/// <summary>Request payload for updating a payroll month workflow status.</summary>
public sealed record UpdatePayrollStatusRequest(string Status);

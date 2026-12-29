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
        if (request is null ||
            string.IsNullOrWhiteSpace(request.EmployeeCode) ||
            !TryParseDate(request.Date, out var date))
        {
            return BadRequest(new { error = "Valid employeeCode and date (yyyy-MM-dd) are required." });
        }

        if (!TryNormalizeAttendanceStatus(request.St, out var status))
        {
            return BadRequest(new { error = "Attendance status must be one of P, A, H, L, WO, HO." });
        }

        var code = request.EmployeeCode.Trim();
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
                ToTimeOnly(request.InT),
                ToTimeOnly(request.Out),
                ResolveHours(status, request.Hrs),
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

        var requestedCodes = requests
            .Where(r => !string.IsNullOrWhiteSpace(r.EmployeeCode))
            .Select(r => r.EmployeeCode.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var employeeList = await employees.GetEmployeesByCodesAsync(requestedCodes, ct);
        var employeesByCode = employeeList.ToDictionary(e => e.EmployeeCode, StringComparer.OrdinalIgnoreCase);

        var validated = new List<HrmsAttendanceWriteItem>();
        foreach (var request in requests)
        {
            if (request is null ||
                string.IsNullOrWhiteSpace(request.EmployeeCode) ||
                !TryParseDate(request.Date, out var date) ||
                !TryNormalizeAttendanceStatus(request.St, out var status))
            {
                continue;
            }

            if (!employeesByCode.TryGetValue(request.EmployeeCode.Trim(), out var employee))
            {
                continue;
            }

            validated.Add(new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                ToTimeOnly(request.InT),
                ToTimeOnly(request.Out),
                ResolveHours(status, request.Hrs),
                request.Late ?? false,
                IsManual: true));
        }

        if (validated.Count == 0)
        {
            return BadRequest(new { error = "No valid attendance rows (valid employeeCode, date, and status required)." });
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

    private static decimal ResolveHours(string status, decimal? requestedHours)
    {
        if (requestedHours.HasValue)
        {
            return Math.Clamp(Math.Round(requestedHours.Value, 2), 0m, 24m);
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
        totalMinutes = Math.Clamp(totalMinutes, 0, (24 * 60) - 1);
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

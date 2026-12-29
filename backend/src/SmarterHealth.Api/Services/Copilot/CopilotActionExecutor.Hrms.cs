using System.Globalization;
using SmarterHealth.Api.Services;
using SmarterHealth.Application.Abstractions.Hrms;

namespace SmarterHealth.Api.Services.Copilot;

public sealed partial class CopilotActionExecutor
{
    private async Task<ExecutionOutcome> ExecuteCreateEmployeeAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var fullName = GetParam(p, "fullName");
        var departmentName = GetParam(p, "departmentName") ?? "Admin";
        var roleTitle = GetParam(p, "roleTitle") ?? "Staff";
        var rawShift = GetParam(p, "shiftType");
        var rawGross = GetParam(p, "monthlyGross");

        if (string.IsNullOrWhiteSpace(fullName) || fullName.Length < MinEmployeeNameLength || fullName.Length > MaxEmployeeNameLength)
        {
            return new ExecutionOutcome(false, $"fullName is required and must be between {MinEmployeeNameLength} and {MaxEmployeeNameLength} characters.");
        }

        if (string.IsNullOrWhiteSpace(departmentName) || departmentName.Length > MaxDepartmentLength)
        {
            return new ExecutionOutcome(false, $"departmentName is required and must be at most {MaxDepartmentLength} characters.");
        }

        if (roleTitle.Length > MaxRoleTitleLength)
        {
            return new ExecutionOutcome(false, $"roleTitle must be at most {MaxRoleTitleLength} characters.");
        }

        if (!TryNormalizeStrictShift(rawShift, defaultToDay: true, out var shiftType))
        {
            return new ExecutionOutcome(false, "shiftType must be strictly 'Day' or 'Night'.");
        }

        if (ParseCurrencyAmount(rawGross) is not { } monthlyGross || monthlyGross <= 0)
        {
            return new ExecutionOutcome(false, "monthlyGross must be a positive number.");
        }

        if (monthlyGross > MaxEmployeeGross)
        {
            return new ExecutionOutcome(false, $"monthlyGross cannot exceed ₹{MaxEmployeeGross:N0}.");
        }

        if (monthlyGross > MaxAllowedMonthlyGrossInr)
        {
            return new ExecutionOutcome(false, $"Salary safety blocked this action: monthlyGross (₹{monthlyGross:N0}) exceeds the ₹{MaxAllowedMonthlyGrossInr:N0}/month Scopilot limit.");
        }

        var created = await hrmsEmployees.CreateEmployeeAsync(
            fullName,
            departmentName,
            roleTitle,
            shiftType,
            monthlyGross,
            ct: ct);

        return new ExecutionOutcome(
            true,
            $"Created HRMS employee {created.FullName} ({created.EmployeeCode}) in {created.DepartmentName}.",
            created,
            created.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["employeeId"] = created.EmployeeId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = created.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdateEmployeeAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawEmployeeId = GetParam(p, "employeeId");
        var rawEmployeeCode = GetParam(p, "employeeCode");
        if (!string.IsNullOrWhiteSpace(rawEmployeeId) && string.IsNullOrWhiteSpace(rawEmployeeCode) &&
            (!int.TryParse(rawEmployeeId, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsedEmpId) || parsedEmpId <= 0))
        {
            return new ExecutionOutcome(false, "employeeId must be a valid positive integer.");
        }

        var existing = await FindEmployeeAsync(rawEmployeeId, rawEmployeeCode, ct);
        if (existing is null)
        {
            return new ExecutionOutcome(false, "HRMS employee not found. Provide a valid employeeCode or employeeId.");
        }

        var monthlyGross = existing.MonthlyGross;
        var rawGross = GetParam(p, "monthlyGross");
        if (!string.IsNullOrWhiteSpace(rawGross))
        {
            if (ParseCurrencyAmount(rawGross) is not { } parsedGross || parsedGross <= 0)
            {
                return new ExecutionOutcome(false, "monthlyGross must be a positive number.");
            }

            monthlyGross = parsedGross;

            if (monthlyGross > MaxEmployeeGross)
            {
                return new ExecutionOutcome(false, $"monthlyGross cannot exceed ₹{MaxEmployeeGross:N0}.");
            }

            if (monthlyGross != existing.MonthlyGross)
            {
                return new ExecutionOutcome(
                    false,
                    $"Salary safety blocked this change: Scopilot cannot modify {existing.FullName}'s salary from ₹{existing.MonthlyGross:N0} to ₹{monthlyGross:N0}. Please apply salary changes directly in HRMS.");
            }
        }

        var fullName = GetParam(p, "fullName") ?? existing.FullName;
        if (fullName.Length < MinEmployeeNameLength || fullName.Length > MaxEmployeeNameLength)
        {
            return new ExecutionOutcome(false, $"fullName must be between {MinEmployeeNameLength} and {MaxEmployeeNameLength} characters.");
        }

        var deptName = GetParam(p, "departmentName") ?? existing.DepartmentName;
        if (string.IsNullOrWhiteSpace(deptName) || deptName.Length > MaxDepartmentLength)
        {
            return new ExecutionOutcome(false, $"departmentName is required and must be at most {MaxDepartmentLength} characters.");
        }

        var roleTitle = GetParam(p, "roleTitle") ?? existing.RoleTitle;
        if (roleTitle.Length > MaxRoleTitleLength)
        {
            return new ExecutionOutcome(false, $"roleTitle must be at most {MaxRoleTitleLength} characters.");
        }

        var rawShift = GetParam(p, "shiftType");
        var shiftType = existing.ShiftType;
        if (!string.IsNullOrWhiteSpace(rawShift))
        {
            if (!TryNormalizeStrictShift(rawShift, defaultToDay: false, out shiftType))
            {
                return new ExecutionOutcome(false, "shiftType must be strictly 'Day' or 'Night'.");
            }
        }

        var updated = await hrmsEmployees.UpdateEmployeeAsync(
            existing.EmployeeId,
            fullName,
            deptName,
            roleTitle,
            shiftType,
            monthlyGross,
            ct);

        if (updated is null)
        {
            return new ExecutionOutcome(false, "HRMS employee could not be updated.");
        }

        return new ExecutionOutcome(
            true,
            $"Updated HRMS employee {updated.FullName} ({updated.EmployeeCode}).",
            updated,
            updated.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["employeeId"] = updated.EmployeeId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = updated.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteCreateLeaveAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var empCode = GetParam(p, "empId") ?? GetParam(p, "employeeCode");
        if (string.IsNullOrWhiteSpace(empCode))
        {
            return new ExecutionOutcome(false, "empId (employee code) is required.");
        }

        var employee = await hrmsEmployees.GetEmployeeByCodeAsync(empCode, ct);
        if (employee is null)
        {
            return new ExecutionOutcome(false, $"Employee '{empCode}' not found.");
        }

        var leaveType = CopilotActionCatalog.NormalizeLeaveType(GetParam(p, "type"));
        if (leaveType is null)
        {
            return new ExecutionOutcome(false, "Leave type must be one of Sick, Casual, Earned, Unpaid.");
        }

        if (!TryParseDate(GetParam(p, "from"), out var fromDate) || !TryParseDate(GetParam(p, "to"), out var toDate))
        {
            return new ExecutionOutcome(false, "from and to dates must be valid calendar dates in yyyy-MM-dd format.");
        }

        if (fromDate > toDate)
        {
            return new ExecutionOutcome(false, "from date cannot be after to date.");
        }

        var totalDays = (toDate.DayNumber - fromDate.DayNumber) + 1;
        if (totalDays > MaxLeaveDurationDays)
        {
            return new ExecutionOutcome(false, $"Leave duration cannot exceed {MaxLeaveDurationDays} days (requested {totalDays} days).");
        }

        var reason = GetParam(p, "reason");
        if (string.IsNullOrWhiteSpace(reason))
        {
            return new ExecutionOutcome(false, "Leave reason is required.");
        }

        if (reason.Length > MaxLeaveReasonLength)
        {
            return new ExecutionOutcome(false, $"Leave reason must be at most {MaxLeaveReasonLength} characters (received {reason.Length}).");
        }

        var affectedMonths = EnumeratePayMonths(fromDate, toDate);
        if (await hrmsPayroll.AnyPayrollLockedAsync(affectedMonths, ct))
        {
            return new ExecutionOutcome(false, $"Cannot submit leave request: payroll is locked for one or more months in {fromDate:yyyy-MM-dd} to {toDate:yyyy-MM-dd}.");
        }

        var existingLeaves = await hrmsLeaves.GetLeavesAsync(top: null, ct);
        var overlapping = existingLeaves.FirstOrDefault(l =>
            l.EmployeeId == employee.EmployeeId &&
            !string.Equals(l.Status, "Rejected", StringComparison.OrdinalIgnoreCase) &&
            fromDate <= l.ToDate &&
            toDate >= l.FromDate);
        if (overlapping is not null)
        {
            return new ExecutionOutcome(
                false,
                $"Overlapping leave request #{overlapping.LeaveRequestId} ({overlapping.Status}) already exists for {employee.FullName} from {overlapping.FromDate:yyyy-MM-dd} to {overlapping.ToDate:yyyy-MM-dd}.");
        }

        var created = await hrmsLeaves.CreateLeaveAsync(
            employee.EmployeeId,
            employee.EmployeeCode,
            employee.FullName,
            leaveType,
            fromDate,
            toDate,
            reason,
            ct);

        return new ExecutionOutcome(
            true,
            $"Created {created.LeaveType} leave request #{created.LeaveRequestId} for {created.EmployeeName} ({created.EmployeeCode}).",
            created,
            created.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["leaveRequestId"] = created.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = created.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteDecideLeaveAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawId = GetParam(p, "leaveRequestId")?.TrimStart('#');
        if (!int.TryParse(rawId, NumberStyles.Integer, CultureInfo.InvariantCulture, out var leaveRequestId) || leaveRequestId <= 0)
        {
            return new ExecutionOutcome(false, "leaveRequestId must be a valid positive integer.");
        }

        var rawApproved = GetParam(p, "approved");
        if (!bool.TryParse(rawApproved, out var approved))
        {
            return new ExecutionOutcome(false, "approved must be 'true' or 'false'.");
        }

        var allLeaves = await hrmsLeaves.GetLeavesAsync(top: null, ct);
        var existing = allLeaves.FirstOrDefault(l => l.LeaveRequestId == leaveRequestId);
        if (existing is null)
        {
            return new ExecutionOutcome(false, $"Leave request #{leaveRequestId} not found.");
        }

        if (!string.Equals(existing.Status, "Pending", StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(
                false,
                $"Leave request #{leaveRequestId} has already been {existing.Status.ToLowerInvariant()} and cannot be decided again.");
        }

        var affectedMonths = EnumeratePayMonths(existing.FromDate, existing.ToDate);
        if (await hrmsPayroll.AnyPayrollLockedAsync(affectedMonths, ct))
        {
            return new ExecutionOutcome(
                false,
                $"Cannot decide leave request #{leaveRequestId}: payroll is locked for one or more months in {existing.FromDate:yyyy-MM-dd} to {existing.ToDate:yyyy-MM-dd}.");
        }

        var updated = await hrmsLeaves.DecideLeaveAsync(leaveRequestId, approved, ct);
        if (updated is null)
        {
            return new ExecutionOutcome(false, $"Leave request #{leaveRequestId} not found.");
        }

        return new ExecutionOutcome(
            true,
            $"Leave request #{updated.LeaveRequestId} for {updated.EmployeeName} marked {updated.Status}.",
            updated,
            updated.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["leaveRequestId"] = updated.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = updated.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpsertAttendanceAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var empCode = GetParam(p, "employeeCode");
        if (string.IsNullOrWhiteSpace(empCode))
        {
            return new ExecutionOutcome(false, "employeeCode is required.");
        }

        if (!TryParseDate(GetParam(p, "date"), out var date))
        {
            return new ExecutionOutcome(false, "date must be a valid calendar date in yyyy-MM-dd format.");
        }

        var todayUtc = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > todayUtc)
        {
            return new ExecutionOutcome(false, $"Cannot record attendance for a future date ({date:yyyy-MM-dd}).");
        }

        if (date.DayOfWeek == DayOfWeek.Sunday)
        {
            return new ExecutionOutcome(false, $"Cannot record attendance on a Sunday ({date:yyyy-MM-dd}).");
        }

        var status = CopilotActionCatalog.NormalizeAttendanceStatus(GetParam(p, "st"));
        if (status is null)
        {
            return new ExecutionOutcome(false, "Attendance status (st) must be one of P, A, H, L, WO, HO.");
        }

        var employee = await hrmsEmployees.GetEmployeeByCodeAsync(empCode, ct);
        if (employee is null)
        {
            return new ExecutionOutcome(false, $"Employee '{empCode}' not found.");
        }

        var payMonth = date.ToString("yyyy-MM", CultureInfo.InvariantCulture);
        if (await hrmsPayroll.IsPayrollLockedAsync(payMonth, ct))
        {
            return new ExecutionOutcome(false, $"Attendance for {payMonth} is locked — unlock payroll first.");
        }

        if (!TryValidateAttendanceTimes(GetParam(p, "inT"), GetParam(p, "out"), out var inTime, out var outTime, out var timeError))
        {
            return new ExecutionOutcome(false, timeError!);
        }

        if (!TryValidateAttendanceHours(GetParam(p, "hrs"), status, out var hoursWorked, out var hrsError))
        {
            return new ExecutionOutcome(false, hrsError!);
        }

        var rawLate = GetParam(p, "late");
        var isLate = false;
        if (!string.IsNullOrWhiteSpace(rawLate) && !bool.TryParse(rawLate, out isLate))
        {
            return new ExecutionOutcome(false, "late must be 'true' or 'false'.");
        }

        var saved = await hrmsAttendance.UpsertAttendanceAsync(
            new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                inTime,
                outTime,
                hoursWorked,
                isLate,
                IsManual: true),
            ct);

        return new ExecutionOutcome(
            true,
            $"Recorded attendance '{saved.Status}' for {saved.EmployeeCode} on {saved.AttendanceDate:yyyy-MM-dd}.",
            saved,
            saved.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["employeeCode"] = saved.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdatePayrollStatusAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var payMonth = GetParam(p, "payMonth");
        if (string.IsNullOrWhiteSpace(payMonth) || !PayMonthRegex().IsMatch(payMonth))
        {
            return new ExecutionOutcome(false, "payMonth must be in YYYY-MM format.");
        }

        var status = CopilotActionCatalog.NormalizePayrollStatus(GetParam(p, "status"));
        if (status is null)
        {
            return new ExecutionOutcome(false, "status must be one of draft, locked, approved, paid.");
        }

        var statuses = await hrmsPayroll.GetPayrollStatusesAsync(ct);
        var currentStatus = statuses.TryGetValue(payMonth, out var existingStatus) && !string.IsNullOrWhiteSpace(existingStatus)
            ? existingStatus.Trim().ToLowerInvariant()
            : "draft";

        if (!IsPayrollTransitionValid(currentStatus, status))
        {
            return new ExecutionOutcome(
                false,
                $"Invalid payroll transition for {payMonth}: cannot move from '{currentStatus}' to '{status}'. Allowed order is draft -> locked -> approved -> paid (unlock only from locked/approved to draft).");
        }

        var currentUtcMonth = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
        if (string.Equals(status, "locked", StringComparison.Ordinal) &&
            string.CompareOrdinal(payMonth, currentUtcMonth) >= 0)
        {
            return new ExecutionOutcome(
                false,
                $"Cannot lock payroll for {payMonth}: current and future open months (on or after {currentUtcMonth}) cannot be locked yet.");
        }

        var updated = await hrmsPayroll.UpsertPayrollStatusAsync(payMonth, status, ct);
        return new ExecutionOutcome(
            true,
            $"Payroll for {updated.PayMonth} updated to '{updated.Status}'.",
            updated,
            updated.PayMonth);
    }
}

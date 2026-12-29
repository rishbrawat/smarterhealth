namespace SmarterHealth.Application.Abstractions.Hrms;

/// <summary>Projection of an HRMS employee record joined with department name.</summary>
public sealed record HrmsEmployeeDto(
    int EmployeeId,
    string EmployeeCode,
    string FullName,
    int DepartmentId,
    string DepartmentName,
    string RoleTitle,
    string ShiftType,
    decimal MonthlyGross,
    Guid? UserId,
    bool IsActive,
    DateTime CreatedAt);

/// <summary>Input item for bulk HRMS employee creation.</summary>
public sealed record HrmsEmployeeWriteItem(
    string FullName,
    string DeptName,
    string RoleTitle,
    string ShiftType,
    decimal MonthlyGross,
    Guid? UserId = null);

/// <summary>Projection of an HRMS attendance record joined with employee code.</summary>
public sealed record HrmsAttendanceDto(
    int AttendanceId,
    int EmployeeId,
    string EmployeeCode,
    DateOnly AttendanceDate,
    string Status,
    TimeOnly? CheckInTime,
    TimeOnly? CheckOutTime,
    decimal HoursWorked,
    bool IsLate,
    bool IsManual);

/// <summary>Input item for upserting an HRMS attendance record.</summary>
public sealed record HrmsAttendanceWriteItem(
    int EmployeeId,
    string EmployeeCode,
    DateOnly AttendanceDate,
    string Status,
    TimeOnly? CheckInTime,
    TimeOnly? CheckOutTime,
    decimal HoursWorked,
    bool IsLate,
    bool IsManual = true);

/// <summary>Projection of an HRMS leave request joined with employee details.</summary>
public sealed record HrmsLeaveDto(
    int LeaveRequestId,
    int EmployeeId,
    string EmployeeCode,
    string EmployeeName,
    string LeaveType,
    DateOnly FromDate,
    DateOnly ToDate,
    string Reason,
    string Status,
    DateTime CreatedAt);

/// <summary>Projection of an HRMS payroll run record.</summary>
public sealed record HrmsPayrollRunDto(
    int PayrollRunId,
    string PayMonth,
    string Status,
    DateTime UpdatedAt);

using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// CQRS read-side persistence abstraction enforcing <c>AsNoTracking</c> for optimized query projections.
/// </summary>
public interface IApplicationReadDbContext
{
    /// <summary>Gets a non-tracking queryable view of system roles.</summary>
    IQueryable<Role> Roles { get; }

    /// <summary>Gets a non-tracking queryable view of user accounts.</summary>
    IQueryable<User> Users { get; }

    /// <summary>Gets a non-tracking queryable view of patients.</summary>
    IQueryable<Patient> Patients { get; }

    /// <summary>Gets a non-tracking queryable view of pre-authorizations.</summary>
    IQueryable<PreAuthorization> PreAuthorizations { get; }

    /// <summary>Gets a non-tracking queryable view of audit log records.</summary>
    IQueryable<AuditLog> AuditLogs { get; }

    /// <summary>Gets a non-tracking queryable view of hashed refresh tokens.</summary>
    IQueryable<RefreshToken> RefreshTokens { get; }

    /// <summary>Gets a non-tracking queryable view of HRMS departments.</summary>
    IQueryable<HrmsDepartment> HrmsDepartments { get; }

    /// <summary>Gets a non-tracking queryable view of HRMS employees.</summary>
    IQueryable<HrmsEmployee> HrmsEmployees { get; }

    /// <summary>Gets a non-tracking queryable view of HRMS attendance records.</summary>
    IQueryable<HrmsAttendanceRecord> HrmsAttendanceRecords { get; }

    /// <summary>Gets a non-tracking queryable view of HRMS leave requests.</summary>
    IQueryable<HrmsLeaveRequest> HrmsLeaveRequests { get; }

    /// <summary>Gets a non-tracking queryable view of HRMS payroll runs.</summary>
    IQueryable<HrmsPayrollRun> HrmsPayrollRuns { get; }
}

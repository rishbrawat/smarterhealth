using Microsoft.EntityFrameworkCore;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// CQRS write-side persistence abstraction supporting tracked aggregate mutations and transactional commits.
/// </summary>
public interface IApplicationWriteDbContext
{
    /// <summary>Gets the tracked set of system roles.</summary>
    DbSet<Role> Roles { get; }

    /// <summary>Gets the tracked set of user accounts.</summary>
    DbSet<User> Users { get; }

    /// <summary>Gets the tracked set of patient aggregates.</summary>
    DbSet<Patient> Patients { get; }

    /// <summary>Gets the tracked set of insurance pre-authorization aggregates.</summary>
    DbSet<PreAuthorization> PreAuthorizations { get; }

    /// <summary>Gets the tracked set of audit log entries.</summary>
    DbSet<AuditLog> AuditLogs { get; }

    /// <summary>Gets the tracked set of hashed refresh tokens for session rotation.</summary>
    DbSet<RefreshToken> RefreshTokens { get; }

    /// <summary>Gets the tracked set of HRMS departments.</summary>
    DbSet<HrmsDepartment> HrmsDepartments { get; }

    /// <summary>Gets the tracked set of HRMS employees.</summary>
    DbSet<HrmsEmployee> HrmsEmployees { get; }

    /// <summary>Gets the tracked set of HRMS attendance records.</summary>
    DbSet<HrmsAttendanceRecord> HrmsAttendanceRecords { get; }

    /// <summary>Gets the tracked set of HRMS leave requests.</summary>
    DbSet<HrmsLeaveRequest> HrmsLeaveRequests { get; }

    /// <summary>Gets the tracked set of HRMS payroll runs.</summary>
    DbSet<HrmsPayrollRun> HrmsPayrollRuns { get; }

    /// <summary>Generates the next unique Medical Record Number from the SQL Server sequence.</summary>
    Task<string> GenerateNextMrnAsync(CancellationToken ct = default);

    /// <summary>Generates the next unique pre-authorization reference number from the SQL Server sequence.</summary>
    Task<string> GenerateNextPreAuthReferenceAsync(CancellationToken ct = default);

    /// <summary>Persists pending entity changes and dispatches domain-event audit entries atomically.</summary>
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

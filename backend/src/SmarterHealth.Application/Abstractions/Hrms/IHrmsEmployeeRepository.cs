namespace SmarterHealth.Application.Abstractions.Hrms;

/// <summary>
/// Dapper-backed repository for HRMS employee directory, departments, and staff user synchronization.
/// </summary>
public interface IHrmsEmployeeRepository
{
    /// <summary>Returns all active HRMS employees ordered by employee code.</summary>
    Task<IReadOnlyList<HrmsEmployeeDto>> GetActiveEmployeesAsync(CancellationToken ct = default);

    /// <summary>Returns an employee by primary key, or <c>null</c> if not found.</summary>
    Task<HrmsEmployeeDto?> GetEmployeeByIdAsync(int employeeId, CancellationToken ct = default);

    /// <summary>Returns an employee by employee code, or <c>null</c> if not found.</summary>
    Task<HrmsEmployeeDto?> GetEmployeeByCodeAsync(string employeeCode, CancellationToken ct = default);

    /// <summary>Returns employees matching any of the provided employee codes.</summary>
    Task<IReadOnlyList<HrmsEmployeeDto>> GetEmployeesByCodesAsync(
        IEnumerable<string> employeeCodes,
        CancellationToken ct = default);

    /// <summary>Creates a new HRMS employee, auto-creating the department if missing.</summary>
    Task<HrmsEmployeeDto> CreateEmployeeAsync(
        string fullName,
        string deptName,
        string roleTitle,
        string shiftType,
        decimal monthlyGross,
        Guid? userId = null,
        CancellationToken ct = default);

    /// <summary>Creates multiple HRMS employees in a single SQL transaction.</summary>
    Task<IReadOnlyList<HrmsEmployeeDto>> BulkCreateEmployeesAsync(
        IReadOnlyList<HrmsEmployeeWriteItem> items,
        CancellationToken ct = default);

    /// <summary>Updates an existing HRMS employee, returning <c>null</c> if not found.</summary>
    Task<HrmsEmployeeDto?> UpdateEmployeeAsync(
        int employeeId,
        string fullName,
        string deptName,
        string roleTitle,
        string shiftType,
        decimal monthlyGross,
        CancellationToken ct = default);

    /// <summary>Creates HRMS employee profiles for any active non-Patient user accounts not yet linked.</summary>
    Task SyncMissingStaffUsersAsync(CancellationToken ct = default);

    /// <summary>Creates an HRMS employee profile for a newly registered staff user if missing.</summary>
    Task EnsureStaffEmployeeForUserAsync(
        Guid userId,
        string fullName,
        string roleName,
        string? department,
        CancellationToken ct = default);
}

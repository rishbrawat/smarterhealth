namespace SmarterHealth.Application.Abstractions.Hrms;

/// <summary>
/// Dapper-backed repository for HRMS payroll run statuses and lock checks.
/// </summary>
public interface IHrmsPayrollRepository
{
    /// <summary>Returns a mapping of pay month (YYYY-MM) to payroll workflow status.</summary>
    Task<Dictionary<string, string>> GetPayrollStatusesAsync(CancellationToken ct = default);

    /// <summary>Returns recent payroll runs ordered by pay month descending.</summary>
    Task<IReadOnlyList<HrmsPayrollRunDto>> GetRecentPayrollRunsAsync(int top = 6, CancellationToken ct = default);

    /// <summary>Checks whether payroll for the specified YYYY-MM month is locked (status != 'draft').</summary>
    Task<bool> IsPayrollLockedAsync(string payMonth, CancellationToken ct = default);

    /// <summary>Checks whether payroll for any of the specified YYYY-MM months is locked.</summary>
    Task<bool> AnyPayrollLockedAsync(IEnumerable<string> payMonths, CancellationToken ct = default);

    /// <summary>Creates or updates the payroll workflow status for a YYYY-MM month.</summary>
    Task<HrmsPayrollRunDto> UpsertPayrollStatusAsync(
        string payMonth,
        string status,
        CancellationToken ct = default);
}

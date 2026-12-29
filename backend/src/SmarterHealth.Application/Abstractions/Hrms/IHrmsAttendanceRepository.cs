namespace SmarterHealth.Application.Abstractions.Hrms;

/// <summary>
/// Dapper-backed repository for HRMS attendance tracking.
/// </summary>
public interface IHrmsAttendanceRepository
{
    /// <summary>Returns attendance records optionally bounded by an inclusive date range.</summary>
    Task<IReadOnlyList<HrmsAttendanceDto>> GetAttendanceAsync(
        DateOnly? startDate,
        DateOnly? endDate,
        CancellationToken ct = default);

    /// <summary>Creates or updates a single attendance record.</summary>
    Task<HrmsAttendanceDto> UpsertAttendanceAsync(
        HrmsAttendanceWriteItem item,
        CancellationToken ct = default);

    /// <summary>Creates or updates multiple attendance records in a single SQL transaction.</summary>
    Task<IReadOnlyList<HrmsAttendanceDto>> BulkUpsertAttendanceAsync(
        IReadOnlyList<HrmsAttendanceWriteItem> items,
        CancellationToken ct = default);
}

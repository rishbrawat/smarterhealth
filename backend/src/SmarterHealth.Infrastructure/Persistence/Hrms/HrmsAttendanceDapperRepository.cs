using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions.Hrms;

namespace SmarterHealth.Infrastructure.Persistence.Hrms;

/// <summary>
/// Dapper repository for HRMS attendance tracking.
/// </summary>
public sealed class HrmsAttendanceDapperRepository(IConfiguration configuration)
    : HrmsDapperBase(configuration), IHrmsAttendanceRepository
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsAttendanceDto>> GetAttendanceAsync(
        DateOnly? startDate,
        DateOnly? endDate,
        CancellationToken ct = default)
    {
        var sql = """
            SELECT
                a.AttendanceId,
                a.EmployeeId,
                e.EmployeeCode,
                a.AttendanceDate,
                a.Status,
                a.CheckInTime,
                a.CheckOutTime,
                a.HoursWorked,
                a.IsLate,
                a.IsManual
            FROM dbo.HrmsAttendanceRecords a
            INNER JOIN dbo.HrmsEmployees e ON a.EmployeeId = e.EmployeeId
            """;

        object? parameters = null;
        if (startDate.HasValue && endDate.HasValue)
        {
            sql += "\nWHERE a.AttendanceDate >= @StartDate AND a.AttendanceDate <= @EndDate";
            parameters = new
            {
                StartDate = startDate.Value.ToDateTime(TimeOnly.MinValue),
                EndDate = endDate.Value.ToDateTime(TimeOnly.MinValue)
            };
        }

        sql += "\nORDER BY a.AttendanceDate, e.EmployeeCode;";

        await using var conn = await OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<HrmsAttendanceRow>(
            new CommandDefinition(sql, parameters, cancellationToken: ct));
        return rows.Select(MapAttendance).ToList();
    }

    /// <inheritdoc />
    public async Task<HrmsAttendanceDto> UpsertAttendanceAsync(
        HrmsAttendanceWriteItem item,
        CancellationToken ct = default)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);
        var result = await UpsertAttendanceInternalAsync(conn, tx, item, ct);
        await tx.CommitAsync(ct);
        return result;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsAttendanceDto>> BulkUpsertAttendanceAsync(
        IReadOnlyList<HrmsAttendanceWriteItem> items,
        CancellationToken ct = default)
    {
        if (items.Count == 0)
        {
            return [];
        }

        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var saved = new Dictionary<(int EmployeeId, DateOnly Date), HrmsAttendanceDto>();
        foreach (var item in items)
        {
            var result = await UpsertAttendanceInternalAsync(conn, tx, item, ct);
            saved[(item.EmployeeId, item.AttendanceDate)] = result;
        }

        await tx.CommitAsync(ct);
        return saved.Values.ToList();
    }

    private static HrmsAttendanceDto MapAttendance(HrmsAttendanceRow r) =>
        new(
            r.AttendanceId,
            r.EmployeeId,
            r.EmployeeCode,
            DateOnly.FromDateTime(r.AttendanceDate),
            r.Status,
            r.CheckInTime.HasValue ? TimeOnly.FromTimeSpan(r.CheckInTime.Value) : null,
            r.CheckOutTime.HasValue ? TimeOnly.FromTimeSpan(r.CheckOutTime.Value) : null,
            r.HoursWorked,
            r.IsLate,
            r.IsManual);

    private sealed class HrmsAttendanceRow
    {
        public int AttendanceId { get; set; }
        public int EmployeeId { get; set; }
        public string EmployeeCode { get; set; } = string.Empty;
        public DateTime AttendanceDate { get; set; }
        public string Status { get; set; } = string.Empty;
        public TimeSpan? CheckInTime { get; set; }
        public TimeSpan? CheckOutTime { get; set; }
        public decimal HoursWorked { get; set; }
        public bool IsLate { get; set; }
        public bool IsManual { get; set; }
    }
}

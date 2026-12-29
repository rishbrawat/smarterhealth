using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions.Hrms;

namespace SmarterHealth.Infrastructure.Persistence.Hrms;

/// <summary>
/// Dapper repository for HRMS leave requests and transactional attendance updates on approval.
/// </summary>
public sealed class HrmsLeaveDapperRepository(IConfiguration configuration)
    : HrmsDapperBase(configuration), IHrmsLeaveRepository
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsLeaveDto>> GetLeavesAsync(int? top = null, CancellationToken ct = default)
    {
        var topClause = top is > 0 ? $"TOP ({top.Value}) " : string.Empty;
        var sql = $"""
            SELECT {topClause}
                l.LeaveRequestId,
                l.EmployeeId,
                e.EmployeeCode,
                e.FullName AS EmployeeName,
                l.LeaveType,
                l.FromDate,
                l.ToDate,
                l.Reason,
                l.Status,
                l.CreatedAt
            FROM dbo.HrmsLeaveRequests l
            INNER JOIN dbo.HrmsEmployees e ON l.EmployeeId = e.EmployeeId
            ORDER BY l.CreatedAt DESC;
            """;

        await using var conn = await OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<HrmsLeaveRow>(new CommandDefinition(sql, cancellationToken: ct));
        return rows.Select(MapLeave).ToList();
    }

    /// <inheritdoc />
    public async Task<HrmsLeaveDto> CreateLeaveAsync(
        int employeeId,
        string employeeCode,
        string employeeName,
        string leaveType,
        DateOnly fromDate,
        DateOnly toDate,
        string reason,
        CancellationToken ct = default)
    {
        const string sql = """
            INSERT INTO dbo.HrmsLeaveRequests
                (EmployeeId, LeaveType, FromDate, ToDate, Reason, Status, CreatedAt)
            OUTPUT INSERTED.LeaveRequestId
            VALUES
                (@EmployeeId, @LeaveType, @FromDate, @ToDate, @Reason, 'Pending', @CreatedAt);
            """;

        var now = DateTime.UtcNow;
        await using var conn = await OpenConnectionAsync(ct);
        var id = await conn.ExecuteScalarAsync<int>(new CommandDefinition(
            sql,
            new
            {
                EmployeeId = employeeId,
                LeaveType = leaveType,
                FromDate = fromDate.ToDateTime(TimeOnly.MinValue),
                ToDate = toDate.ToDateTime(TimeOnly.MinValue),
                Reason = reason,
                CreatedAt = now
            },
            cancellationToken: ct));

        return new HrmsLeaveDto(
            id, employeeId, employeeCode, employeeName, leaveType, fromDate, toDate, reason, "Pending", now);
    }

    /// <inheritdoc />
    public async Task<HrmsLeaveDto?> DecideLeaveAsync(
        int leaveRequestId,
        bool approved,
        CancellationToken ct = default)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        const string findSql = """
            SELECT
                l.LeaveRequestId,
                l.EmployeeId,
                e.EmployeeCode,
                e.FullName AS EmployeeName,
                l.LeaveType,
                l.FromDate,
                l.ToDate,
                l.Reason,
                l.Status,
                l.CreatedAt
            FROM dbo.HrmsLeaveRequests l
            INNER JOIN dbo.HrmsEmployees e ON l.EmployeeId = e.EmployeeId
            WHERE l.LeaveRequestId = @LeaveRequestId;
            """;

        var row = await conn.QueryFirstOrDefaultAsync<HrmsLeaveRow>(
            new CommandDefinition(findSql, new { LeaveRequestId = leaveRequestId }, tx, cancellationToken: ct));
        if (row is null)
        {
            return null;
        }

        var newStatus = approved ? "Approved" : "Rejected";
        const string updateSql = """
            UPDATE dbo.HrmsLeaveRequests
            SET Status = @Status
            WHERE LeaveRequestId = @LeaveRequestId;
            """;

        await conn.ExecuteAsync(new CommandDefinition(
            updateSql,
            new { Status = newStatus, LeaveRequestId = leaveRequestId },
            tx,
            cancellationToken: ct));

        if (approved)
        {
            var attendanceStatus = string.Equals(row.LeaveType, "Unpaid", StringComparison.OrdinalIgnoreCase)
                ? "A"
                : "L";

            var fromDate = DateOnly.FromDateTime(row.FromDate);
            var toDate = DateOnly.FromDateTime(row.ToDate);

            for (var date = fromDate; date <= toDate; date = date.AddDays(1))
            {
                if (date.DayOfWeek == DayOfWeek.Sunday)
                {
                    continue;
                }

                await UpsertAttendanceInternalAsync(
                    conn,
                    tx,
                    new HrmsAttendanceWriteItem(
                        row.EmployeeId,
                        row.EmployeeCode,
                        date,
                        attendanceStatus,
                        CheckInTime: null,
                        CheckOutTime: null,
                        HoursWorked: 0m,
                        IsLate: false,
                        IsManual: true),
                    ct);
            }
        }

        await tx.CommitAsync(ct);
        return MapLeave(row) with { Status = newStatus };
    }

    private static HrmsLeaveDto MapLeave(HrmsLeaveRow r) =>
        new(
            r.LeaveRequestId,
            r.EmployeeId,
            r.EmployeeCode,
            r.EmployeeName,
            r.LeaveType,
            DateOnly.FromDateTime(r.FromDate),
            DateOnly.FromDateTime(r.ToDate),
            r.Reason,
            r.Status,
            r.CreatedAt);

    private sealed class HrmsLeaveRow
    {
        public int LeaveRequestId { get; set; }
        public int EmployeeId { get; set; }
        public string EmployeeCode { get; set; } = string.Empty;
        public string EmployeeName { get; set; } = string.Empty;
        public string LeaveType { get; set; } = string.Empty;
        public DateTime FromDate { get; set; }
        public DateTime ToDate { get; set; }
        public string Reason { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
    }
}

using System.Data;
using System.Globalization;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions.Hrms;

namespace SmarterHealth.Infrastructure.Persistence.Hrms;

/// <summary>
/// Shared connection factory, Dapper type handlers, and helper queries for HRMS Dapper repositories.
/// </summary>
public abstract class HrmsDapperBase
{
    private readonly string _connectionString;

    static HrmsDapperBase()
    {
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
        SqlMapper.AddTypeHandler(new TimeOnlyTypeHandler());
    }

    /// <summary>Initializes the base repository with the configured SQL Server connection string.</summary>
    protected HrmsDapperBase(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("SQL Server connection string 'DefaultConnection' is not configured.");
    }

    /// <summary>Opens and returns a new SQL Server connection.</summary>
    protected async Task<SqlConnection> OpenConnectionAsync(CancellationToken ct)
    {
        var conn = new SqlConnection(_connectionString);
        await conn.OpenAsync(ct);
        return conn;
    }

    /// <summary>Shared transactional attendance upsert used by both attendance and leave repositories.</summary>
    protected static async Task<HrmsAttendanceDto> UpsertAttendanceInternalAsync(
        SqlConnection conn,
        SqlTransaction tx,
        HrmsAttendanceWriteItem item,
        CancellationToken ct)
    {
        var dbDate = item.AttendanceDate.ToDateTime(TimeOnly.MinValue);
        var dbCheckIn = item.CheckInTime?.ToTimeSpan();
        var dbCheckOut = item.CheckOutTime?.ToTimeSpan();

        const string findSql = """
            SELECT AttendanceId, IsLate
            FROM dbo.HrmsAttendanceRecords
            WHERE EmployeeId = @EmployeeId AND AttendanceDate = @AttendanceDate;
            """;

        var existing = await conn.QueryFirstOrDefaultAsync<(int AttendanceId, bool IsLate)?>(
            new CommandDefinition(
                findSql,
                new { item.EmployeeId, AttendanceDate = dbDate },
                tx,
                cancellationToken: ct));

        if (existing is null)
        {
            const string insertSql = """
                INSERT INTO dbo.HrmsAttendanceRecords
                    (EmployeeId, AttendanceDate, Status, CheckInTime, CheckOutTime, HoursWorked, IsLate, IsManual)
                OUTPUT INSERTED.AttendanceId
                VALUES
                    (@EmployeeId, @AttendanceDate, @Status, @CheckInTime, @CheckOutTime, @HoursWorked, @IsLate, @IsManual);
                """;

            var id = await conn.ExecuteScalarAsync<int>(new CommandDefinition(
                insertSql,
                new
                {
                    item.EmployeeId,
                    AttendanceDate = dbDate,
                    item.Status,
                    CheckInTime = dbCheckIn,
                    CheckOutTime = dbCheckOut,
                    item.HoursWorked,
                    item.IsLate,
                    item.IsManual
                },
                tx,
                cancellationToken: ct));

            return new HrmsAttendanceDto(
                id,
                item.EmployeeId,
                item.EmployeeCode,
                item.AttendanceDate,
                item.Status,
                item.CheckInTime,
                item.CheckOutTime,
                item.HoursWorked,
                item.IsLate,
                item.IsManual);
        }

        const string updateSql = """
            UPDATE dbo.HrmsAttendanceRecords
            SET Status = @Status,
                CheckInTime = @CheckInTime,
                CheckOutTime = @CheckOutTime,
                HoursWorked = @HoursWorked,
                IsManual = 1
            WHERE AttendanceId = @AttendanceId;
            """;

        await conn.ExecuteAsync(new CommandDefinition(
            updateSql,
            new
            {
                existing.Value.AttendanceId,
                item.Status,
                CheckInTime = dbCheckIn,
                CheckOutTime = dbCheckOut,
                item.HoursWorked
            },
            tx,
            cancellationToken: ct));

        return new HrmsAttendanceDto(
            existing.Value.AttendanceId,
            item.EmployeeId,
            item.EmployeeCode,
            item.AttendanceDate,
            item.Status,
            item.CheckInTime,
            item.CheckOutTime,
            item.HoursWorked,
            existing.Value.IsLate,
            true);
    }

    private sealed class DateOnlyTypeHandler : SqlMapper.TypeHandler<DateOnly>
    {
        public override void SetValue(IDbDataParameter parameter, DateOnly value)
        {
            parameter.DbType = DbType.Date;
            parameter.Value = value.ToDateTime(TimeOnly.MinValue);
        }

        public override DateOnly Parse(object value) =>
            value is DateTime dt
                ? DateOnly.FromDateTime(dt)
                : DateOnly.Parse(Convert.ToString(value, CultureInfo.InvariantCulture)!, CultureInfo.InvariantCulture);
    }

    private sealed class TimeOnlyTypeHandler : SqlMapper.TypeHandler<TimeOnly>
    {
        public override void SetValue(IDbDataParameter parameter, TimeOnly value)
        {
            parameter.DbType = DbType.Time;
            parameter.Value = value.ToTimeSpan();
        }

        public override TimeOnly Parse(object value) =>
            value is TimeSpan ts
                ? TimeOnly.FromTimeSpan(ts)
                : TimeOnly.Parse(Convert.ToString(value, CultureInfo.InvariantCulture)!, CultureInfo.InvariantCulture);
    }
}

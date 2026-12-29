using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions.Hrms;

namespace SmarterHealth.Infrastructure.Persistence.Hrms;

/// <summary>
/// Dapper repository for HRMS payroll run statuses and lock checks.
/// </summary>
public sealed class HrmsPayrollDapperRepository(IConfiguration configuration)
    : HrmsDapperBase(configuration), IHrmsPayrollRepository
{
    /// <inheritdoc />
    public async Task<Dictionary<string, string>> GetPayrollStatusesAsync(CancellationToken ct = default)
    {
        const string sql = "SELECT PayMonth, Status FROM dbo.HrmsPayrollRuns;";
        await using var conn = await OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(string PayMonth, string Status)>(
            new CommandDefinition(sql, cancellationToken: ct));
        return rows.ToDictionary(r => r.PayMonth, r => r.Status, StringComparer.Ordinal);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsPayrollRunDto>> GetRecentPayrollRunsAsync(int top = 6, CancellationToken ct = default)
    {
        var sql = $"""
            SELECT TOP ({Math.Max(1, top)}) PayrollRunId, PayMonth, Status, UpdatedAt
            FROM dbo.HrmsPayrollRuns
            ORDER BY PayMonth DESC;
            """;

        await using var conn = await OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<HrmsPayrollRunDto>(new CommandDefinition(sql, cancellationToken: ct));
        return rows.ToList();
    }

    /// <inheritdoc />
    public async Task<bool> IsPayrollLockedAsync(string payMonth, CancellationToken ct = default)
    {
        const string sql = """
            SELECT COUNT(1)
            FROM dbo.HrmsPayrollRuns
            WHERE PayMonth = @PayMonth AND Status <> 'draft';
            """;

        await using var conn = await OpenConnectionAsync(ct);
        var count = await conn.ExecuteScalarAsync<int>(
            new CommandDefinition(sql, new { PayMonth = payMonth }, cancellationToken: ct));
        return count > 0;
    }

    /// <inheritdoc />
    public async Task<bool> AnyPayrollLockedAsync(IEnumerable<string> payMonths, CancellationToken ct = default)
    {
        var months = payMonths
            .Where(m => !string.IsNullOrWhiteSpace(m))
            .Distinct(StringComparer.Ordinal)
            .ToArray();

        if (months.Length == 0)
        {
            return false;
        }

        const string sql = """
            SELECT COUNT(1)
            FROM dbo.HrmsPayrollRuns
            WHERE PayMonth IN @Months AND Status <> 'draft';
            """;

        await using var conn = await OpenConnectionAsync(ct);
        var count = await conn.ExecuteScalarAsync<int>(
            new CommandDefinition(sql, new { Months = months }, cancellationToken: ct));
        return count > 0;
    }

    /// <inheritdoc />
    public async Task<HrmsPayrollRunDto> UpsertPayrollStatusAsync(
        string payMonth,
        string status,
        CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        const string findSql = "SELECT PayrollRunId FROM dbo.HrmsPayrollRuns WHERE PayMonth = @PayMonth;";
        var existingId = await conn.QueryFirstOrDefaultAsync<int?>(
            new CommandDefinition(findSql, new { PayMonth = payMonth }, tx, cancellationToken: ct));

        int id;
        if (existingId is null)
        {
            const string insertSql = """
                INSERT INTO dbo.HrmsPayrollRuns (PayMonth, Status, UpdatedAt)
                OUTPUT INSERTED.PayrollRunId
                VALUES (@PayMonth, @Status, @UpdatedAt);
                """;
            id = await conn.ExecuteScalarAsync<int>(new CommandDefinition(
                insertSql,
                new { PayMonth = payMonth, Status = status, UpdatedAt = now },
                tx,
                cancellationToken: ct));
        }
        else
        {
            const string updateSql = """
                UPDATE dbo.HrmsPayrollRuns
                SET Status = @Status, UpdatedAt = @UpdatedAt
                WHERE PayrollRunId = @PayrollRunId;
                """;
            await conn.ExecuteAsync(new CommandDefinition(
                updateSql,
                new { PayrollRunId = existingId.Value, Status = status, UpdatedAt = now },
                tx,
                cancellationToken: ct));
            id = existingId.Value;
        }

        await tx.CommitAsync(ct);
        return new HrmsPayrollRunDto(id, payMonth, status, now);
    }
}

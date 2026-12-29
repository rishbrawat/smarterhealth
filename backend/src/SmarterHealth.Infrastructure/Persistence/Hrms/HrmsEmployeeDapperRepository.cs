using System.Globalization;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Infrastructure.Persistence.Hrms;

/// <summary>
/// Dapper repository for HRMS employees, departments, and staff user synchronization.
/// </summary>
public sealed class HrmsEmployeeDapperRepository(IConfiguration configuration)
    : HrmsDapperBase(configuration), IHrmsEmployeeRepository
{
    private const string EmployeeSelectColumns = """
        SELECT
            e.EmployeeId,
            e.EmployeeCode,
            e.FullName,
            e.DepartmentId,
            d.DepartmentName,
            e.RoleTitle,
            e.ShiftType,
            e.MonthlyGross,
            e.UserId,
            e.IsActive,
            e.CreatedAt
        FROM dbo.HrmsEmployees e
        INNER JOIN dbo.HrmsDepartments d ON e.DepartmentId = d.DepartmentId
        """;

    private static string NormalizeDepartmentName(string? deptName) =>
        string.IsNullOrWhiteSpace(deptName) ? "Admin" : deptName.Trim();

    private static string NormalizeRole(string? role) =>
        string.IsNullOrWhiteSpace(role) ? "Staff" : role.Trim();

    private static string NormalizeShift(string? shift) =>
        string.Equals(shift, "Night", StringComparison.OrdinalIgnoreCase) ? "Night" : "Day";

    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsEmployeeDto>> GetActiveEmployeesAsync(CancellationToken ct = default)
    {
        var sql = $"{EmployeeSelectColumns}\nWHERE e.IsActive = 1\nORDER BY e.EmployeeCode;";
        await using var conn = await OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<HrmsEmployeeRow>(new CommandDefinition(sql, cancellationToken: ct));
        return rows.Select(MapEmployee).ToList();
    }

    /// <inheritdoc />
    public async Task<HrmsEmployeeDto?> GetEmployeeByIdAsync(int employeeId, CancellationToken ct = default)
    {
        var sql = $"{EmployeeSelectColumns}\nWHERE e.EmployeeId = @EmployeeId;";
        await using var conn = await OpenConnectionAsync(ct);
        var row = await conn.QueryFirstOrDefaultAsync<HrmsEmployeeRow>(
            new CommandDefinition(sql, new { EmployeeId = employeeId }, cancellationToken: ct));
        return row is null ? null : MapEmployee(row);
    }

    /// <inheritdoc />
    public async Task<HrmsEmployeeDto?> GetEmployeeByCodeAsync(string employeeCode, CancellationToken ct = default)
    {
        var sql = $"{EmployeeSelectColumns}\nWHERE e.EmployeeCode = @EmployeeCode;";
        await using var conn = await OpenConnectionAsync(ct);
        var row = await conn.QueryFirstOrDefaultAsync<HrmsEmployeeRow>(
            new CommandDefinition(sql, new { EmployeeCode = employeeCode.Trim() }, cancellationToken: ct));
        return row is null ? null : MapEmployee(row);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsEmployeeDto>> GetEmployeesByCodesAsync(
        IEnumerable<string> employeeCodes,
        CancellationToken ct = default)
    {
        var codes = employeeCodes
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        if (codes.Length == 0)
        {
            return [];
        }

        var sql = $"{EmployeeSelectColumns}\nWHERE e.EmployeeCode IN @Codes;";
        await using var conn = await OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<HrmsEmployeeRow>(
            new CommandDefinition(sql, new { Codes = codes }, cancellationToken: ct));
        return rows.Select(MapEmployee).ToList();
    }

    /// <inheritdoc />
    public async Task<HrmsEmployeeDto> CreateEmployeeAsync(
        string fullName,
        string deptName,
        string roleTitle,
        string shiftType,
        decimal monthlyGross,
        Guid? userId = null,
        CancellationToken ct = default)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var normalizedDept = NormalizeDepartmentName(deptName);
        var deptId = await EnsureDepartmentAsync(conn, tx, normalizedDept, ct);
        var nextCode = $"E{await GetMaxEmployeeCodeNumberAsync(conn, tx, ct) + 1}";
        var now = DateTime.UtcNow;

        const string insertSql = """
            INSERT INTO dbo.HrmsEmployees
                (UserId, EmployeeCode, FullName, DepartmentId, RoleTitle, ShiftType, MonthlyGross, IsActive, CreatedAt)
            OUTPUT INSERTED.EmployeeId
            VALUES
                (@UserId, @EmployeeCode, @FullName, @DepartmentId, @RoleTitle, @ShiftType, @MonthlyGross, 1, @CreatedAt);
            """;

        var employeeId = await conn.ExecuteScalarAsync<int>(new CommandDefinition(
            insertSql,
            new
            {
                UserId = userId,
                EmployeeCode = nextCode,
                FullName = fullName.Trim(),
                DepartmentId = deptId,
                RoleTitle = NormalizeRole(roleTitle),
                ShiftType = NormalizeShift(shiftType),
                MonthlyGross = monthlyGross,
                CreatedAt = now
            },
            tx,
            cancellationToken: ct));

        await tx.CommitAsync(ct);

        return new HrmsEmployeeDto(
            employeeId, nextCode, fullName.Trim(), deptId, normalizedDept,
            NormalizeRole(roleTitle), NormalizeShift(shiftType), monthlyGross, userId, true, now);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<HrmsEmployeeDto>> BulkCreateEmployeesAsync(
        IReadOnlyList<HrmsEmployeeWriteItem> items,
        CancellationToken ct = default)
    {
        if (items.Count == 0)
        {
            return [];
        }

        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        var deptCache = await LoadDepartmentCacheAsync(conn, tx, ct);
        var nextCodeNumber = await GetMaxEmployeeCodeNumberAsync(conn, tx, ct);
        var now = DateTime.UtcNow;
        var results = new List<HrmsEmployeeDto>(items.Count);

        const string insertSql = """
            INSERT INTO dbo.HrmsEmployees
                (UserId, EmployeeCode, FullName, DepartmentId, RoleTitle, ShiftType, MonthlyGross, IsActive, CreatedAt)
            OUTPUT INSERTED.EmployeeId
            VALUES
                (@UserId, @EmployeeCode, @FullName, @DepartmentId, @RoleTitle, @ShiftType, @MonthlyGross, 1, @CreatedAt);
            """;

        foreach (var item in items)
        {
            var normalizedDept = NormalizeDepartmentName(item.DeptName);
            if (!deptCache.TryGetValue(normalizedDept, out var deptId))
            {
                deptId = await InsertDepartmentAsync(conn, tx, normalizedDept, ct);
                deptCache[normalizedDept] = deptId;
            }

            nextCodeNumber++;
            var code = $"E{nextCodeNumber}";
            var name = item.FullName.Trim();
            var role = NormalizeRole(item.RoleTitle);
            var shift = NormalizeShift(item.ShiftType);

            var employeeId = await conn.ExecuteScalarAsync<int>(new CommandDefinition(
                insertSql,
                new
                {
                    item.UserId,
                    EmployeeCode = code,
                    FullName = name,
                    DepartmentId = deptId,
                    RoleTitle = role,
                    ShiftType = shift,
                    item.MonthlyGross,
                    CreatedAt = now
                },
                tx,
                cancellationToken: ct));

            results.Add(new HrmsEmployeeDto(
                employeeId, code, name, deptId, normalizedDept, role, shift, item.MonthlyGross, item.UserId, true, now));
        }

        await tx.CommitAsync(ct);
        return results;
    }

    /// <inheritdoc />
    public async Task<HrmsEmployeeDto?> UpdateEmployeeAsync(
        int employeeId,
        string fullName,
        string deptName,
        string roleTitle,
        string shiftType,
        decimal monthlyGross,
        CancellationToken ct = default)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        const string selectSql = """
            SELECT EmployeeId, EmployeeCode, UserId, IsActive, CreatedAt
            FROM dbo.HrmsEmployees
            WHERE EmployeeId = @EmployeeId;
            """;

        var existing = await conn.QueryFirstOrDefaultAsync<HrmsEmployeeMetaRow>(
            new CommandDefinition(selectSql, new { EmployeeId = employeeId }, tx, cancellationToken: ct));
        if (existing is null)
        {
            return null;
        }

        var normalizedDept = NormalizeDepartmentName(deptName);
        var deptId = await EnsureDepartmentAsync(conn, tx, normalizedDept, ct);
        var name = fullName.Trim();
        var role = NormalizeRole(roleTitle);
        var shift = NormalizeShift(shiftType);

        const string updateSql = """
            UPDATE dbo.HrmsEmployees
            SET FullName = @FullName,
                DepartmentId = @DepartmentId,
                RoleTitle = @RoleTitle,
                ShiftType = @ShiftType,
                MonthlyGross = @MonthlyGross
            WHERE EmployeeId = @EmployeeId;
            """;

        await conn.ExecuteAsync(new CommandDefinition(
            updateSql,
            new { EmployeeId = employeeId, FullName = name, DepartmentId = deptId, RoleTitle = role, ShiftType = shift, MonthlyGross = monthlyGross },
            tx,
            cancellationToken: ct));

        await tx.CommitAsync(ct);

        return new HrmsEmployeeDto(
            employeeId, existing.EmployeeCode, name, deptId, normalizedDept,
            role, shift, monthlyGross, existing.UserId, existing.IsActive, existing.CreatedAt);
    }

    /// <inheritdoc />
    public async Task SyncMissingStaffUsersAsync(CancellationToken ct = default)
    {
        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        const string missingSql = """
            SELECT u.UserId, u.FullName, u.Department, r.RoleName
            FROM dbo.Users u
            INNER JOIN dbo.Roles r ON u.RoleId = r.RoleId
            WHERE u.IsActive = 1
              AND r.RoleName <> @PatientRole
              AND NOT EXISTS (
                  SELECT 1 FROM dbo.HrmsEmployees e WHERE e.UserId = u.UserId
              )
            ORDER BY u.CreatedAt;
            """;

        var missingUsers = (await conn.QueryAsync<MissingStaffUserRow>(
            new CommandDefinition(missingSql, new { PatientRole = UserRoles.Patient }, tx, cancellationToken: ct)))
            .ToList();

        if (missingUsers.Count == 0)
        {
            await tx.CommitAsync(ct);
            return;
        }

        var deptCache = await LoadDepartmentCacheAsync(conn, tx, ct);
        var nextCodeNumber = await GetMaxEmployeeCodeNumberAsync(conn, tx, ct);
        var now = DateTime.UtcNow;

        const string insertSql = """
            INSERT INTO dbo.HrmsEmployees
                (UserId, EmployeeCode, FullName, DepartmentId, RoleTitle, ShiftType, MonthlyGross, IsActive, CreatedAt)
            VALUES
                (@UserId, @EmployeeCode, @FullName, @DepartmentId, @RoleTitle, 'Day', @MonthlyGross, 1, @CreatedAt);
            """;

        foreach (var user in missingUsers)
        {
            var deptName = string.IsNullOrWhiteSpace(user.Department)
                ? (user.RoleName == UserRoles.Doctor ? "Medical" : "Admin")
                : user.Department.Trim();

            if (!deptCache.TryGetValue(deptName, out var deptId))
            {
                deptId = await InsertDepartmentAsync(conn, tx, deptName, ct);
                deptCache[deptName] = deptId;
            }

            nextCodeNumber++;
            var defaultMonthlyGross = user.RoleName switch
            {
                UserRoles.Doctor => 18000m,
                UserRoles.Admin => 7500m,
                _ => 4500m
            };

            await conn.ExecuteAsync(new CommandDefinition(
                insertSql,
                new
                {
                    user.UserId,
                    EmployeeCode = $"E{nextCodeNumber}",
                    user.FullName,
                    DepartmentId = deptId,
                    RoleTitle = user.RoleName,
                    MonthlyGross = defaultMonthlyGross,
                    CreatedAt = now
                },
                tx,
                cancellationToken: ct));
        }

        await tx.CommitAsync(ct);
    }

    /// <inheritdoc />
    public async Task EnsureStaffEmployeeForUserAsync(
        Guid userId,
        string fullName,
        string roleName,
        string? department,
        CancellationToken ct = default)
    {
        if (string.Equals(roleName, UserRoles.Patient, StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        await using var conn = await OpenConnectionAsync(ct);
        await using var tx = (SqlTransaction)await conn.BeginTransactionAsync(ct);

        const string existsSql = "SELECT COUNT(1) FROM dbo.HrmsEmployees WHERE UserId = @UserId;";
        var exists = await conn.ExecuteScalarAsync<int>(
            new CommandDefinition(existsSql, new { UserId = userId }, tx, cancellationToken: ct));
        if (exists > 0)
        {
            await tx.CommitAsync(ct);
            return;
        }

        var deptName = string.IsNullOrWhiteSpace(department)
            ? (roleName == UserRoles.Doctor ? "Medical" : "Admin")
            : department.Trim();
        var deptId = await EnsureDepartmentAsync(conn, tx, deptName, ct);
        var nextCode = $"E{await GetMaxEmployeeCodeNumberAsync(conn, tx, ct) + 1}";
        var defaultMonthlyGross = roleName switch
        {
            UserRoles.Doctor => 18000m,
            UserRoles.Admin => 7500m,
            _ => 4500m
        };

        const string insertSql = """
            INSERT INTO dbo.HrmsEmployees
                (UserId, EmployeeCode, FullName, DepartmentId, RoleTitle, ShiftType, MonthlyGross, IsActive, CreatedAt)
            VALUES
                (@UserId, @EmployeeCode, @FullName, @DepartmentId, @RoleTitle, 'Day', @MonthlyGross, 1, @CreatedAt);
            """;

        await conn.ExecuteAsync(new CommandDefinition(
            insertSql,
            new
            {
                UserId = userId,
                EmployeeCode = nextCode,
                FullName = fullName.Trim(),
                DepartmentId = deptId,
                RoleTitle = roleName,
                MonthlyGross = defaultMonthlyGross,
                CreatedAt = DateTime.UtcNow
            },
            tx,
            cancellationToken: ct));

        await tx.CommitAsync(ct);
    }

    private static async Task<Dictionary<string, int>> LoadDepartmentCacheAsync(
        SqlConnection conn,
        SqlTransaction tx,
        CancellationToken ct)
    {
        const string sql = "SELECT DepartmentId, DepartmentName FROM dbo.HrmsDepartments;";
        var rows = await conn.QueryAsync<(int DepartmentId, string DepartmentName)>(
            new CommandDefinition(sql, transaction: tx, cancellationToken: ct));

        var dict = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var row in rows)
        {
            dict[row.DepartmentName] = row.DepartmentId;
        }
        return dict;
    }

    private static async Task<int> EnsureDepartmentAsync(
        SqlConnection conn,
        SqlTransaction tx,
        string deptName,
        CancellationToken ct)
    {
        const string findSql = "SELECT DepartmentId FROM dbo.HrmsDepartments WHERE DepartmentName = @DepartmentName;";
        var existingId = await conn.QueryFirstOrDefaultAsync<int?>(
            new CommandDefinition(findSql, new { DepartmentName = deptName }, tx, cancellationToken: ct));
        return existingId ?? await InsertDepartmentAsync(conn, tx, deptName, ct);
    }

    private static Task<int> InsertDepartmentAsync(
        SqlConnection conn,
        SqlTransaction tx,
        string deptName,
        CancellationToken ct)
    {
        const string insertSql = """
            INSERT INTO dbo.HrmsDepartments (DepartmentName)
            OUTPUT INSERTED.DepartmentId
            VALUES (@DepartmentName);
            """;

        return conn.ExecuteScalarAsync<int>(new CommandDefinition(
            insertSql,
            new { DepartmentName = deptName },
            tx,
            cancellationToken: ct));
    }

    private static async Task<int> GetMaxEmployeeCodeNumberAsync(
        SqlConnection conn,
        SqlTransaction tx,
        CancellationToken ct)
    {
        const string sql = "SELECT EmployeeCode FROM dbo.HrmsEmployees;";
        var codes = await conn.QueryAsync<string>(new CommandDefinition(sql, transaction: tx, cancellationToken: ct));

        var maxNumber = 100;
        foreach (var code in codes)
        {
            if (code is { Length: > 1 } &&
                code[0] == 'E' &&
                int.TryParse(code.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out var number) &&
                number > maxNumber)
            {
                maxNumber = number;
            }
        }

        return maxNumber;
    }

    private static HrmsEmployeeDto MapEmployee(HrmsEmployeeRow r) =>
        new(r.EmployeeId, r.EmployeeCode, r.FullName, r.DepartmentId, r.DepartmentName, r.RoleTitle, r.ShiftType, r.MonthlyGross, r.UserId, r.IsActive, r.CreatedAt);

    private sealed class HrmsEmployeeRow
    {
        public int EmployeeId { get; set; }
        public string EmployeeCode { get; set; } = string.Empty;
        public string FullName { get; set; } = string.Empty;
        public int DepartmentId { get; set; }
        public string DepartmentName { get; set; } = string.Empty;
        public string RoleTitle { get; set; } = string.Empty;
        public string ShiftType { get; set; } = "Day";
        public decimal MonthlyGross { get; set; }
        public Guid? UserId { get; set; }
        public bool IsActive { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    private sealed class HrmsEmployeeMetaRow
    {
        public int EmployeeId { get; set; }
        public string EmployeeCode { get; set; } = string.Empty;
        public Guid? UserId { get; set; }
        public bool IsActive { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    private sealed class MissingStaffUserRow
    {
        public Guid UserId { get; set; }
        public string FullName { get; set; } = string.Empty;
        public string? Department { get; set; }
        public string RoleName { get; set; } = string.Empty;
    }
}

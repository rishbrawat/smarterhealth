using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes administrator endpoints for HRMS employee directory management.
/// </summary>
[Route("api/hrms")]
[Authorize(Roles = UserRoles.Admin)]
public sealed class HrmsController(IApplicationWriteDbContext db) : ApiControllerBase
{
    /// <summary>Returns all active HRMS employees, syncing any unlinked staff user accounts.</summary>
    [HttpGet("employees")]
    public async Task<ActionResult<IReadOnlyList<HrmsEmployeeResponse>>> GetEmployees(CancellationToken ct)
    {
        await SyncMissingStaffUsersAsync(ct);

        var items = await db.HrmsEmployees
            .AsNoTracking()
            .Where(e => e.IsActive)
            .Include(e => e.Department)
            .OrderBy(e => e.EmployeeCode)
            .Select(e => new HrmsEmployeeResponse(
                e.EmployeeId,
                e.EmployeeCode,
                e.FullName,
                e.Department.DepartmentName,
                e.RoleTitle,
                e.ShiftType,
                e.MonthlyGross,
                e.UserId))
            .ToListAsync(ct);

        return Ok(items);
    }

    /// <summary>Adds a new employee record to HRMS.</summary>
    [HttpPost("employees")]
    public async Task<ActionResult<HrmsEmployeeResponse>> CreateEmployee(
        [FromBody] UpsertHrmsEmployeeRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || request.Gross <= 0)
        {
            return BadRequest(new { error = "Name and monthly gross salary above 0 are required." });
        }

        var department = await ResolveDepartmentAsync(request.Dept, ct);
        var nextCode = $"E{101 + await db.HrmsEmployees.CountAsync(ct)}";
        var entity = HrmsEmployee.Create(
            nextCode,
            request.Name,
            department.DepartmentId,
            request.Role,
            request.Shift,
            request.Gross);

        db.HrmsEmployees.Add(entity);
        await db.SaveChangesAsync(ct);

        return CreatedAtAction(nameof(GetEmployees), new HrmsEmployeeResponse(
            entity.EmployeeId,
            entity.EmployeeCode,
            entity.FullName,
            department.DepartmentName,
            entity.RoleTitle,
            entity.ShiftType,
            entity.MonthlyGross,
            entity.UserId));
    }

    /// <summary>Adds multiple employee records to HRMS in a single batch.</summary>
    [HttpPost("employees/bulk")]
    public async Task<ActionResult<IReadOnlyList<HrmsEmployeeResponse>>> BulkCreateEmployees(
        [FromBody] IReadOnlyList<UpsertHrmsEmployeeRequest> requests,
        CancellationToken ct)
    {
        if (requests is null || requests.Count == 0)
        {
            return BadRequest(new { error = "At least one employee record is required." });
        }

        var existingCount = await db.HrmsEmployees.CountAsync(ct);
        var created = new List<(HrmsEmployee Entity, string DeptName)>();

        foreach (var request in requests)
        {
            if (string.IsNullOrWhiteSpace(request.Name) || request.Gross <= 0)
            {
                continue;
            }

            var department = await ResolveDepartmentAsync(request.Dept, ct);
            existingCount++;
            var nextCode = $"E{100 + existingCount}";
            var entity = HrmsEmployee.Create(
                nextCode,
                request.Name.Trim(),
                department.DepartmentId,
                string.IsNullOrWhiteSpace(request.Role) ? "Staff" : request.Role.Trim(),
                string.Equals(request.Shift, "Night", StringComparison.OrdinalIgnoreCase) ? "Night" : "Day",
                request.Gross);

            db.HrmsEmployees.Add(entity);
            created.Add((entity, department.DepartmentName));
        }

        if (created.Count == 0)
        {
            return BadRequest(new { error = "No valid employee rows (name and gross > 0 required)." });
        }

        await db.SaveChangesAsync(ct);

        var result = created
            .Select(x => new HrmsEmployeeResponse(
                x.Entity.EmployeeId,
                x.Entity.EmployeeCode,
                x.Entity.FullName,
                x.DeptName,
                x.Entity.RoleTitle,
                x.Entity.ShiftType,
                x.Entity.MonthlyGross,
                x.Entity.UserId))
            .ToList();

        return Ok(result);
    }

    /// <summary>Updates an existing HRMS employee record.</summary>
    [HttpPut("employees/{employeeId:int}")]
    public async Task<ActionResult<HrmsEmployeeResponse>> UpdateEmployee(
        int employeeId,
        [FromBody] UpsertHrmsEmployeeRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || request.Gross <= 0)
        {
            return BadRequest(new { error = "Name and monthly gross salary above 0 are required." });
        }

        var entity = await db.HrmsEmployees.FirstOrDefaultAsync(e => e.EmployeeId == employeeId, ct);
        if (entity is null)
        {
            return NotFound(new { error = "Employee not found." });
        }

        var department = await ResolveDepartmentAsync(request.Dept, ct);
        entity.Update(request.Name, department.DepartmentId, request.Role, request.Shift, request.Gross);
        await db.SaveChangesAsync(ct);

        return Ok(new HrmsEmployeeResponse(
            entity.EmployeeId,
            entity.EmployeeCode,
            entity.FullName,
            department.DepartmentName,
            entity.RoleTitle,
            entity.ShiftType,
            entity.MonthlyGross,
            entity.UserId));
    }

    private async Task<HrmsDepartment> ResolveDepartmentAsync(string? deptName, CancellationToken ct)
    {
        var normalized = string.IsNullOrWhiteSpace(deptName) ? "Admin" : deptName.Trim();
        var department = await db.HrmsDepartments
            .FirstOrDefaultAsync(d => d.DepartmentName == normalized, ct);

        if (department is not null)
        {
            return department;
        }

        department = HrmsDepartment.Create(normalized);
        db.HrmsDepartments.Add(department);
        await db.SaveChangesAsync(ct);
        return department;
    }

    private async Task SyncMissingStaffUsersAsync(CancellationToken ct)
    {
        var linkedUserIds = await db.HrmsEmployees
            .Where(e => e.UserId != null)
            .Select(e => e.UserId!.Value)
            .ToListAsync(ct);

        var missingStaff = await db.Users
            .Include(u => u.Role)
            .Where(u => u.IsActive && u.Role.RoleName != UserRoles.Patient && !linkedUserIds.Contains(u.UserId))
            .OrderBy(u => u.CreatedAt)
            .ToListAsync(ct);

        if (missingStaff.Count == 0)
        {
            return;
        }

        var baseCount = await db.HrmsEmployees.CountAsync(ct);
        foreach (var user in missingStaff)
        {
            var deptName = string.IsNullOrWhiteSpace(user.Department)
                ? (user.Role.RoleName == UserRoles.Doctor ? "Medical" : "Admin")
                : user.Department.Trim();
            var department = await ResolveDepartmentAsync(deptName, ct);

            baseCount++;
            var employee = HrmsEmployee.Create(
                $"E{100 + baseCount}",
                user.FullName,
                department.DepartmentId,
                user.Role.RoleName,
                "Day",
                30000m,
                user.UserId);

            db.HrmsEmployees.Add(employee);
        }

        await db.SaveChangesAsync(ct);
    }
}

/// <summary>Response payload representing an HRMS employee.</summary>
public sealed record HrmsEmployeeResponse(
    int EmployeeId,
    string EmployeeCode,
    string Name,
    string Dept,
    string Role,
    string Shift,
    decimal Gross,
    Guid? UserId);

/// <summary>Request payload for creating or updating an HRMS employee.</summary>
public sealed record UpsertHrmsEmployeeRequest(
    string Name,
    string Dept,
    string Role,
    string Shift,
    decimal Gross);

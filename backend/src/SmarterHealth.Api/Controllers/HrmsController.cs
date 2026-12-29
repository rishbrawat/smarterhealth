using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes administrator endpoints for HRMS employee directory management using Dapper.
/// </summary>
[Route("api/hrms")]
[Authorize(Roles = UserRoles.Admin)]
public sealed class HrmsController(IHrmsEmployeeRepository hrms) : ApiControllerBase
{
    private const int MinNameLength = 2;
    private const int MaxNameLength = 150;
    private const int MaxDeptLength = 80;
    private const int MaxRoleLength = 80;
    private const decimal MaxGrossSalary = 10_000_000m;
    private const string DefaultRole = "Staff";

    /// <summary>Returns all active HRMS employees, syncing any unlinked staff user accounts.</summary>
    [HttpGet("employees")]
    public async Task<ActionResult<IReadOnlyList<HrmsEmployeeResponse>>> GetEmployees(CancellationToken ct)
    {
        await hrms.SyncMissingStaffUsersAsync(ct);

        var items = await hrms.GetActiveEmployeesAsync(ct);
        return Ok(items.Select(ToResponse).ToList());
    }

    /// <summary>Adds a new employee record to HRMS.</summary>
    [HttpPost("employees")]
    public async Task<ActionResult<HrmsEmployeeResponse>> CreateEmployee(
        [FromBody] UpsertHrmsEmployeeRequest request,
        CancellationToken ct)
    {
        if (!TryValidateEmployee(request, out var item, out var error))
        {
            return BadRequest(new { error });
        }

        var created = await hrms.CreateEmployeeAsync(
            item!.FullName,
            item.DeptName,
            item.RoleTitle,
            item.ShiftType,
            item.MonthlyGross,
            ct: ct);

        return CreatedAtAction(nameof(GetEmployees), ToResponse(created));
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

        var validItems = new List<HrmsEmployeeWriteItem>(requests.Count);
        var errors = new List<object>();

        for (var i = 0; i < requests.Count; i++)
        {
            var req = requests[i];
            if (TryValidateEmployee(req, out var item, out var error))
            {
                validItems.Add(item!);
            }
            else
            {
                errors.Add(new { row = i, name = req?.Name, error });
            }
        }

        if (errors.Count > 0)
        {
            return BadRequest(new
            {
                error = $"{errors.Count} employee row(s) failed validation.",
                errors
            });
        }

        var created = await hrms.BulkCreateEmployeesAsync(validItems, ct);
        return Ok(created.Select(ToResponse).ToList());
    }

    /// <summary>Updates an existing HRMS employee record.</summary>
    [HttpPut("employees/{employeeId:int}")]
    public async Task<ActionResult<HrmsEmployeeResponse>> UpdateEmployee(
        int employeeId,
        [FromBody] UpsertHrmsEmployeeRequest request,
        CancellationToken ct)
    {
        if (!TryValidateEmployee(request, out var item, out var error))
        {
            return BadRequest(new { error });
        }

        var updated = await hrms.UpdateEmployeeAsync(
            employeeId,
            item!.FullName,
            item.DeptName,
            item.RoleTitle,
            item.ShiftType,
            item.MonthlyGross,
            ct);

        if (updated is null)
        {
            return NotFound(new { error = "Employee not found." });
        }

        return Ok(ToResponse(updated));
    }

    private static bool TryValidateEmployee(
        UpsertHrmsEmployeeRequest? request,
        out HrmsEmployeeWriteItem? item,
        out string? error)
    {
        item = null;
        error = null;

        if (request is null)
        {
            error = "Employee payload is required.";
            return false;
        }

        var name = request.Name?.Trim() ?? string.Empty;
        if (name.Length < MinNameLength || name.Length > MaxNameLength)
        {
            error = $"Name must be between {MinNameLength} and {MaxNameLength} characters.";
            return false;
        }

        var dept = request.Dept?.Trim() ?? string.Empty;
        if (string.IsNullOrEmpty(dept) || dept.Length > MaxDeptLength)
        {
            error = $"Department is required and must not exceed {MaxDeptLength} characters.";
            return false;
        }

        var role = string.IsNullOrWhiteSpace(request.Role) ? DefaultRole : request.Role.Trim();
        if (role.Length > MaxRoleLength)
        {
            error = $"Role must not exceed {MaxRoleLength} characters.";
            return false;
        }

        var rawShift = request.Shift?.Trim() ?? string.Empty;
        string shift;
        if (string.Equals(rawShift, "Day", StringComparison.OrdinalIgnoreCase))
        {
            shift = "Day";
        }
        else if (string.Equals(rawShift, "Night", StringComparison.OrdinalIgnoreCase))
        {
            shift = "Night";
        }
        else
        {
            error = "Shift must be either Day or Night.";
            return false;
        }

        if (request.Gross <= 0m || request.Gross > MaxGrossSalary)
        {
            error = $"Monthly gross salary must be greater than 0 and at most {MaxGrossSalary:N0}.";
            return false;
        }

        item = new HrmsEmployeeWriteItem(name, dept, role, shift, request.Gross);
        return true;
    }

    private static HrmsEmployeeResponse ToResponse(HrmsEmployeeDto e) =>
        new(
            e.EmployeeId,
            e.EmployeeCode,
            e.FullName,
            e.DepartmentName,
            e.RoleTitle,
            e.ShiftType,
            e.MonthlyGross,
            e.UserId);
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

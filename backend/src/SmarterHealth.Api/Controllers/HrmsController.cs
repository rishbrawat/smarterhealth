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
        if (string.IsNullOrWhiteSpace(request.Name) || request.Gross <= 0)
        {
            return BadRequest(new { error = "Name and monthly gross salary above 0 are required." });
        }

        var created = await hrms.CreateEmployeeAsync(
            request.Name,
            request.Dept,
            request.Role,
            request.Shift,
            request.Gross,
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

        var validItems = requests
            .Where(r => !string.IsNullOrWhiteSpace(r.Name) && r.Gross > 0)
            .Select(r => new HrmsEmployeeWriteItem(r.Name, r.Dept, r.Role, r.Shift, r.Gross))
            .ToList();

        if (validItems.Count == 0)
        {
            return BadRequest(new { error = "No valid employee rows (name and gross > 0 required)." });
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
        if (string.IsNullOrWhiteSpace(request.Name) || request.Gross <= 0)
        {
            return BadRequest(new { error = "Name and monthly gross salary above 0 are required." });
        }

        var updated = await hrms.UpdateEmployeeAsync(
            employeeId,
            request.Name,
            request.Dept,
            request.Role,
            request.Shift,
            request.Gross,
            ct);

        if (updated is null)
        {
            return NotFound(new { error = "Employee not found." });
        }

        return Ok(ToResponse(updated));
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

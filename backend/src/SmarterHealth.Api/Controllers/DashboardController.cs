using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Application.Features.Dashboard;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes Front Desk operational statistics and registration throughput endpoints.
/// </summary>
[Route("api/dashboard")]
public sealed class DashboardController(ISender sender) : ApiControllerBase
{
    /// <summary>Retrieves KPI counters, 7-day registration trends, and recent clinical activity.</summary>
    [HttpGet("front-desk")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin}")]
    [ProducesResponseType(typeof(FrontDeskDashboardDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<FrontDeskDashboardDto>> GetFrontDeskDashboard(CancellationToken ct) =>
        Ok(await sender.Send(new GetFrontDeskDashboardQuery(), ct));

    /// <summary>Retrieves KPI counters and the top 6 pending pre-authorizations for the Doctor dashboard.</summary>
    [HttpGet("doctor")]
    [Authorize(Roles = $"{UserRoles.Doctor},{UserRoles.Admin}")]
    [ProducesResponseType(typeof(DoctorDashboardDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<DoctorDashboardDto>> GetDoctorDashboard(CancellationToken ct) =>
        Ok(await sender.Send(new GetDoctorDashboardQuery(), ct));
}

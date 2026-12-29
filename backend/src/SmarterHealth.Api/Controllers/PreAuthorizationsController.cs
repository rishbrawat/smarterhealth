using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Application.Features.PreAuthorizations;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes insurance pre-authorization submission, queue search, and determination update endpoints.
/// </summary>
[Route("api/pre-authorizations")]
public sealed class PreAuthorizationsController(ISender sender) : ApiControllerBase
{
    /// <summary>Searches, filters, sorts, and paginates insurance pre-authorization requests.</summary>
    [HttpGet]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin},{UserRoles.Doctor}")]
    [ProducesResponseType(typeof(PagedResultDto<PreAuthorizationDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResultDto<PreAuthorizationDto>>> GetAll(
        [FromQuery] string? status,
        [FromQuery] Guid? patientId,
        [FromQuery] string? search,
        [FromQuery] string? sortBy = "createdAt",
        [FromQuery] string? sortDir = "desc",
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 25,
        CancellationToken ct = default)
    {
        if (!string.IsNullOrWhiteSpace(status) && !PreAuthStatuses.All.Contains(status))
            return BadRequest("Invalid status filter value.");

        var normalizedSortDir = string.IsNullOrWhiteSpace(sortDir) ? "desc" : sortDir.Trim().ToLowerInvariant();
        if (normalizedSortDir is not ("asc" or "desc"))
            return BadRequest("sortDir must be 'asc' or 'desc'.");

        var safePage = Math.Max(1, pageNumber);
        var safeSize = Math.Clamp(pageSize, 1, 100);

        return Ok(await sender.Send(
            new GetPreAuthorizationsQuery(status, patientId, search, sortBy, normalizedSortDir, safePage, safeSize), ct));
    }

    /// <summary>Retrieves a single pre-authorization request by identifier.</summary>
    [HttpGet("{preAuthId:guid}")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin},{UserRoles.Doctor}")]
    [ProducesResponseType(typeof(PreAuthorizationDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PreAuthorizationDto>> GetById(Guid preAuthId, CancellationToken ct) =>
        ToActionResult(await sender.Send(new GetPreAuthorizationByIdQuery(preAuthId), ct));

    /// <summary>Submits a new insurance pre-authorization request for an active patient.</summary>
    [HttpPost]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin}")]
    [ProducesResponseType(typeof(PreAuthorizationDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PreAuthorizationDto>> Create([FromBody] CreatePreAuthorizationCommand command, CancellationToken ct) =>
        ToActionResult(await sender.Send(command, ct), StatusCodes.Status201Created);

    /// <summary>Updates the payer determination status, authorization code, and reviewer notes on a request.</summary>
    [HttpPatch("{preAuthId:guid}/status")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin},{UserRoles.Doctor}")]
    [ProducesResponseType(typeof(PreAuthorizationDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PreAuthorizationDto>> UpdateStatus(
        Guid preAuthId,
        [FromBody] UpdatePreAuthorizationStatusRequest body,
        CancellationToken ct) =>
        ToActionResult(await sender.Send(new UpdatePreAuthStatusCommand(
            preAuthId,
            body.Status,
            body.PayerAuthorizationCode,
            body.ReviewerNotes), ct));
}

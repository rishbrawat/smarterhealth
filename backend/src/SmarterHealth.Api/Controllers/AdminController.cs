using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Application.Features.Auth;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes administrator-only directory and role-governance endpoints.
/// </summary>
[Route("api/admin")]
[Authorize(Roles = UserRoles.Admin)]
public sealed class AdminController(ISender sender) : ApiControllerBase
{
    /// <summary>Lists all provisioned SmarterHealth user accounts ordered by creation date.</summary>
    [HttpGet("users")]
    [ProducesResponseType(typeof(IReadOnlyList<AuthenticatedUserDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<AuthenticatedUserDto>>> GetUsers(CancellationToken ct) =>
        Ok(await sender.Send(new GetAdminUsersQuery(), ct));
}

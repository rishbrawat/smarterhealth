using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Application.Features.Patients;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes self-service patient portal endpoints scoped strictly to the authenticated patient.
/// </summary>
[Route("api/patient-portal")]
[Authorize(Roles = UserRoles.Patient)]
public sealed class PatientPortalController(ISender sender) : ApiControllerBase
{
    /// <summary>Retrieves the authenticated patient's linked demographic dossier and pre-authorization history.</summary>
    [HttpGet("me")]
    [ProducesResponseType(typeof(PatientPortalProfileDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<PatientPortalProfileDto>> GetMyProfile(CancellationToken ct) =>
        ToActionResult(await sender.Send(new GetPatientPortalProfileQuery(), ct));
}

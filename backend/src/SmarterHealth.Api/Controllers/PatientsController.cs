using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Application.Features.Patients;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes patient registration, AI intake extraction, and demographic record management endpoints.
/// </summary>
[Route("api/patients")]
public sealed class PatientsController(ISender sender) : ApiControllerBase
{
    /// <summary>Searches, filters, sorts, and paginates active patient demographic records.</summary>
    [HttpGet]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin},{UserRoles.Doctor}")]
    [ProducesResponseType(typeof(PagedResultDto<PatientDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PagedResultDto<PatientDto>>> GetAll(
        [FromQuery] string? search,
        [FromQuery] string? gender,
        [FromQuery] string? registrationSource,
        [FromQuery] string? sortBy = "createdAt",
        [FromQuery] string? sortDir = "desc",
        [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 25,
        CancellationToken ct = default)
    {
        if (!string.IsNullOrWhiteSpace(gender) && !PatientGenders.All.Contains(gender))
            return BadRequest("Invalid gender filter value.");

        if (!string.IsNullOrWhiteSpace(registrationSource) &&
            registrationSource is not (RegistrationSources.Manual or RegistrationSources.Ai))
            return BadRequest("Invalid registrationSource filter value. Must be 'Manual' or 'AI'.");

        var normalizedSortDir = string.IsNullOrWhiteSpace(sortDir) ? "desc" : sortDir.Trim().ToLowerInvariant();
        if (normalizedSortDir is not ("asc" or "desc"))
            return BadRequest("sortDir must be 'asc' or 'desc'.");

        var safePage = Math.Max(1, pageNumber);
        var safeSize = Math.Clamp(pageSize, 1, 100);

        return Ok(await sender.Send(
            new GetPatientsQuery(search, gender, registrationSource, sortBy, normalizedSortDir, safePage, safeSize), ct));
    }

    /// <summary>Retrieves an active patient demographic record by identifier.</summary>
    [HttpGet("{patientId:guid}")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin},{UserRoles.Doctor}")]
    [ProducesResponseType(typeof(PatientDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PatientDto>> GetById(Guid patientId, CancellationToken ct) =>
        ToActionResult(await sender.Send(new GetPatientByIdQuery(patientId), ct));

    /// <summary>Registers a new patient manually or from verified AI intake output and assigns a sequential MRN.</summary>
    [HttpPost]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin}")]
    [ProducesResponseType(typeof(PatientDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PatientDto>> Register([FromBody] RegisterPatientCommand command, CancellationToken ct) =>
        ToActionResult(await sender.Send(command, ct), StatusCodes.Status201Created);

    /// <summary>Extracts structured patient demographics from clinical intake notes or an uploaded intake document via Gemini.</summary>
    [HttpPost("ai-extract")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin}")]
    [EnableRateLimiting("ai-extract")]
    [ProducesResponseType(typeof(AiExtractPatientResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<AiExtractPatientResponseDto>> AiExtract([FromBody] ExtractPatientAiCommand command, CancellationToken ct) =>
        ToActionResult(await sender.Send(command, ct));

    /// <summary>Updates demographic, contact, residential, emergency, and insurance fields for an active patient.</summary>
    [HttpPut("{patientId:guid}")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin}")]
    [ProducesResponseType(typeof(PatientDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<PatientDto>> UpdateDemographics(
        Guid patientId,
        [FromBody] UpdatePatientDemographicsRequest body,
        CancellationToken ct) =>
        ToActionResult(await sender.Send(new UpdatePatientDemographicsCommand(
            patientId,
            body.FirstName,
            body.MiddleName,
            body.LastName,
            body.DateOfBirth,
            body.Gender,
            body.MaritalStatus,
            body.PreferredLanguage,
            body.BloodGroup,
            body.Phone,
            body.AlternatePhone,
            body.Email,
            body.AddressLine1,
            body.AddressLine2,
            body.City,
            body.StateProvince,
            body.PostalCode,
            body.Country,
            body.EmergencyContactName,
            body.EmergencyContactPhone,
            body.EmergencyContactRelation,
            body.Allergies,
            body.PrimaryInsuranceProvider,
            body.InsurancePolicyNumber,
            body.InsuranceGroupNumber), ct));

    /// <summary>Archives (soft-deletes) an active patient chart while retaining audit and pre-authorization history.</summary>
    [HttpDelete("{patientId:guid}")]
    [Authorize(Roles = $"{UserRoles.FrontDesk},{UserRoles.Admin}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Deactivate(Guid patientId, CancellationToken ct) =>
        ToActionResult(await sender.Send(new DeactivatePatientCommand(patientId), ct));
}

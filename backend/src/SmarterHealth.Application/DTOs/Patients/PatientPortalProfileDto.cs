namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Self-service profile read model returned to authenticated patients.
/// </summary>
public sealed record PatientPortalProfileDto(
    PatientDto? Patient,
    IReadOnlyList<PreAuthorizationDto> PreAuthorizations
);

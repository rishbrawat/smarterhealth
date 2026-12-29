namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Composite read model for the Doctor dashboard view.
/// </summary>
public sealed record DoctorDashboardDto(
    int TotalPatients,
    int TotalPreAuths,
    int PendingPreAuths,
    int ApprovedPreAuths,
    int DeniedPreAuths,
    IReadOnlyList<PreAuthorizationDto> RecentPendingPreAuthorizations
);

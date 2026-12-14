namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Composite read model for the Front Desk dashboard view.
/// </summary>
public sealed record FrontDeskDashboardDto(
    DashboardSummaryDto Summary,
    IReadOnlyList<DailyTrendPointDto> SevenDayTrend,
    IReadOnlyList<PatientDto> RecentPatients,
    IReadOnlyList<PreAuthorizationDto> RecentPreAuthorizations
);

namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Aggregated KPI counts displayed in the Front Desk operations dashboard.
/// </summary>
public sealed record DashboardSummaryDto(
    int TotalPatients,
    int RegisteredToday,
    int RegisteredThisMonth,
    int AiRegistrations,
    int ManualRegistrations,
    int TotalPreAuthorizations,
    int PendingPreAuthorizations,
    int ApprovedPreAuthorizations,
    int DeniedPreAuthorizations
);

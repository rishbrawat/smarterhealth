using MediatR;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Dashboard;

/// <summary>
/// Query returning KPI counts, 7-day registration trend data, and recent clinical activity for the Front Desk dashboard.
/// </summary>
public sealed record GetFrontDeskDashboardQuery : IRequest<FrontDeskDashboardDto>;

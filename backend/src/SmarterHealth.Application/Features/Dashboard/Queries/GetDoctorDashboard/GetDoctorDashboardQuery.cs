using MediatR;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Dashboard;

/// <summary>
/// Query returning KPI counts and the most recent pending pre-authorizations for the Doctor dashboard.
/// </summary>
public sealed record GetDoctorDashboardQuery : IRequest<DoctorDashboardDto>;

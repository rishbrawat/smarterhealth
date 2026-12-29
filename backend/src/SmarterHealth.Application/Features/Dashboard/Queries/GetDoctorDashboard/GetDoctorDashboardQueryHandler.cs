using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.Dashboard;

/// <summary>
/// Handles <see cref="GetDoctorDashboardQuery"/> using optimized <c>AsNoTracking</c> aggregate queries.
/// </summary>
public sealed class GetDoctorDashboardQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetDoctorDashboardQuery, DoctorDashboardDto>
{
    /// <inheritdoc />
    public async Task<DoctorDashboardDto> Handle(GetDoctorDashboardQuery request, CancellationToken ct)
    {
        var totalPatients = await readDb.Patients.CountAsync(p => p.IsActive, ct);

        var totalPreAuths = await readDb.PreAuthorizations.CountAsync(ct);
        var approvedPreAuths = await readDb.PreAuthorizations.CountAsync(
            pa => pa.Status == PreAuthStatuses.Approved, ct);
        var deniedPreAuths = await readDb.PreAuthorizations.CountAsync(
            pa => pa.Status == PreAuthStatuses.Denied, ct);
        var pendingPreAuths = await readDb.PreAuthorizations.CountAsync(
            pa => pa.Status != PreAuthStatuses.Approved && pa.Status != PreAuthStatuses.Denied, ct);

        var recentPendingPreAuthRows = await readDb.PreAuthorizations
            .Include(pa => pa.Patient)
            .Where(pa => pa.Status != PreAuthStatuses.Approved && pa.Status != PreAuthStatuses.Denied)
            .OrderByDescending(pa => pa.CreatedAt)
            .Take(6)
            .ToListAsync(ct);

        return new DoctorDashboardDto(
            totalPatients,
            totalPreAuths,
            pendingPreAuths,
            approvedPreAuths,
            deniedPreAuths,
            recentPendingPreAuthRows
                .Select(pa => PreAuthorizationDto.FromEntity(
                    pa, pa.Patient.MRN, $"{pa.Patient.FirstName} {pa.Patient.LastName}"))
                .ToList());
    }
}

using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.Dashboard;

/// <summary>
/// Handles <see cref="GetFrontDeskDashboardQuery"/> using optimized <c>AsNoTracking</c> aggregate queries.
/// </summary>
public sealed class GetFrontDeskDashboardQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetFrontDeskDashboardQuery, FrontDeskDashboardDto>
{
    /// <inheritdoc />
    public async Task<FrontDeskDashboardDto> Handle(GetFrontDeskDashboardQuery request, CancellationToken ct)
    {
        var utcNow = DateTime.UtcNow;
        var todayStart = utcNow.Date;
        var monthStart = new DateTime(utcNow.Year, utcNow.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var sevenDayStart = todayStart.AddDays(-6);

        var activePatients = readDb.Patients.Where(p => p.IsActive);

        // Aggregates are computed with direct COUNT queries: grouping by a constant key
        // (GroupBy(_ => 1)) is not translatable to SQL Server by EF Core and failed at runtime.
        var totalPatients = await activePatients.CountAsync(ct);
        var registeredToday = await activePatients.CountAsync(p => p.CreatedAt >= todayStart, ct);
        var registeredThisMonth = await activePatients.CountAsync(p => p.CreatedAt >= monthStart, ct);
        var aiRegistrations = await activePatients.CountAsync(p => p.RegistrationSource == RegistrationSources.Ai, ct);
        var manualRegistrations = await activePatients.CountAsync(p => p.RegistrationSource == RegistrationSources.Manual, ct);

        var totalPreAuthorizations = await readDb.PreAuthorizations.CountAsync(ct);
        var pendingPreAuthorizations = await readDb.PreAuthorizations.CountAsync(pa =>
            pa.Status == PreAuthStatuses.Submitted ||
            pa.Status == PreAuthStatuses.UnderReview ||
            pa.Status == PreAuthStatuses.MoreInfoRequired, ct);
        var approvedPreAuthorizations = await readDb.PreAuthorizations.CountAsync(pa => pa.Status == PreAuthStatuses.Approved, ct);
        var deniedPreAuthorizations = await readDb.PreAuthorizations.CountAsync(pa => pa.Status == PreAuthStatuses.Denied, ct);

        var summary = new DashboardSummaryDto(
            totalPatients,
            registeredToday,
            registeredThisMonth,
            aiRegistrations,
            manualRegistrations,
            totalPreAuthorizations,
            pendingPreAuthorizations,
            approvedPreAuthorizations,
            deniedPreAuthorizations);

        var recentWeekRows = await activePatients
            .Where(p => p.CreatedAt >= sevenDayStart)
            .Select(p => new { Date = p.CreatedAt.Date, p.RegistrationSource })
            .ToListAsync(ct);

        var trend = Enumerable.Range(0, 7)
            .Select(offset =>
            {
                var date = sevenDayStart.AddDays(offset);
                var dayRows = recentWeekRows.Where(r => r.Date == date).ToList();
                return new DailyTrendPointDto(
                    date.ToString("yyyy-MM-dd"),
                    dayRows.Count,
                    dayRows.Count(r => r.RegistrationSource == RegistrationSources.Ai),
                    dayRows.Count(r => r.RegistrationSource == RegistrationSources.Manual));
            })
            .ToList();

        var recentPatientEntities = await activePatients
            .OrderByDescending(p => p.CreatedAt)
            .Take(6)
            .ToListAsync(ct);

        var recentPreAuthRows = await readDb.PreAuthorizations
            .Include(pa => pa.Patient)
            .OrderByDescending(pa => pa.CreatedAt)
            .Take(6)
            .ToListAsync(ct);

        return new FrontDeskDashboardDto(
            summary,
            trend,
            recentPatientEntities.Select(PatientDto.FromEntity).ToList(),
            recentPreAuthRows
                .Select(pa => PreAuthorizationDto.FromEntity(
                    pa, pa.Patient.MRN, $"{pa.Patient.FirstName} {pa.Patient.LastName}"))
                .ToList());
    }
}

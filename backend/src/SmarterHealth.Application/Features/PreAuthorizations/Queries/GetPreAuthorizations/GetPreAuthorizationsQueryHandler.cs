using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Handles <see cref="GetPreAuthorizationsQuery"/> using SQL-level whitelisted sorting, projection, and pagination.
/// </summary>
public sealed class GetPreAuthorizationsQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetPreAuthorizationsQuery, PagedResultDto<PreAuthorizationDto>>
{
    /// <inheritdoc />
    public async Task<PagedResultDto<PreAuthorizationDto>> Handle(GetPreAuthorizationsQuery request, CancellationToken ct)
    {
        var query = readDb.PreAuthorizations.Include(pa => pa.Patient).AsQueryable();

        if (!string.IsNullOrWhiteSpace(request.Status))
        {
            query = query.Where(pa => pa.Status == request.Status);
        }

        if (request.PatientId.HasValue)
        {
            query = query.Where(pa => pa.PatientId == request.PatientId.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            var term = request.Search.Trim();
            query = query.Where(pa =>
                pa.ReferenceNumber.Contains(term) ||
                pa.Patient.MRN.Contains(term) ||
                pa.Patient.FirstName.Contains(term) ||
                pa.Patient.LastName.Contains(term) ||
                pa.InsuranceProvider.Contains(term) ||
                pa.ProcedureCode.Contains(term) ||
                pa.DiagnosisCode.Contains(term));
        }

        var ascending = string.Equals(request.SortDir, "asc", StringComparison.OrdinalIgnoreCase);
        query = (request.SortBy?.Trim().ToLowerInvariant(), ascending) switch
        {
            ("referencenumber", true) => query.OrderBy(pa => pa.ReferenceNumber),
            ("referencenumber", false) => query.OrderByDescending(pa => pa.ReferenceNumber),
            ("requestedservicedate", true) => query.OrderBy(pa => pa.RequestedServiceDate),
            ("requestedservicedate", false) => query.OrderByDescending(pa => pa.RequestedServiceDate),
            ("urgencylevel", true) => query.OrderBy(pa => pa.UrgencyLevel),
            ("urgencylevel", false) => query.OrderByDescending(pa => pa.UrgencyLevel),
            ("status", true) => query.OrderBy(pa => pa.Status),
            ("status", false) => query.OrderByDescending(pa => pa.Status),
            ("createdat", true) => query.OrderBy(pa => pa.CreatedAt),
            _ => query.OrderByDescending(pa => pa.CreatedAt)
        };

        var safePage = Math.Max(1, request.PageNumber);
        var safeSize = Math.Clamp(request.PageSize, 1, 100);
        var totalCount = await query.CountAsync(ct);

        var items = await query
            .Skip((safePage - 1) * safeSize)
            .Take(safeSize)
            .ToListAsync(ct);

        return PagedResultDto<PreAuthorizationDto>.Create(
            items.Select(pa => PreAuthorizationDto.FromEntity(
                pa, pa.Patient.MRN, $"{pa.Patient.FirstName} {pa.Patient.LastName}")).ToList(),
            totalCount,
            safePage,
            safeSize);
    }
}

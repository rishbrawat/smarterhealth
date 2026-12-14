using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="GetPatientsQuery"/> with SQL-level whitelisted sorting and offset pagination.
/// </summary>
public sealed class GetPatientsQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetPatientsQuery, PagedResultDto<PatientDto>>
{
    /// <inheritdoc />
    public async Task<PagedResultDto<PatientDto>> Handle(GetPatientsQuery request, CancellationToken ct)
    {
        var query = readDb.Patients.Where(p => p.IsActive);

        if (!string.IsNullOrWhiteSpace(request.Gender))
        {
            query = query.Where(p => p.Gender == request.Gender);
        }

        if (!string.IsNullOrWhiteSpace(request.RegistrationSource))
        {
            query = query.Where(p => p.RegistrationSource == request.RegistrationSource);
        }

        if (!string.IsNullOrWhiteSpace(request.Search))
        {
            var term = request.Search.Trim();
            query = query.Where(p =>
                p.MRN.Contains(term) ||
                p.FirstName.Contains(term) ||
                p.LastName.Contains(term) ||
                p.Contact.Phone.Contains(term) ||
                (p.Contact.Email != null && p.Contact.Email.Contains(term)) ||
                (p.Insurance.PrimaryProvider != null && p.Insurance.PrimaryProvider.Contains(term)));
        }

        var ascending = string.Equals(request.SortDir, "asc", StringComparison.OrdinalIgnoreCase);
        query = (request.SortBy?.Trim().ToLowerInvariant(), ascending) switch
        {
            ("mrn", true) => query.OrderBy(p => p.MRN),
            ("mrn", false) => query.OrderByDescending(p => p.MRN),
            ("lastname", true) => query.OrderBy(p => p.LastName).ThenBy(p => p.FirstName),
            ("lastname", false) => query.OrderByDescending(p => p.LastName).ThenByDescending(p => p.FirstName),
            ("dateofbirth", true) => query.OrderBy(p => p.DateOfBirth),
            ("dateofbirth", false) => query.OrderByDescending(p => p.DateOfBirth),
            ("createdat", true) => query.OrderBy(p => p.CreatedAt),
            _ => query.OrderByDescending(p => p.CreatedAt)
        };

        var safePage = Math.Max(1, request.PageNumber);
        var safeSize = Math.Clamp(request.PageSize, 1, 100);
        var totalCount = await query.CountAsync(ct);

        var items = await query
            .Skip((safePage - 1) * safeSize)
            .Take(safeSize)
            .ToListAsync(ct);

        return PagedResultDto<PatientDto>.Create(
            items.Select(PatientDto.FromEntity).ToList(),
            totalCount,
            safePage,
            safeSize);
    }
}

using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Handles <see cref="GetPreAuthorizationByIdQuery"/> using <c>AsNoTracking</c> lookup.
/// </summary>
public sealed class GetPreAuthorizationByIdQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetPreAuthorizationByIdQuery, Result<PreAuthorizationDto>>
{
    /// <inheritdoc />
    public async Task<Result<PreAuthorizationDto>> Handle(GetPreAuthorizationByIdQuery request, CancellationToken ct)
    {
        var pa = await readDb.PreAuthorizations
            .Include(x => x.Patient)
            .FirstOrDefaultAsync(x => x.PreAuthId == request.PreAuthId, ct);

        return pa is null
            ? Result<PreAuthorizationDto>.Failure(DomainError.NotFound("PreAuth.NotFound", "Pre-authorization request not found."))
            : Result<PreAuthorizationDto>.Success(PreAuthorizationDto.FromEntity(
                pa, pa.Patient.MRN, $"{pa.Patient.FirstName} {pa.Patient.LastName}"));
    }
}

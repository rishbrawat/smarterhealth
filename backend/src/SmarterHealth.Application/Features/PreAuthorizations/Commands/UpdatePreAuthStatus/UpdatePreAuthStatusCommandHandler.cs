using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Handles <see cref="UpdatePreAuthStatusCommand"/> and persists an audited status update.
/// </summary>
public sealed class UpdatePreAuthStatusCommandHandler(
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser)
    : IRequestHandler<UpdatePreAuthStatusCommand, Result<PreAuthorizationDto>>
{
    /// <inheritdoc />
    public async Task<Result<PreAuthorizationDto>> Handle(UpdatePreAuthStatusCommand request, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Result<PreAuthorizationDto>.Failure(DomainError.Unauthorized("Auth.Required", "Authentication required."));
        }

        var preAuth = await writeDb.PreAuthorizations
            .Include(pa => pa.Patient)
            .FirstOrDefaultAsync(pa => pa.PreAuthId == request.PreAuthId, ct);

        if (preAuth is null)
        {
            return Result<PreAuthorizationDto>.Failure(
                DomainError.NotFound("PreAuth.NotFound", "Pre-authorization request not found."));
        }

        preAuth.UpdateDecision(
            request.Status, request.PayerAuthorizationCode, request.ReviewerNotes, currentUser.UserId.Value);

        await writeDb.SaveChangesAsync(ct);

        return Result<PreAuthorizationDto>.Success(
            PreAuthorizationDto.FromEntity(
                preAuth, preAuth.Patient.MRN, $"{preAuth.Patient.FirstName} {preAuth.Patient.LastName}"));
    }
}

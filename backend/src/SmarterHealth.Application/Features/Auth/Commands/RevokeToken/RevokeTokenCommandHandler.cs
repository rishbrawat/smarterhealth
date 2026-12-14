using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Handles <see cref="RevokeTokenCommand"/> by revoking the matching refresh token and recording a sign-out audit log.
/// </summary>
public sealed class RevokeTokenCommandHandler(
    IApplicationWriteDbContext writeDb,
    IRefreshTokenService refreshTokenService)
    : IRequestHandler<RevokeTokenCommand, Result>
{
    /// <inheritdoc />
    public async Task<Result> Handle(RevokeTokenCommand request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.RefreshToken))
        {
            return Result.Success();
        }

        var tokenHash = refreshTokenService.HashToken(request.RefreshToken);
        var token = await writeDb.RefreshTokens
            .FirstOrDefaultAsync(t => t.TokenHash == tokenHash, ct);

        if (token is null)
        {
            return Result.Success();
        }

        var familyTokens = await writeDb.RefreshTokens
            .Where(t => t.FamilyId == token.FamilyId && t.RevokedAtUtc == null)
            .ToListAsync(ct);

        foreach (var activeToken in familyTokens)
        {
            activeToken.Revoke("User signed out");
        }

        writeDb.AuditLogs.Add(AuditLog.Create(
            token.UserId,
            "AUTH_LOGOUT",
            "RefreshTokens",
            token.FamilyId.ToString(),
            $"Signed out and revoked refresh token family from {request.ClientIp ?? "unknown"}."));

        await writeDb.SaveChangesAsync(ct);
        return Result.Success();
    }
}

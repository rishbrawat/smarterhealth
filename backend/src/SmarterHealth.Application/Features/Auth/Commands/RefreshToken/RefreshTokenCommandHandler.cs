using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Handles <see cref="RefreshTokenCommand"/> with single-use token rotation and automatic family revocation on token reuse.
/// </summary>
public sealed class RefreshTokenCommandHandler(
    IApplicationWriteDbContext writeDb,
    IJwtTokenGenerator jwtTokenGenerator,
    IRefreshTokenService refreshTokenService)
    : IRequestHandler<RefreshTokenCommand, Result<AuthTokenPairResult>>
{
    /// <inheritdoc />
    public async Task<Result<AuthTokenPairResult>> Handle(RefreshTokenCommand request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.RefreshToken))
        {
            return Result<AuthTokenPairResult>.Failure(
                DomainError.Unauthorized("Auth.MissingRefreshToken", "Refresh token is required."));
        }

        var tokenHash = refreshTokenService.HashToken(request.RefreshToken);
        var existingToken = await writeDb.RefreshTokens
            .Include(t => t.User)
            .ThenInclude(u => u.Role)
            .FirstOrDefaultAsync(t => t.TokenHash == tokenHash, ct);

        if (existingToken is null)
        {
            return Result<AuthTokenPairResult>.Failure(
                DomainError.Unauthorized("Auth.InvalidRefreshToken", "Invalid or unrecognized refresh token."));
        }

        if (existingToken.IsRevoked)
        {
            var familyTokens = await writeDb.RefreshTokens
                .Where(t => t.FamilyId == existingToken.FamilyId && t.RevokedAtUtc == null)
                .ToListAsync(ct);

            foreach (var activeToken in familyTokens)
            {
                activeToken.Revoke("Token reuse detected — session family revoked");
            }

            writeDb.AuditLogs.Add(AuditLog.Create(
                existingToken.UserId,
                "AUTH_TOKEN_REUSE_DETECTED",
                "RefreshTokens",
                existingToken.FamilyId.ToString(),
                $"Revoked refresh token reuse detected from {request.ClientIp ?? "unknown"}; revoked entire token family."));

            await writeDb.SaveChangesAsync(ct);

            return Result<AuthTokenPairResult>.Failure(
                DomainError.Unauthorized("Auth.RefreshTokenReused", "Session invalidated due to refresh token reuse. Please sign in again."));
        }

        if (existingToken.IsExpired || !existingToken.User.IsActive)
        {
            existingToken.Revoke(existingToken.IsExpired ? "Expired" : "User inactive");
            await writeDb.SaveChangesAsync(ct);

            return Result<AuthTokenPairResult>.Failure(
                DomainError.Unauthorized("Auth.RefreshTokenExpired", "Session expired. Please sign in again."));
        }

        var (newRawToken, newTokenHash, newExpiresAtUtc) = refreshTokenService.GenerateToken();
        existingToken.Revoke("Rotated", newTokenHash);

        var successor = RefreshToken.Create(
            existingToken.UserId,
            newTokenHash,
            existingToken.FamilyId,
            newExpiresAtUtc,
            request.ClientIp);

        writeDb.RefreshTokens.Add(successor);
        await writeDb.SaveChangesAsync(ct);

        var userDto = new AuthenticatedUserDto(
            existingToken.User.UserId,
            existingToken.User.FullName,
            existingToken.User.Email,
            existingToken.User.Role.RoleName,
            existingToken.User.Department,
            existingToken.User.CreatedAt);

        var (accessToken, accessTokenExpiresAtUtc) = jwtTokenGenerator.GenerateToken(userDto);
        var response = new AuthResponseDto(accessToken, accessTokenExpiresAtUtc, userDto);

        return Result<AuthTokenPairResult>.Success(new AuthTokenPairResult(response, newRawToken, newExpiresAtUtc));
    }
}

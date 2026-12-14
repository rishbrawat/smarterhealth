using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Handles <see cref="LoginUserCommand"/> by verifying BCrypt credentials and issuing a short-lived JWT with a rotating refresh token.
/// </summary>
public sealed class LoginUserCommandHandler(
    IApplicationWriteDbContext writeDb,
    IPasswordHasher passwordHasher,
    IJwtTokenGenerator tokenGenerator,
    IRefreshTokenService refreshTokenService)
    : IRequestHandler<LoginUserCommand, Result<AuthTokenPairResult>>
{
    /// <inheritdoc />
    public async Task<Result<AuthTokenPairResult>> Handle(LoginUserCommand request, CancellationToken ct)
    {
        var normalizedEmail = request.Email.Trim().ToLowerInvariant();
        var user = await writeDb.Users
            .Include(u => u.Role)
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Email == normalizedEmail && u.IsActive, ct);

        if (user is null || !passwordHasher.Verify(request.Password, user.PasswordHash))
        {
            return Result<AuthTokenPairResult>.Failure(
                DomainError.Unauthorized("Auth.InvalidCredentials", "Invalid email or password."));
        }

        var (rawRefreshToken, tokenHash, refreshExpiresAtUtc) = refreshTokenService.GenerateToken();
        var refreshToken = RefreshToken.Create(user.UserId, tokenHash, Guid.NewGuid(), refreshExpiresAtUtc, request.ClientIp);
        writeDb.RefreshTokens.Add(refreshToken);
        await writeDb.SaveChangesAsync(ct);

        var dto = new AuthenticatedUserDto(user.UserId, user.FullName, user.Email, user.Role.RoleName, user.Department, user.CreatedAt);
        var (accessToken, accessExpiresAtUtc) = tokenGenerator.GenerateToken(dto);
        var response = new AuthResponseDto(accessToken, accessExpiresAtUtc, dto);

        return Result<AuthTokenPairResult>.Success(new AuthTokenPairResult(response, rawRefreshToken, refreshExpiresAtUtc));
    }
}

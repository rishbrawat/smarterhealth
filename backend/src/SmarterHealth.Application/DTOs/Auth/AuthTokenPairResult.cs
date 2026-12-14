namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Internal MediatR authentication result pairing the public <see cref="AuthResponseDto"/> with the raw refresh token for HTTP cookie issuance.
/// </summary>
public sealed record AuthTokenPairResult(
    AuthResponseDto Response,
    string RefreshToken,
    DateTime RefreshTokenExpiresAtUtc
);

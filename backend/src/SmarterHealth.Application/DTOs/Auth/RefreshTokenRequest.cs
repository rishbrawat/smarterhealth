namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Optional request body allowing non-browser API clients to supply a refresh token when an HttpOnly cookie is not used.
/// </summary>
public sealed record RefreshTokenRequest(
    string? RefreshToken
);

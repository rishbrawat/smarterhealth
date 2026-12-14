namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Authentication response containing a short-lived signed JWT access token, its UTC expiry, and user profile.
/// </summary>
public sealed record AuthResponseDto(
    string AccessToken,
    DateTime AccessTokenExpiresAtUtc,
    AuthenticatedUserDto User
);

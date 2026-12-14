using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// Issues signed JSON Web Tokens for authenticated SmarterHealth sessions.
/// </summary>
public interface IJwtTokenGenerator
{
    /// <summary>Generates a signed short-lived JWT Bearer token and its UTC expiration timestamp for <paramref name="user"/>.</summary>
    (string AccessToken, DateTime ExpiresAtUtc) GenerateToken(AuthenticatedUserDto user);
}

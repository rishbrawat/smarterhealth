using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions;

namespace SmarterHealth.Infrastructure.Security;

/// <summary>
/// CSPRNG refresh token generator and SHA-256 hasher configured via <c>Jwt:RefreshTokenExpirationDays</c>.
/// </summary>
public sealed class RefreshTokenService(IConfiguration configuration) : IRefreshTokenService
{
    /// <inheritdoc />
    public (string RawToken, string TokenHash, DateTime ExpiresAtUtc) GenerateToken()
    {
        var randomBytes = RandomNumberGenerator.GetBytes(64);
        var rawToken = Convert.ToBase64String(randomBytes)
            .Replace('+', '-')
            .Replace('/', '_')
            .TrimEnd('=');

        var expirationDays = int.TryParse(configuration["Jwt:RefreshTokenExpirationDays"], out var days) && days > 0
            ? days
            : 7;

        return (rawToken, HashToken(rawToken), DateTime.UtcNow.AddDays(expirationDays));
    }

    /// <inheritdoc />
    public string HashToken(string rawToken)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexString(bytes);
    }
}

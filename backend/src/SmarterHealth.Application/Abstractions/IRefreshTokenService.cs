namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// Generates cryptographically random opaque refresh tokens and computes SHA-256 hashes for persistence.
/// </summary>
public interface IRefreshTokenService
{
    /// <summary>Generates a cryptographically random opaque refresh token, its SHA-256 hex digest, and its UTC expiration.</summary>
    (string RawToken, string TokenHash, DateTime ExpiresAtUtc) GenerateToken();

    /// <summary>Computes the uppercase SHA-256 hexadecimal hash of <paramref name="rawToken"/> for database lookup.</summary>
    string HashToken(string rawToken);
}

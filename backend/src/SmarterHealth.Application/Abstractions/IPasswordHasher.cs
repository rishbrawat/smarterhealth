namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// Provides cryptographic password hashing and verification.
/// </summary>
public interface IPasswordHasher
{
    /// <summary>Computes a salted cryptographic hash for the plaintext <paramref name="password"/>.</summary>
    string Hash(string password);

    /// <summary>Verifies a plaintext <paramref name="password"/> against a stored <paramref name="passwordHash"/>.</summary>
    bool Verify(string password, string passwordHash);
}

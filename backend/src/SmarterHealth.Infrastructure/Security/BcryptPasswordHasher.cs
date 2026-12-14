using SmarterHealth.Application.Abstractions;

namespace SmarterHealth.Infrastructure.Security;

/// <summary>
/// BCrypt password hashing implementation using work factor 12.
/// </summary>
public sealed class BcryptPasswordHasher : IPasswordHasher
{
    /// <inheritdoc />
    public string Hash(string password) => BCrypt.Net.BCrypt.HashPassword(password, workFactor: 12);

    /// <inheritdoc />
    public bool Verify(string password, string passwordHash) => BCrypt.Net.BCrypt.Verify(password, passwordHash);
}

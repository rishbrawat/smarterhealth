namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Represents a single-use, SHA-256 hashed refresh token belonging to a rotation family.
/// </summary>
public sealed class RefreshToken
{
    /// <summary>Gets the unique identifier of the refresh token record.</summary>
    public Guid TokenId { get; private set; }

    /// <summary>Gets the identifier of the user owning this refresh token.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Gets the navigation reference to the owning <see cref="Entities.User"/>.</summary>
    public User User { get; private set; } = null!;

    /// <summary>Gets the SHA-256 hex digest of the opaque refresh token.</summary>
    public string TokenHash { get; private set; } = string.Empty;

    /// <summary>Gets the token family identifier shared across rotations from a single login session.</summary>
    public Guid FamilyId { get; private set; }

    /// <summary>Gets the UTC timestamp when this refresh token expires.</summary>
    public DateTime ExpiresAtUtc { get; private set; }

    /// <summary>Gets the UTC timestamp when this refresh token was issued.</summary>
    public DateTime CreatedAtUtc { get; private set; }

    /// <summary>Gets the originating client IP address at issuance time, if available.</summary>
    public string? CreatedByIp { get; private set; }

    /// <summary>Gets the UTC timestamp when this refresh token was revoked or rotated, if applicable.</summary>
    public DateTime? RevokedAtUtc { get; private set; }

    /// <summary>Gets the SHA-256 hash of the successor refresh token when rotated.</summary>
    public string? ReplacedByTokenHash { get; private set; }

    /// <summary>Gets the audit reason explaining why the token was revoked.</summary>
    public string? RevokedReason { get; private set; }

    /// <summary>Gets a value indicating whether the token has passed its expiration timestamp.</summary>
    public bool IsExpired => DateTime.UtcNow >= ExpiresAtUtc;

    /// <summary>Gets a value indicating whether the token has already been revoked or rotated.</summary>
    public bool IsRevoked => RevokedAtUtc.HasValue;

    /// <summary>Gets a value indicating whether the token is currently valid for rotation.</summary>
    public bool IsActive => !IsRevoked && !IsExpired;

    private RefreshToken() { }

    /// <summary>
    /// Creates a new active refresh token record within the specified rotation <paramref name="familyId"/>.
    /// </summary>
    public static RefreshToken Create(
        Guid userId,
        string tokenHash,
        Guid familyId,
        DateTime expiresAtUtc,
        string? createdByIp)
    {
        return new RefreshToken
        {
            TokenId = Guid.NewGuid(),
            UserId = userId,
            TokenHash = tokenHash,
            FamilyId = familyId,
            ExpiresAtUtc = expiresAtUtc,
            CreatedAtUtc = DateTime.UtcNow,
            CreatedByIp = string.IsNullOrWhiteSpace(createdByIp) ? null : createdByIp.Trim()
        };
    }

    /// <summary>
    /// Marks this refresh token as revoked and optionally records the replacement token hash.
    /// </summary>
    public void Revoke(string reason, string? replacedByTokenHash = null)
    {
        if (RevokedAtUtc.HasValue)
        {
            return;
        }

        RevokedAtUtc = DateTime.UtcNow;
        RevokedReason = reason;
        ReplacedByTokenHash = replacedByTokenHash;
    }
}

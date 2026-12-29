using SmarterHealth.Domain.Common;

namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Aggregate root representing an authenticated SmarterHealth user account.
/// </summary>
public sealed class User : AggregateRoot
{
    /// <summary>Gets the unique identifier of the user account.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Gets the user's display full name.</summary>
    public string FullName { get; private set; } = string.Empty;

    /// <summary>Gets the normalized lowercase login email address.</summary>
    public string Email { get; private set; } = string.Empty;

    /// <summary>Gets the salted BCrypt password hash.</summary>
    public string PasswordHash { get; private set; } = string.Empty;

    /// <summary>Gets the foreign key referencing <see cref="Entities.Role"/>.</summary>
    public int RoleId { get; private set; }

    /// <summary>Gets the assigned navigation role.</summary>
    public Role Role { get; private set; } = null!;

    /// <summary>Gets the optional clinical department or clinic wing.</summary>
    public string? Department { get; private set; }

    /// <summary>Gets a value indicating whether the user account is active.</summary>
    public bool IsActive { get; private set; } = true;

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the UTC last-modified timestamp.</summary>
    public DateTime UpdatedAt { get; private set; }

    private User() { }

    /// <summary>
    /// Creates a new active user account with normalized identity values.
    /// </summary>
    public static User Create(string fullName, string email, string passwordHash, int roleId, string? department)
    {
        var now = DateTime.UtcNow;
        return new User
        {
            UserId = Guid.NewGuid(),
            FullName = fullName.Trim(),
            Email = email.Trim().ToLowerInvariant(),
            PasswordHash = passwordHash,
            RoleId = roleId,
            Department = string.IsNullOrWhiteSpace(department) ? null : department.Trim(),
            IsActive = true,
            CreatedAt = now,
            UpdatedAt = now
        };
    }

    /// <summary>Updates the user's assigned role and optionally updates their department.</summary>
    public void ChangeRole(int roleId, string? department = null, bool updateDepartment = false)
    {
        RoleId = roleId;
        if (updateDepartment)
        {
            Department = string.IsNullOrWhiteSpace(department) ? null : department.Trim();
        }
        UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>Activates or deactivates the user account.</summary>
    public void SetActive(bool isActive)
    {
        IsActive = isActive;
        UpdatedAt = DateTime.UtcNow;
    }
}

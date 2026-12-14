namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Represents a system RBAC role lookup record mapped to <c>dbo.Roles</c>.
/// </summary>
public sealed class Role
{
    /// <summary>Gets the integer primary key of the role.</summary>
    public int RoleId { get; private set; }

    /// <summary>Gets the canonical role name.</summary>
    public string RoleName { get; private set; } = string.Empty;

    /// <summary>Gets the human-readable description of permissions granted by this role.</summary>
    public string Description { get; private set; } = string.Empty;

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; } = DateTime.UtcNow;

    private Role() { }

    /// <summary>
    /// Initializes a role lookup record.
    /// </summary>
    public Role(int roleId, string roleName, string description, DateTime? createdAtUtc = null)
    {
        RoleId = roleId;
        RoleName = roleName;
        Description = description;
        CreatedAt = createdAtUtc ?? DateTime.UtcNow;
    }
}

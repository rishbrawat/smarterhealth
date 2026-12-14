namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Immutable HIPAA-aligned audit trail entry persisted alongside domain mutations.
/// </summary>
public sealed class AuditLog
{
    /// <summary>Gets the sequential bigint primary key.</summary>
    public long AuditLogId { get; private set; }

    /// <summary>Gets the acting user identifier.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Gets the navigation reference to the acting user account.</summary>
    public User? User { get; private set; }

    /// <summary>Gets the canonical action type code.</summary>
    public string ActionType { get; private set; } = string.Empty;

    /// <summary>Gets the target entity or table name.</summary>
    public string EntityName { get; private set; } = string.Empty;

    /// <summary>Gets the affected entity identifier.</summary>
    public string EntityId { get; private set; } = string.Empty;

    /// <summary>Gets the concise audit summary text.</summary>
    public string? Summary { get; private set; }

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    private AuditLog() { }

    /// <summary>
    /// Creates a new audit log entry stamped with the current UTC time.
    /// </summary>
    public static AuditLog Create(Guid userId, string actionType, string entityName, string entityId, string summary) =>
        new()
        {
            UserId = userId,
            ActionType = actionType,
            EntityName = entityName,
            EntityId = entityId,
            Summary = summary,
            CreatedAt = DateTime.UtcNow
        };
}

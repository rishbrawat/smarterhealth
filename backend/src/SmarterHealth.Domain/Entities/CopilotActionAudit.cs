namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Audit trail record for Scopilot proposed, executed, cancelled, or failed write actions and exports.
/// </summary>
public sealed class CopilotActionAudit
{
    public const string StatusProposed = "Proposed";
    public const string StatusExecuted = "Executed";
    public const string StatusCancelled = "Cancelled";
    public const string StatusFailed = "Failed";

    private CopilotActionAudit() { }

    /// <summary>Gets the unique audit record identifier.</summary>
    public Guid AuditId { get; private set; }

    /// <summary>Gets the acting user identifier.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Gets the user's authenticated JWT role.</summary>
    public string UserRole { get; private set; } = string.Empty;

    /// <summary>Gets the effective scoped role under which the action was evaluated.</summary>
    public string EffectiveRole { get; private set; } = string.Empty;

    /// <summary>Gets the optional originating Scopilot conversation identifier.</summary>
    public Guid? ConversationId { get; private set; }

    /// <summary>Gets the optional originating Scopilot message identifier.</summary>
    public Guid? MessageId { get; private set; }

    /// <summary>Gets the canonical action type code (e.g., <c>preauth.create</c>).</summary>
    public string ActionType { get; private set; } = string.Empty;

    /// <summary>Gets the optional target entity identifier or reference code.</summary>
    public string? TargetId { get; private set; }

    /// <summary>Gets the concise human-readable action summary.</summary>
    public string Summary { get; private set; } = string.Empty;

    /// <summary>Gets the serialized JSON payload of the proposed action parameters.</summary>
    public string PayloadJson { get; private set; } = "{}";

    /// <summary>Gets the lifecycle status (<c>Proposed</c>, <c>Executed</c>, <c>Cancelled</c>, or <c>Failed</c>).</summary>
    public string Status { get; private set; } = StatusProposed;

    /// <summary>Gets the optional serialized JSON result returned upon execution.</summary>
    public string? ResultJson { get; private set; }

    /// <summary>Gets the optional error description when execution fails.</summary>
    public string? ErrorMessage { get; private set; }

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the optional UTC timestamp when the action reached a terminal state.</summary>
    public DateTime? ResolvedAt { get; private set; }

    /// <summary>Gets the acting user navigation property.</summary>
    public User? User { get; private set; }

    /// <summary>Creates a new Scopilot action audit entry.</summary>
    public static CopilotActionAudit Create(
        Guid userId,
        string userRole,
        string effectiveRole,
        string actionType,
        string summary,
        string payloadJson,
        Guid? conversationId = null,
        Guid? messageId = null,
        string? targetId = null,
        string status = StatusProposed)
    {
        var cleanUserRole = Truncate(string.IsNullOrWhiteSpace(userRole) ? "Patient" : userRole.Trim(), 50);
        var cleanEffectiveRole = Truncate(string.IsNullOrWhiteSpace(effectiveRole) ? cleanUserRole : effectiveRole.Trim(), 50);
        var cleanStatus = NormalizeStatus(status);
        var now = DateTime.UtcNow;

        return new CopilotActionAudit
        {
            AuditId = Guid.NewGuid(),
            UserId = userId,
            UserRole = cleanUserRole,
            EffectiveRole = cleanEffectiveRole,
            ConversationId = conversationId,
            MessageId = messageId,
            ActionType = Truncate((actionType ?? string.Empty).Trim(), 80),
            TargetId = string.IsNullOrWhiteSpace(targetId) ? null : Truncate(targetId.Trim(), 120),
            Summary = Truncate((summary ?? string.Empty).Trim(), 400),
            PayloadJson = string.IsNullOrWhiteSpace(payloadJson) ? "{}" : payloadJson,
            Status = cleanStatus,
            CreatedAt = now,
            ResolvedAt = cleanStatus == StatusProposed ? null : now
        };
    }

    /// <summary>Marks this audit entry as successfully executed.</summary>
    public void MarkExecuted(string? resultJson = null)
    {
        Status = StatusExecuted;
        ResultJson = resultJson;
        ErrorMessage = null;
        ResolvedAt = DateTime.UtcNow;
    }

    /// <summary>Marks this audit entry as cancelled by the user.</summary>
    public void MarkCancelled()
    {
        Status = StatusCancelled;
        ErrorMessage = null;
        ResolvedAt = DateTime.UtcNow;
    }

    /// <summary>Marks this audit entry as failed with an error message.</summary>
    public void MarkFailed(string error)
    {
        Status = StatusFailed;
        ErrorMessage = string.IsNullOrWhiteSpace(error) ? "Action execution failed." : Truncate(error.Trim(), 1000);
        ResolvedAt = DateTime.UtcNow;
    }

    private static string NormalizeStatus(string? status)
    {
        if (string.Equals(status, StatusExecuted, StringComparison.OrdinalIgnoreCase)) return StatusExecuted;
        if (string.Equals(status, StatusCancelled, StringComparison.OrdinalIgnoreCase)) return StatusCancelled;
        if (string.Equals(status, StatusFailed, StringComparison.OrdinalIgnoreCase)) return StatusFailed;
        return StatusProposed;
    }

    private static string Truncate(string value, int maxLength) =>
        value.Length > maxLength ? value[..maxLength] : value;
}

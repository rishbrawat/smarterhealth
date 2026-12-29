namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Persistent cross-chat memory item scoped to a specific user and role in Scopilot.
/// </summary>
public sealed class CopilotMemory
{
    public const string CategoryPreference = "preference";
    public const string CategoryFact = "fact";
    public const string CategoryWorkflow = "workflow";
    public const string CategoryNote = "note";

    private CopilotMemory() { }

    /// <summary>Gets the unique memory identifier.</summary>
    public Guid MemoryId { get; private set; }

    /// <summary>Gets the owning user identifier.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Gets the role scope for this memory item.</summary>
    public string UserRole { get; private set; } = string.Empty;

    /// <summary>Gets the memory category (<c>preference</c>, <c>fact</c>, <c>workflow</c>, or <c>note</c>).</summary>
    public string Category { get; private set; } = CategoryNote;

    /// <summary>Gets the stored memory content text.</summary>
    public string Content { get; private set; } = string.Empty;

    /// <summary>Gets the optional originating Scopilot conversation identifier.</summary>
    public Guid? SourceConversationId { get; private set; }

    /// <summary>Gets whether this memory item is active for prompt injection.</summary>
    public bool IsActive { get; private set; } = true;

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the UTC timestamp of the last update.</summary>
    public DateTime UpdatedAt { get; private set; }

    /// <summary>Gets the owning user navigation property.</summary>
    public User User { get; private set; } = null!;

    /// <summary>Creates a new active Scopilot cross-chat memory item.</summary>
    public static CopilotMemory Create(
        Guid userId,
        string userRole,
        string category,
        string content,
        Guid? sourceConversationId = null)
    {
        var now = DateTime.UtcNow;
        var cleanRole = Truncate(string.IsNullOrWhiteSpace(userRole) ? "Patient" : userRole.Trim(), 50);

        return new CopilotMemory
        {
            MemoryId = Guid.NewGuid(),
            UserId = userId,
            UserRole = cleanRole,
            Category = NormalizeCategory(category),
            Content = Truncate((content ?? string.Empty).Trim(), 1000),
            SourceConversationId = sourceConversationId,
            IsActive = true,
            CreatedAt = now,
            UpdatedAt = now
        };
    }

    /// <summary>Updates the memory content and modification timestamp.</summary>
    public void UpdateContent(string content)
    {
        Content = Truncate((content ?? string.Empty).Trim(), 1000);
        UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>Soft-deletes this memory item so it is excluded from future prompt injections.</summary>
    public void Deactivate()
    {
        IsActive = false;
        UpdatedAt = DateTime.UtcNow;
    }

    private static string NormalizeCategory(string? category)
    {
        if (string.Equals(category, CategoryPreference, StringComparison.OrdinalIgnoreCase)) return CategoryPreference;
        if (string.Equals(category, CategoryFact, StringComparison.OrdinalIgnoreCase)) return CategoryFact;
        if (string.Equals(category, CategoryWorkflow, StringComparison.OrdinalIgnoreCase)) return CategoryWorkflow;
        return CategoryNote;
    }

    private static string Truncate(string value, int maxLength) =>
        value.Length > maxLength ? value[..maxLength] : value;
}

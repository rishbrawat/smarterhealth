namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Persistent chat session owned by a single user and role in Scopilot.
/// </summary>
public sealed class CopilotConversation
{
    private CopilotConversation() { }

    /// <summary>Gets the unique conversation identifier.</summary>
    public Guid ConversationId { get; private set; }

    /// <summary>Gets the owning user identifier.</summary>
    public Guid UserId { get; private set; }

    /// <summary>Gets the role under which this conversation was created.</summary>
    public string UserRole { get; private set; } = string.Empty;

    /// <summary>Gets the display title for the conversation.</summary>
    public string Title { get; private set; } = "New conversation";

    /// <summary>Gets the workspace section that initiated the conversation.</summary>
    public string? ActiveSection { get; private set; }

    /// <summary>Gets whether the conversation is archived.</summary>
    public bool IsArchived { get; private set; }

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the UTC timestamp of the last activity.</summary>
    public DateTime UpdatedAt { get; private set; }

    /// <summary>Gets the owning user navigation property.</summary>
    public User User { get; private set; } = null!;

    /// <summary>Gets the messages belonging to this conversation.</summary>
    public ICollection<CopilotMessage> Messages { get; private set; } = new List<CopilotMessage>();

    /// <summary>Creates a new Scopilot conversation for the specified user and role.</summary>
    public static CopilotConversation Create(Guid userId, string userRole, string? title, string? activeSection)
    {
        var now = DateTime.UtcNow;
        var cleanTitle = string.IsNullOrWhiteSpace(title) ? "New conversation" : title.Trim();
        if (cleanTitle.Length > 120)
        {
            cleanTitle = cleanTitle[..120];
        }

        return new CopilotConversation
        {
            ConversationId = Guid.NewGuid(),
            UserId = userId,
            UserRole = string.IsNullOrWhiteSpace(userRole) ? "Patient" : userRole.Trim(),
            Title = cleanTitle,
            ActiveSection = string.IsNullOrWhiteSpace(activeSection) ? null : activeSection.Trim(),
            IsArchived = false,
            CreatedAt = now,
            UpdatedAt = now
        };
    }

    /// <summary>Updates the conversation title and activity timestamp.</summary>
    public void Rename(string title)
    {
        var clean = string.IsNullOrWhiteSpace(title) ? "New conversation" : title.Trim();
        Title = clean.Length > 120 ? clean[..120] : clean;
        UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>Marks the conversation as recently active.</summary>
    public void Touch() => UpdatedAt = DateTime.UtcNow;

    /// <summary>Archives this conversation.</summary>
    public void Archive()
    {
        IsArchived = true;
        UpdatedAt = DateTime.UtcNow;
    }
}

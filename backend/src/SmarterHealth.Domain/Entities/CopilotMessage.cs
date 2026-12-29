namespace SmarterHealth.Domain.Entities;

/// <summary>
/// A single persisted user or assistant turn within a <see cref="CopilotConversation"/>.
/// </summary>
public sealed class CopilotMessage
{
    private CopilotMessage() { }

    /// <summary>Gets the unique message identifier.</summary>
    public Guid MessageId { get; private set; }

    /// <summary>Gets the parent conversation identifier.</summary>
    public Guid ConversationId { get; private set; }

    /// <summary>Gets the sender role (<c>user</c> or <c>assistant</c>).</summary>
    public string SenderRole { get; private set; } = string.Empty;

    /// <summary>Gets the message text content.</summary>
    public string Content { get; private set; } = string.Empty;

    /// <summary>Gets the optional uploaded attachment filename.</summary>
    public string? AttachmentName { get; private set; }

    /// <summary>Gets the optional serialized JSON payload of structured copilot artifacts.</summary>
    public string? PayloadJson { get; private set; }

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the parent conversation navigation property.</summary>
    public CopilotConversation Conversation { get; private set; } = null!;

    /// <summary>Creates a new persisted Scopilot message.</summary>
    public static CopilotMessage Create(
        Guid conversationId,
        string senderRole,
        string content,
        string? attachmentName = null,
        string? payloadJson = null)
    {
        return new CopilotMessage
        {
            MessageId = Guid.NewGuid(),
            ConversationId = conversationId,
            SenderRole = string.Equals(senderRole, "assistant", StringComparison.OrdinalIgnoreCase) ? "assistant" : "user",
            Content = content,
            AttachmentName = string.IsNullOrWhiteSpace(attachmentName) ? null : attachmentName.Trim(),
            PayloadJson = payloadJson,
            CreatedAt = DateTime.UtcNow
        };
    }
}

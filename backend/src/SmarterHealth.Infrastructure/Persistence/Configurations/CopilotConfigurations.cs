using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

internal sealed class CopilotConversationConfiguration : IEntityTypeConfiguration<CopilotConversation>
{
    public void Configure(EntityTypeBuilder<CopilotConversation> builder)
    {
        builder.ToTable("CopilotConversations", "dbo");
        builder.HasKey(c => c.ConversationId);

        builder.Property(c => c.UserRole).HasMaxLength(50).IsRequired();
        builder.Property(c => c.Title).HasMaxLength(120).IsRequired();
        builder.Property(c => c.ActiveSection).HasMaxLength(64);
        builder.Property(c => c.IsArchived).HasDefaultValue(false);
        builder.Property(c => c.CreatedAt).HasDefaultValueSql("GETUTCDATE()");
        builder.Property(c => c.UpdatedAt).HasDefaultValueSql("GETUTCDATE()");

        builder.HasOne(c => c.User)
            .WithMany()
            .HasForeignKey(c => c.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(c => new { c.UserId, c.UserRole, c.UpdatedAt })
            .HasDatabaseName("IX_CopilotConversations_User_Role_UpdatedAt");
    }
}

internal sealed class CopilotMessageConfiguration : IEntityTypeConfiguration<CopilotMessage>
{
    public void Configure(EntityTypeBuilder<CopilotMessage> builder)
    {
        builder.ToTable("CopilotMessages", "dbo");
        builder.HasKey(m => m.MessageId);

        builder.Property(m => m.SenderRole).HasMaxLength(16).IsRequired();
        builder.Property(m => m.Content).IsRequired();
        builder.Property(m => m.AttachmentName).HasMaxLength(255);
        builder.Property(m => m.PayloadJson);
        builder.Property(m => m.CreatedAt).HasDefaultValueSql("GETUTCDATE()");

        builder.HasOne(m => m.Conversation)
            .WithMany(c => c.Messages)
            .HasForeignKey(m => m.ConversationId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(m => new { m.ConversationId, m.CreatedAt })
            .HasDatabaseName("IX_CopilotMessages_Conversation_CreatedAt");
    }
}

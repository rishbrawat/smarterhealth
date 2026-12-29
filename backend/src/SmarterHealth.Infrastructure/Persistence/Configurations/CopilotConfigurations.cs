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

internal sealed class CopilotActionAuditConfiguration : IEntityTypeConfiguration<CopilotActionAudit>
{
    public void Configure(EntityTypeBuilder<CopilotActionAudit> builder)
    {
        builder.ToTable("CopilotActionAudits", "dbo");
        builder.HasKey(a => a.AuditId);

        builder.Property(a => a.UserRole).HasMaxLength(50).IsRequired();
        builder.Property(a => a.EffectiveRole).HasMaxLength(50).IsRequired();
        builder.Property(a => a.ActionType).HasMaxLength(80).IsRequired();
        builder.Property(a => a.TargetId).HasMaxLength(120);
        builder.Property(a => a.Summary).HasMaxLength(400).IsRequired();
        builder.Property(a => a.PayloadJson).IsRequired();
        builder.Property(a => a.Status).HasMaxLength(24).IsRequired();
        builder.Property(a => a.ResultJson);
        builder.Property(a => a.ErrorMessage).HasMaxLength(1000);
        builder.Property(a => a.CreatedAt).HasDefaultValueSql("GETUTCDATE()");

        builder.HasOne(a => a.User)
            .WithMany()
            .HasForeignKey(a => a.UserId)
            .OnDelete(DeleteBehavior.NoAction);

        builder.HasIndex(a => new { a.UserId, a.CreatedAt })
            .IsDescending(false, true)
            .HasDatabaseName("IX_CopilotActionAudits_User_CreatedAt");
    }
}

internal sealed class CopilotMemoryConfiguration : IEntityTypeConfiguration<CopilotMemory>
{
    public void Configure(EntityTypeBuilder<CopilotMemory> builder)
    {
        builder.ToTable("CopilotMemories", "dbo");
        builder.HasKey(m => m.MemoryId);

        builder.Property(m => m.UserRole).HasMaxLength(50).IsRequired();
        builder.Property(m => m.Category).HasMaxLength(32).IsRequired();
        builder.Property(m => m.Content).HasMaxLength(1000).IsRequired();
        builder.Property(m => m.IsActive).HasDefaultValue(true);
        builder.Property(m => m.CreatedAt).HasDefaultValueSql("GETUTCDATE()");
        builder.Property(m => m.UpdatedAt).HasDefaultValueSql("GETUTCDATE()");

        builder.HasOne(m => m.User)
            .WithMany()
            .HasForeignKey(m => m.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(m => new { m.UserId, m.UserRole, m.IsActive })
            .HasDatabaseName("IX_CopilotMemories_User_Role_IsActive");
    }
}

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

/// <summary>
/// Entity Framework Core configuration for <see cref="AuditLog"/> mapped to <c>dbo.AuditLogs</c>.
/// </summary>
public sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<AuditLog> builder)
    {
        builder.ToTable("AuditLogs", "dbo");
        builder.HasKey(x => x.AuditLogId);
        builder.Property(x => x.ActionType).IsRequired().HasMaxLength(64);
        builder.Property(x => x.EntityName).IsRequired().HasMaxLength(64);
        builder.Property(x => x.EntityId).IsRequired().HasMaxLength(64);
        builder.Property(x => x.Summary).HasMaxLength(500);
        builder.HasIndex(x => x.CreatedAt).IsDescending();

        // The relationship is required so EF Core orders the User insert before the
        // AuditLog insert; without it the audit row was written first and violated the
        // FK_AuditLogs_Users constraint.
        builder.HasOne(x => x.User)
            .WithMany()
            .HasForeignKey(x => x.UserId)
            .OnDelete(DeleteBehavior.NoAction);
    }
}

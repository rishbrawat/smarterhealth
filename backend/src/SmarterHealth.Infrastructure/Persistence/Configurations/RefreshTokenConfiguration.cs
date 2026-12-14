using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

/// <summary>
/// Entity Framework Core configuration mapping <see cref="RefreshToken"/> to <c>dbo.RefreshTokens</c>.
/// </summary>
public sealed class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<RefreshToken> builder)
    {
        builder.ToTable("RefreshTokens", "dbo");
        builder.HasKey(t => t.TokenId);

        builder.Property(t => t.TokenHash).HasMaxLength(128).IsRequired();
        builder.Property(t => t.CreatedByIp).HasMaxLength(64);
        builder.Property(t => t.ReplacedByTokenHash).HasMaxLength(128);
        builder.Property(t => t.RevokedReason).HasMaxLength(200);

        builder.Ignore(t => t.IsExpired);
        builder.Ignore(t => t.IsRevoked);
        builder.Ignore(t => t.IsActive);

        builder.HasIndex(t => t.TokenHash).IsUnique().HasDatabaseName("UQ_RefreshTokens_TokenHash");
        builder.HasIndex(t => new { t.UserId, t.FamilyId, t.RevokedAtUtc })
            .HasDatabaseName("IX_RefreshTokens_UserId_FamilyId_RevokedAtUtc");

        builder.HasOne(t => t.User)
            .WithMany()
            .HasForeignKey(t => t.UserId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

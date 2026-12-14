using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

/// <summary>
/// Entity Framework Core configuration for <see cref="Role"/> mapped to <c>dbo.Roles</c>.
/// </summary>
public sealed class RoleConfiguration : IEntityTypeConfiguration<Role>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Role> builder)
    {
        builder.ToTable("Roles", "dbo");
        builder.HasKey(x => x.RoleId);
        builder.Property(x => x.RoleName).IsRequired().HasMaxLength(50);
        builder.Property(x => x.Description).IsRequired().HasMaxLength(250);
        builder.HasIndex(x => x.RoleName).IsUnique();

        // Seeded values must be deterministic: a clock-derived CreatedAt makes the model
        // non-deterministic and breaks EF Core model validation / migrations.
        var seededAt = new DateTime(2024, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        builder.HasData(
            new Role(1, UserRoles.Admin, "System administrator with full organization and user access", seededAt),
            new Role(2, UserRoles.Doctor, "Licensed physician with clinical patient and care access", seededAt),
            new Role(3, UserRoles.Patient, "Registered patient with self-service profile and authorization view", seededAt),
            new Role(4, UserRoles.FrontDesk, "Front desk staff managing dashboard, patient registration, demographics, and pre-authorization", seededAt)
        );
    }
}

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

/// <summary>
/// Entity Framework Core configuration for <see cref="PreAuthorization"/> mapped to <c>dbo.PreAuthorizations</c>.
/// </summary>
public sealed class PreAuthorizationConfiguration : IEntityTypeConfiguration<PreAuthorization>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<PreAuthorization> builder)
    {
        builder.ToTable("PreAuthorizations", "dbo");
        builder.HasKey(x => x.PreAuthId);
        builder.Property(x => x.ReferenceNumber).IsRequired().HasMaxLength(32);
        builder.HasIndex(x => x.ReferenceNumber).IsUnique();

        builder.Property(x => x.InsuranceProvider).IsRequired().HasMaxLength(150);
        builder.Property(x => x.PolicyNumber).IsRequired().HasMaxLength(100);
        builder.Property(x => x.GroupNumber).HasMaxLength(100);
        builder.Property(x => x.RequestingPhysician).IsRequired().HasMaxLength(150);
        builder.Property(x => x.FacilityName).IsRequired().HasMaxLength(150);
        builder.Property(x => x.DiagnosisCode).IsRequired().HasMaxLength(32);
        builder.Property(x => x.DiagnosisDescription).IsRequired().HasMaxLength(300);
        builder.Property(x => x.ProcedureCode).IsRequired().HasMaxLength(32);
        builder.Property(x => x.ProcedureDescription).IsRequired().HasMaxLength(300);
        builder.Property(x => x.RequestedServiceDate).HasColumnType("date");
        builder.Property(x => x.UrgencyLevel).IsRequired().HasMaxLength(24);
        builder.Property(x => x.EstimatedCost).HasPrecision(12, 2);
        builder.Property(x => x.ClinicalJustification).IsRequired();
        builder.Property(x => x.Status).IsRequired().HasMaxLength(32);
        builder.Property(x => x.PayerAuthorizationCode).HasMaxLength(100);
        builder.Property(x => x.ReviewerNotes).HasMaxLength(1000);

        builder.HasOne(x => x.Patient)
            .WithMany(p => p.PreAuthorizations)
            .HasForeignKey(x => x.PatientId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasIndex(x => new { x.Status, x.CreatedAt });
        builder.HasIndex(x => new { x.Status, x.RequestedServiceDate, x.UrgencyLevel })
            .IsDescending(false, true, false);

        builder.HasOne(x => x.SubmittedBy)
            .WithMany()
            .HasForeignKey(x => x.SubmittedByUserId)
            .OnDelete(DeleteBehavior.NoAction);
        builder.Ignore(x => x.DomainEvents);
    }
}

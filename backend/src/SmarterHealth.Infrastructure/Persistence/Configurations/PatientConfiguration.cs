using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

/// <summary>
/// Entity Framework Core configuration for <see cref="Patient"/>, owned value objects, and covering indexes.
/// </summary>
public sealed class PatientConfiguration : IEntityTypeConfiguration<Patient>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Patient> builder)
    {
        builder.ToTable("Patients", "dbo");
        builder.HasKey(x => x.PatientId);
        builder.Property(x => x.MRN).IsRequired().HasMaxLength(32);
        builder.HasIndex(x => x.MRN).IsUnique();

        builder.Property(x => x.FirstName).IsRequired().HasMaxLength(100);
        builder.Property(x => x.MiddleName).HasMaxLength(100);
        builder.Property(x => x.LastName).IsRequired().HasMaxLength(100);
        builder.Property(x => x.DateOfBirth).HasColumnType("date");
        builder.Property(x => x.Gender).IsRequired().HasMaxLength(32);
        builder.Property(x => x.MaritalStatus).HasMaxLength(32);
        builder.Property(x => x.PreferredLanguage).HasMaxLength(64);
        builder.Property(x => x.BloodGroup).HasMaxLength(10);
        builder.Property(x => x.Allergies).HasMaxLength(500);
        builder.Property(x => x.RegistrationSource).IsRequired().HasMaxLength(24);

        builder.OwnsOne(x => x.Contact, contact =>
        {
            contact.Property(c => c.Phone).HasColumnName("Phone").IsRequired().HasMaxLength(32);
            contact.Property(c => c.AlternatePhone).HasColumnName("AlternatePhone").HasMaxLength(32);
            contact.Property(c => c.Email).HasColumnName("Email").HasMaxLength(256);
        });

        builder.OwnsOne(x => x.ResidentialAddress, addr =>
        {
            addr.Property(a => a.AddressLine1).HasColumnName("AddressLine1").IsRequired().HasMaxLength(200);
            addr.Property(a => a.AddressLine2).HasColumnName("AddressLine2").HasMaxLength(200);
            addr.Property(a => a.City).HasColumnName("City").IsRequired().HasMaxLength(100);
            addr.Property(a => a.StateProvince).HasColumnName("StateProvince").IsRequired().HasMaxLength(100);
            addr.Property(a => a.PostalCode).HasColumnName("PostalCode").IsRequired().HasMaxLength(24);
            addr.Property(a => a.Country).HasColumnName("Country").IsRequired().HasMaxLength(100);
        });

        builder.OwnsOne(x => x.EmergencyContact, ec =>
        {
            ec.Property(e => e.Name).HasColumnName("EmergencyContactName").HasMaxLength(150);
            ec.Property(e => e.Phone).HasColumnName("EmergencyContactPhone").HasMaxLength(32);
            ec.Property(e => e.Relation).HasColumnName("EmergencyContactRelation").HasMaxLength(64);
        });

        builder.OwnsOne(x => x.Insurance, ins =>
        {
            ins.Property(i => i.PrimaryProvider).HasColumnName("PrimaryInsuranceProvider").HasMaxLength(150);
            ins.Property(i => i.PolicyNumber).HasColumnName("InsurancePolicyNumber").HasMaxLength(100);
            ins.Property(i => i.GroupNumber).HasColumnName("InsuranceGroupNumber").HasMaxLength(100);
        });

        builder.HasIndex(x => new { x.LastName, x.FirstName }).HasFilter("[IsActive] = 1");
        builder.HasIndex(x => new { x.IsActive, x.Gender, x.RegistrationSource, x.CreatedAt })
            .IsDescending(false, false, false, true)
            .HasFilter("[IsActive] = 1");
        builder.HasIndex(x => x.CreatedAt).IsDescending();

        builder.HasOne(x => x.RegisteredBy)
            .WithMany()
            .HasForeignKey(x => x.RegisteredByUserId)
            .OnDelete(DeleteBehavior.NoAction);
        builder.Ignore(x => x.DomainEvents);
    }
}

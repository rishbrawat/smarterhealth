using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Infrastructure.Persistence.Configurations;

/// <summary>
/// Entity Framework Core configuration for <see cref="HrmsDepartment"/>.
/// </summary>
public sealed class HrmsDepartmentConfiguration : IEntityTypeConfiguration<HrmsDepartment>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<HrmsDepartment> builder)
    {
        builder.ToTable("HrmsDepartments", "dbo");
        builder.HasKey(x => x.DepartmentId);
        builder.Property(x => x.DepartmentId).ValueGeneratedOnAdd();
        builder.Property(x => x.DepartmentName).IsRequired().HasMaxLength(80);
        builder.HasIndex(x => x.DepartmentName).IsUnique();
    }
}

/// <summary>
/// Entity Framework Core configuration for <see cref="HrmsEmployee"/>.
/// </summary>
public sealed class HrmsEmployeeConfiguration : IEntityTypeConfiguration<HrmsEmployee>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<HrmsEmployee> builder)
    {
        builder.ToTable("HrmsEmployees", "dbo");
        builder.HasKey(x => x.EmployeeId);
        builder.Property(x => x.EmployeeId).ValueGeneratedOnAdd();
        builder.Property(x => x.EmployeeCode).IsRequired().HasMaxLength(16);
        builder.HasIndex(x => x.EmployeeCode).IsUnique();
        builder.Property(x => x.FullName).IsRequired().HasMaxLength(150);
        builder.Property(x => x.RoleTitle).IsRequired().HasMaxLength(100);
        builder.Property(x => x.ShiftType).IsRequired().HasMaxLength(16);
        builder.Property(x => x.MonthlyGross).HasColumnType("decimal(12,2)");

        builder.HasOne(x => x.User)
            .WithMany()
            .HasForeignKey(x => x.UserId)
            .OnDelete(DeleteBehavior.SetNull);

        builder.HasOne(x => x.Department)
            .WithMany()
            .HasForeignKey(x => x.DepartmentId)
            .OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>
/// Entity Framework Core configuration for <see cref="HrmsAttendanceRecord"/>.
/// </summary>
public sealed class HrmsAttendanceRecordConfiguration : IEntityTypeConfiguration<HrmsAttendanceRecord>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<HrmsAttendanceRecord> builder)
    {
        builder.ToTable("HrmsAttendanceRecords", "dbo");
        builder.HasKey(x => x.AttendanceId);
        builder.Property(x => x.AttendanceId).ValueGeneratedOnAdd();
        builder.Property(x => x.AttendanceDate).HasColumnType("date");
        builder.Property(x => x.Status).IsRequired().HasMaxLength(2);
        builder.Property(x => x.HoursWorked).HasColumnType("decimal(4,2)");

        builder.HasIndex(x => new { x.EmployeeId, x.AttendanceDate }).IsUnique();

        builder.HasOne(x => x.Employee)
            .WithMany()
            .HasForeignKey(x => x.EmployeeId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>
/// Entity Framework Core configuration for <see cref="HrmsLeaveRequest"/>.
/// </summary>
public sealed class HrmsLeaveRequestConfiguration : IEntityTypeConfiguration<HrmsLeaveRequest>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<HrmsLeaveRequest> builder)
    {
        builder.ToTable("HrmsLeaveRequests", "dbo");
        builder.HasKey(x => x.LeaveRequestId);
        builder.Property(x => x.LeaveRequestId).ValueGeneratedOnAdd();
        builder.Property(x => x.LeaveType).IsRequired().HasMaxLength(16);
        builder.Property(x => x.FromDate).HasColumnType("date");
        builder.Property(x => x.ToDate).HasColumnType("date");
        builder.Property(x => x.Reason).IsRequired().HasMaxLength(300);
        builder.Property(x => x.Status).IsRequired().HasMaxLength(16);

        builder.HasOne(x => x.Employee)
            .WithMany()
            .HasForeignKey(x => x.EmployeeId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>
/// Entity Framework Core configuration for <see cref="HrmsPayrollRun"/>.
/// </summary>
public sealed class HrmsPayrollRunConfiguration : IEntityTypeConfiguration<HrmsPayrollRun>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<HrmsPayrollRun> builder)
    {
        builder.ToTable("HrmsPayrollRuns", "dbo");
        builder.HasKey(x => x.PayrollRunId);
        builder.Property(x => x.PayrollRunId).ValueGeneratedOnAdd();
        builder.Property(x => x.PayMonth).IsRequired().HasMaxLength(7);
        builder.HasIndex(x => x.PayMonth).IsUnique();
        builder.Property(x => x.Status).IsRequired().HasMaxLength(16);
    }
}

using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Events;

namespace SmarterHealth.Infrastructure.Persistence;

/// <summary>
/// Primary Entity Framework Core 8 SQL Server write-side DbContext implementing <see cref="IApplicationWriteDbContext"/>.
/// Automatically converts aggregate domain events into persistent <see cref="AuditLog"/> entries on commit.
/// </summary>
public sealed class SmarterHealthDbContext(DbContextOptions<SmarterHealthDbContext> options)
    : DbContext(options), IApplicationWriteDbContext
{
    /// <inheritdoc />
    public DbSet<Role> Roles => Set<Role>();

    /// <inheritdoc />
    public DbSet<User> Users => Set<User>();

    /// <inheritdoc />
    public DbSet<Patient> Patients => Set<Patient>();

    /// <inheritdoc />
    public DbSet<PreAuthorization> PreAuthorizations => Set<PreAuthorization>();

    /// <inheritdoc />
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();

    /// <inheritdoc />
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    /// <inheritdoc />
    public DbSet<HrmsDepartment> HrmsDepartments => Set<HrmsDepartment>();

    /// <inheritdoc />
    public DbSet<HrmsEmployee> HrmsEmployees => Set<HrmsEmployee>();

    /// <inheritdoc />
    public DbSet<HrmsAttendanceRecord> HrmsAttendanceRecords => Set<HrmsAttendanceRecord>();

    /// <inheritdoc />
    public DbSet<HrmsLeaveRequest> HrmsLeaveRequests => Set<HrmsLeaveRequest>();

    /// <inheritdoc />
    public DbSet<HrmsPayrollRun> HrmsPayrollRuns => Set<HrmsPayrollRun>();

    /// <inheritdoc />
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasSequence<int>("SEQ_PatientMRN", "dbo")
            .StartsAt(100001)
            .IncrementsBy(1);

        modelBuilder.HasSequence<int>("SEQ_PreAuthRef", "dbo")
            .StartsAt(500001)
            .IncrementsBy(1);

        modelBuilder.ApplyConfigurationsFromAssembly(typeof(SmarterHealthDbContext).Assembly);
        base.OnModelCreating(modelBuilder);
    }

    /// <inheritdoc />
    public async Task<string> GenerateNextMrnAsync(CancellationToken ct = default)
    {
        var next = await GetNextSequenceValueAsync("dbo.SEQ_PatientMRN", ct);
        return $"SH-{next:D6}";
    }

    /// <inheritdoc />
    public async Task<string> GenerateNextPreAuthReferenceAsync(CancellationToken ct = default)
    {
        var next = await GetNextSequenceValueAsync("dbo.SEQ_PreAuthRef", ct);
        return $"PA-{next:D6}";
    }

    /// <inheritdoc />
    public override async Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        ConvertDomainEventsToAuditLogs();
        return await base.SaveChangesAsync(ct);
    }

    private void ConvertDomainEventsToAuditLogs()
    {
        var aggregates = ChangeTracker
            .Entries<AggregateRoot>()
            .Select(e => e.Entity)
            .Where(a => a.DomainEvents.Count > 0)
            .ToList();

        foreach (var aggregate in aggregates)
        {
            foreach (var domainEvent in aggregate.DomainEvents)
            {
                AuditLog? log = domainEvent switch
                {
                    PatientRegisteredDomainEvent e => AuditLog.Create(
                        e.RegisteredByUserId,
                        "PATIENT_REGISTER",
                        "Patients",
                        e.PatientId.ToString(),
                        $"Registered patient {e.Mrn} via {e.RegistrationSource}"),
                    PatientDemographicsUpdatedDomainEvent e => AuditLog.Create(
                        e.UpdatedByUserId,
                        "PATIENT_DEMOGRAPHICS_UPDATE",
                        "Patients",
                        e.PatientId.ToString(),
                        $"Updated demographics for patient {e.Mrn}"),
                    PreAuthorizationSubmittedDomainEvent e => AuditLog.Create(
                        e.SubmittedByUserId,
                        "PREAUTH_SUBMIT",
                        "PreAuthorizations",
                        e.PreAuthId.ToString(),
                        $"Submitted pre-authorization {e.ReferenceNumber} ({e.ProcedureCode})"),
                    PreAuthorizationStatusChangedDomainEvent e => AuditLog.Create(
                        e.UpdatedByUserId,
                        "PREAUTH_STATUS_UPDATE",
                        "PreAuthorizations",
                        e.PreAuthId.ToString(),
                        $"Updated pre-authorization {e.ReferenceNumber} status to {e.NewStatus}"),
                    _ => null
                };

                if (log is not null)
                {
                    AuditLogs.Add(log);
                }
            }

            aggregate.ClearDomainEvents();
        }
    }

    private async Task<int> GetNextSequenceValueAsync(string sequenceName, CancellationToken ct)
    {
        // The sequence value is read back with a scalar SQL query. The previous
        // ExecuteSqlRawAsync + output-parameter approach did not return the generated
        // value, so MRN / reference numbers were not reliably unique.
        var sql = sequenceName == "dbo.SEQ_PatientMRN"
            ? "SELECT NEXT VALUE FOR [dbo].[SEQ_PatientMRN] AS [Value]"
            : "SELECT NEXT VALUE FOR [dbo].[SEQ_PreAuthRef] AS [Value]";

        var values = await Database
            .SqlQueryRaw<int>(sql)
            .ToListAsync(ct);

        return values.Count > 0 ? values[0] : 0;
    }
}

/// <summary>
/// CQRS read-side DbContext adapter enforcing <c>AsNoTracking</c> on every queryable set.
/// </summary>
public sealed class SmarterHealthReadDbContext(SmarterHealthDbContext dbContext)
    : IApplicationReadDbContext
{
    /// <inheritdoc />
    public IQueryable<Role> Roles => dbContext.Roles.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<User> Users => dbContext.Users.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<Patient> Patients => dbContext.Patients.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<PreAuthorization> PreAuthorizations => dbContext.PreAuthorizations.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<AuditLog> AuditLogs => dbContext.AuditLogs.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<RefreshToken> RefreshTokens => dbContext.RefreshTokens.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<HrmsDepartment> HrmsDepartments => dbContext.HrmsDepartments.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<HrmsEmployee> HrmsEmployees => dbContext.HrmsEmployees.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<HrmsAttendanceRecord> HrmsAttendanceRecords => dbContext.HrmsAttendanceRecords.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<HrmsLeaveRequest> HrmsLeaveRequests => dbContext.HrmsLeaveRequests.AsNoTracking();

    /// <inheritdoc />
    public IQueryable<HrmsPayrollRun> HrmsPayrollRuns => dbContext.HrmsPayrollRuns.AsNoTracking();
}

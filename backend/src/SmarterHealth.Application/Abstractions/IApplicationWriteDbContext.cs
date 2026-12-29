using Microsoft.EntityFrameworkCore;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// CQRS write-side persistence abstraction supporting tracked aggregate mutations and transactional commits.
/// </summary>
public interface IApplicationWriteDbContext
{
    /// <summary>Gets the tracked set of system roles.</summary>
    DbSet<Role> Roles { get; }

    /// <summary>Gets the tracked set of user accounts.</summary>
    DbSet<User> Users { get; }

    /// <summary>Gets the tracked set of patient aggregates.</summary>
    DbSet<Patient> Patients { get; }

    /// <summary>Gets the tracked set of insurance pre-authorization aggregates.</summary>
    DbSet<PreAuthorization> PreAuthorizations { get; }

    /// <summary>Gets the tracked set of audit log entries.</summary>
    DbSet<AuditLog> AuditLogs { get; }

    /// <summary>Gets the tracked set of hashed refresh tokens for session rotation.</summary>
    DbSet<RefreshToken> RefreshTokens { get; }

    /// <summary>Gets the tracked set of Scopilot conversations.</summary>
    DbSet<CopilotConversation> CopilotConversations { get; }

    /// <summary>Gets the tracked set of Scopilot messages.</summary>
    DbSet<CopilotMessage> CopilotMessages { get; }

    /// <summary>Gets the tracked set of Scopilot action audit entries.</summary>
    DbSet<CopilotActionAudit> CopilotActionAudits { get; }

    /// <summary>Gets the tracked set of Scopilot cross-chat memory items.</summary>
    DbSet<CopilotMemory> CopilotMemories { get; }

    /// <summary>Generates the next unique Medical Record Number from the SQL Server sequence.</summary>
    Task<string> GenerateNextMrnAsync(CancellationToken ct = default);

    /// <summary>Generates the next unique pre-authorization reference number from the SQL Server sequence.</summary>
    Task<string> GenerateNextPreAuthReferenceAsync(CancellationToken ct = default);

    /// <summary>Persists pending entity changes and dispatches domain-event audit entries atomically.</summary>
    Task<int> SaveChangesAsync(CancellationToken ct = default);
}

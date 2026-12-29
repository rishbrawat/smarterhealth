using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// CQRS read-side persistence abstraction enforcing <c>AsNoTracking</c> for optimized query projections.
/// </summary>
public interface IApplicationReadDbContext
{
    /// <summary>Gets a non-tracking queryable view of system roles.</summary>
    IQueryable<Role> Roles { get; }

    /// <summary>Gets a non-tracking queryable view of user accounts.</summary>
    IQueryable<User> Users { get; }

    /// <summary>Gets a non-tracking queryable view of patients.</summary>
    IQueryable<Patient> Patients { get; }

    /// <summary>Gets a non-tracking queryable view of pre-authorizations.</summary>
    IQueryable<PreAuthorization> PreAuthorizations { get; }

    /// <summary>Gets a non-tracking queryable view of audit log records.</summary>
    IQueryable<AuditLog> AuditLogs { get; }

    /// <summary>Gets a non-tracking queryable view of hashed refresh tokens.</summary>
    IQueryable<RefreshToken> RefreshTokens { get; }

    /// <summary>Gets a non-tracking queryable view of Scopilot conversations.</summary>
    IQueryable<CopilotConversation> CopilotConversations { get; }

    /// <summary>Gets a non-tracking queryable view of Scopilot messages.</summary>
    IQueryable<CopilotMessage> CopilotMessages { get; }

    /// <summary>Gets a non-tracking queryable view of Scopilot action audit entries.</summary>
    IQueryable<CopilotActionAudit> CopilotActionAudits { get; }

    /// <summary>Gets a non-tracking queryable view of Scopilot cross-chat memory items.</summary>
    IQueryable<CopilotMemory> CopilotMemories { get; }
}

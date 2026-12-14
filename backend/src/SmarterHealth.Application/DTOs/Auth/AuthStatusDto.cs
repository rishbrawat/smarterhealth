namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Indicates whether at least one user account has been provisioned in the system.
/// </summary>
public sealed record AuthStatusDto(bool HasRegisteredUsers);

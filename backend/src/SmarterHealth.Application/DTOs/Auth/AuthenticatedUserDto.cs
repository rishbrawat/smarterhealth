namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Public projection of an authenticated SmarterHealth user account.
/// </summary>
public sealed record AuthenticatedUserDto(
    Guid UserId,
    string FullName,
    string Email,
    string Role,
    string? Department,
    DateTime CreatedAt
);

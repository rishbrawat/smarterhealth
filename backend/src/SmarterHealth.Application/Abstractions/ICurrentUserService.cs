namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// Exposes the authenticated caller's identity claims for the current HTTP request scope.
/// </summary>
public interface ICurrentUserService
{
    /// <summary>Gets the authenticated user's unique identifier, if present.</summary>
    Guid? UserId { get; }

    /// <summary>Gets the authenticated user's email address claim, if present.</summary>
    string? Email { get; }

    /// <summary>Gets the authenticated user's assigned role claim, if present.</summary>
    string? Role { get; }
}

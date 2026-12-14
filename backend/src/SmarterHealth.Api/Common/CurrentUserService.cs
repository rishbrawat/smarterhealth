using System.Security.Claims;
using SmarterHealth.Application.Abstractions;

namespace SmarterHealth.Api.Common;

/// <summary>
/// Resolves authenticated user identity claims from <see cref="IHttpContextAccessor"/>.
/// </summary>
public sealed class CurrentUserService(IHttpContextAccessor httpContextAccessor) : ICurrentUserService
{
    private ClaimsPrincipal? Principal => httpContextAccessor.HttpContext?.User;

    /// <inheritdoc />
    public Guid? UserId
    {
        get
        {
            var raw = Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
            return Guid.TryParse(raw, out var id) ? id : null;
        }
    }

    /// <inheritdoc />
    public string? Email => Principal?.FindFirstValue(ClaimTypes.Email);

    /// <inheritdoc />
    public string? Role => Principal?.FindFirstValue(ClaimTypes.Role);
}

using MediatR;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Query returning the full staff and user account directory for system administrators.
/// </summary>
public sealed record GetAdminUsersQuery : IRequest<IReadOnlyList<AuthenticatedUserDto>>;

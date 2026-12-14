using MediatR;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Command to explicitly revoke an active refresh token family on user sign-out.
/// </summary>
public sealed record RevokeTokenCommand(
    string? RefreshToken,
    string? ClientIp
) : IRequest<Result>;

using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Command to rotate an active refresh token into a fresh JWT access token and successor refresh token.
/// </summary>
public sealed record RefreshTokenCommand(
    string RefreshToken,
    string? ClientIp
) : IRequest<Result<AuthTokenPairResult>>;

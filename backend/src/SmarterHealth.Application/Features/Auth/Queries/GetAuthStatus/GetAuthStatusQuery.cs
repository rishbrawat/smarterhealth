using MediatR;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Query that checks whether the system already has at least one registered user account.
/// </summary>
public sealed record GetAuthStatusQuery : IRequest<AuthStatusDto>;

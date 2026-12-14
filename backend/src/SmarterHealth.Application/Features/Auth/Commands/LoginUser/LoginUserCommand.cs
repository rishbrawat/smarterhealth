using System.Text.Json.Serialization;
using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Command to authenticate an existing active user with email and password credentials.
/// </summary>
public sealed record LoginUserCommand(
    string Email,
    string Password,
    [property: JsonIgnore] string? ClientIp = null
) : IRequest<Result<AuthTokenPairResult>>;

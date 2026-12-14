using System.Text.Json.Serialization;
using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Command to provision a new SmarterHealth user account with an assigned clinical or administrative role.
/// </summary>
public sealed record RegisterUserCommand(
    string FullName,
    string Email,
    string Password,
    string Role,
    string? Department,
    [property: JsonIgnore] string? ClientIp = null
) : IRequest<Result<AuthTokenPairResult>>;

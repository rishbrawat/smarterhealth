using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Command to record a payer determination status, authorization code, and reviewer notes on an existing request.
/// </summary>
public sealed record UpdatePreAuthStatusCommand(
    Guid PreAuthId,
    string Status,
    string? PayerAuthorizationCode,
    string? ReviewerNotes
) : IRequest<Result<PreAuthorizationDto>>;

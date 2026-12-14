using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Query to retrieve a single pre-authorization request by identifier.
/// </summary>
public sealed record GetPreAuthorizationByIdQuery(Guid PreAuthId) : IRequest<Result<PreAuthorizationDto>>;

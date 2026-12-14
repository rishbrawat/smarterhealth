using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Handles <see cref="GetAuthStatusQuery"/> using a fast <c>AnyAsync</c> check.
/// </summary>
public sealed class GetAuthStatusQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetAuthStatusQuery, AuthStatusDto>
{
    /// <inheritdoc />
    public async Task<AuthStatusDto> Handle(GetAuthStatusQuery request, CancellationToken ct) =>
        new(await readDb.Users.AnyAsync(ct));
}

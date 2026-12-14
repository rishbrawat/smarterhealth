using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Handles <see cref="GetAdminUsersQuery"/> with a direct SQL DTO projection.
/// </summary>
public sealed class GetAdminUsersQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetAdminUsersQuery, IReadOnlyList<AuthenticatedUserDto>>
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<AuthenticatedUserDto>> Handle(GetAdminUsersQuery request, CancellationToken ct) =>
        await readDb.Users
            .Include(u => u.Role)
            .OrderByDescending(u => u.CreatedAt)
            .Select(u => new AuthenticatedUserDto(
                u.UserId, u.FullName, u.Email, u.Role.RoleName, u.Department, u.CreatedAt))
            .ToListAsync(ct);
}

using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Handles <see cref="RegisterUserCommand"/> by hashing credentials, persisting the user, recording an audit log, and issuing a JWT plus refresh token.
/// </summary>
public sealed class RegisterUserCommandHandler(
    IApplicationWriteDbContext writeDb,
    IPasswordHasher passwordHasher,
    IJwtTokenGenerator tokenGenerator,
    IRefreshTokenService refreshTokenService)
    : IRequestHandler<RegisterUserCommand, Result<AuthTokenPairResult>>
{
    /// <inheritdoc />
    public async Task<Result<AuthTokenPairResult>> Handle(RegisterUserCommand request, CancellationToken ct)
    {
        var normalizedEmail = request.Email.Trim().ToLowerInvariant();
        var exists = await writeDb.Users.AnyAsync(u => u.Email == normalizedEmail, ct);
        if (exists)
        {
            return Result<AuthTokenPairResult>.Failure(
                DomainError.Conflict("Auth.EmailExists", "An account with this email address already exists."));
        }

        var role = await writeDb.Roles.FirstOrDefaultAsync(r => r.RoleName == request.Role, ct);
        if (role is null)
        {
            return Result<AuthTokenPairResult>.Failure(
                DomainError.Validation("Auth.InvalidRole", "Specified role is not configured."));
        }

        var hash = passwordHasher.Hash(request.Password);
        var user = User.Create(request.FullName, normalizedEmail, hash, role.RoleId, request.Department);

        var (rawRefreshToken, tokenHash, refreshExpiresAtUtc) = refreshTokenService.GenerateToken();
        var refreshToken = RefreshToken.Create(user.UserId, tokenHash, Guid.NewGuid(), refreshExpiresAtUtc, request.ClientIp);

        writeDb.Users.Add(user);
        writeDb.RefreshTokens.Add(refreshToken);

        if (!string.Equals(role.RoleName, UserRoles.Patient, StringComparison.OrdinalIgnoreCase))
        {
            var deptName = string.IsNullOrWhiteSpace(request.Department)
                ? (role.RoleName == UserRoles.Doctor ? "Medical" : "Admin")
                : request.Department.Trim();

            var department = await writeDb.HrmsDepartments
                .FirstOrDefaultAsync(d => d.DepartmentName == deptName, ct);

            if (department is null)
            {
                department = HrmsDepartment.Create(deptName);
                writeDb.HrmsDepartments.Add(department);
                await writeDb.SaveChangesAsync(ct);
            }

            var nextCode = $"E{101 + await writeDb.HrmsEmployees.CountAsync(ct)}";
            var staffProfile = HrmsEmployee.Create(
                nextCode,
                user.FullName,
                department.DepartmentId,
                role.RoleName,
                "Day",
                30000m,
                user.UserId);

            writeDb.HrmsEmployees.Add(staffProfile);
        }

        writeDb.AuditLogs.Add(AuditLog.Create(
            user.UserId, "USER_REGISTER", "Users", user.UserId.ToString(), $"Registered {role.RoleName} account"));

        await writeDb.SaveChangesAsync(ct);

        var dto = new AuthenticatedUserDto(user.UserId, user.FullName, user.Email, role.RoleName, user.Department, user.CreatedAt);
        var (accessToken, accessExpiresAtUtc) = tokenGenerator.GenerateToken(dto);
        var response = new AuthResponseDto(accessToken, accessExpiresAtUtc, dto);

        return Result<AuthTokenPairResult>.Success(new AuthTokenPairResult(response, rawRefreshToken, refreshExpiresAtUtc));
    }
}

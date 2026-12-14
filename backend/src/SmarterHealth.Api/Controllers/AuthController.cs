using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Application.Features.Auth;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes authentication, account registration, refresh token rotation, logout revocation, and onboarding status endpoints.
/// </summary>
[Route("api/auth")]
public sealed class AuthController(ISender sender, IHostEnvironment environment) : ApiControllerBase
{
    private const string RefreshTokenCookieName = "smarterhealth_rt";

    /// <summary>Checks whether any user accounts have been registered in the environment.</summary>
    [HttpGet("status")]
    [AllowAnonymous]
    [ProducesResponseType(typeof(AuthStatusDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<AuthStatusDto>> GetStatus(CancellationToken ct) =>
        Ok(await sender.Send(new GetAuthStatusQuery(), ct));

    /// <summary>Registers a new role-assigned account, issues a short-lived JWT Bearer token, and sets an HttpOnly refresh cookie.</summary>
    [HttpPost("register")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AuthResponseDto>> Register([FromBody] RegisterUserCommand command, CancellationToken ct)
    {
        var result = await sender.Send(command with { ClientIp = GetClientIp() }, ct);
        if (result.IsFailure)
        {
            return MapError(result.Error!);
        }

        AppendRefreshCookie(result.Value!.RefreshToken, result.Value.RefreshTokenExpiresAtUtc);
        return StatusCode(StatusCodes.Status201Created, result.Value.Response);
    }

    /// <summary>Authenticates an active user, issues a short-lived JWT Bearer token, and sets an HttpOnly refresh cookie.</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<AuthResponseDto>> Login([FromBody] LoginUserCommand command, CancellationToken ct)
    {
        var result = await sender.Send(command with { ClientIp = GetClientIp() }, ct);
        if (result.IsFailure)
        {
            return MapError(result.Error!);
        }

        AppendRefreshCookie(result.Value!.RefreshToken, result.Value.RefreshTokenExpiresAtUtc);
        return Ok(result.Value.Response);
    }

    /// <summary>Rotates the HttpOnly refresh token (or optional body fallback) into a fresh short-lived JWT and successor refresh cookie.</summary>
    [HttpPost("refresh")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<AuthResponseDto>> Refresh([FromBody] RefreshTokenRequest? body, CancellationToken ct)
    {
        var rawToken = Request.Cookies[RefreshTokenCookieName] ?? body?.RefreshToken ?? string.Empty;
        var result = await sender.Send(new RefreshTokenCommand(rawToken, GetClientIp()), ct);

        if (result.IsFailure)
        {
            ClearRefreshCookie();
            return MapError(result.Error!);
        }

        AppendRefreshCookie(result.Value!.RefreshToken, result.Value.RefreshTokenExpiresAtUtc);
        return Ok(result.Value.Response);
    }

    /// <summary>Revokes the active refresh token family in SQL Server and clears the HttpOnly refresh cookie.</summary>
    [HttpPost("logout")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Logout([FromBody] RefreshTokenRequest? body, CancellationToken ct)
    {
        var rawToken = Request.Cookies[RefreshTokenCookieName] ?? body?.RefreshToken;
        await sender.Send(new RevokeTokenCommand(rawToken, GetClientIp()), ct);
        ClearRefreshCookie();
        return NoContent();
    }

    private string? GetClientIp() => HttpContext.Connection.RemoteIpAddress?.ToString();

    private CookieOptions BuildRefreshCookieOptions(DateTime? expiresAtUtc = null)
    {
        var isDev = environment.IsDevelopment();
        return new CookieOptions
        {
            HttpOnly = true,
            Secure = !isDev || Request.IsHttps,
            SameSite = isDev ? SameSiteMode.Lax : SameSiteMode.Strict,
            Path = "/api/auth",
            Expires = expiresAtUtc.HasValue ? new DateTimeOffset(expiresAtUtc.Value, TimeSpan.Zero) : null
        };
    }

    private void AppendRefreshCookie(string refreshToken, DateTime expiresAtUtc) =>
        Response.Cookies.Append(RefreshTokenCookieName, refreshToken, BuildRefreshCookieOptions(expiresAtUtc));

    private void ClearRefreshCookie() =>
        Response.Cookies.Delete(RefreshTokenCookieName, BuildRefreshCookieOptions());
}

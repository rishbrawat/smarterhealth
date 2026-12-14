using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Api.Common;

/// <summary>
/// Base API controller converting domain <see cref="Result"/> outcomes into typed HTTP action results.
/// </summary>
[ApiController]
public abstract class ApiControllerBase : ControllerBase
{
    /// <summary>Maps a typed <see cref="Result{TValue}"/> to an HTTP response.</summary>
    protected ActionResult<T> ToActionResult<T>(Result<T> result, int successStatusCode = StatusCodes.Status200OK)
    {
        if (result.IsSuccess)
        {
            return StatusCode(successStatusCode, result.Value);
        }

        return MapError(result.Error!);
    }

    /// <summary>Maps a non-generic <see cref="Result"/> to an HTTP response.</summary>
    protected IActionResult ToActionResult(Result result, int successStatusCode = StatusCodes.Status204NoContent)
    {
        if (result.IsSuccess)
        {
            return StatusCode(successStatusCode);
        }

        return MapError(result.Error!);
    }

    /// <summary>Converts a <see cref="DomainError"/> into an HTTP error response.</summary>
    protected ActionResult MapError(DomainError error)
    {
        var status = error.Type switch
        {
            ErrorType.Validation => StatusCodes.Status400BadRequest,
            ErrorType.Unauthorized => StatusCodes.Status401Unauthorized,
            ErrorType.Forbidden => StatusCodes.Status403Forbidden,
            ErrorType.NotFound => StatusCodes.Status404NotFound,
            ErrorType.Conflict => StatusCodes.Status409Conflict,
            _ => StatusCodes.Status500InternalServerError
        };

        return StatusCode(status, new { code = error.Code, error = error.Message });
    }
}

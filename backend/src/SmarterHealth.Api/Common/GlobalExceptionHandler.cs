using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Application.Common.Behaviors;

namespace SmarterHealth.Api.Common;

/// <summary>
/// Global ASP.NET Core exception handler translating validation and unexpected faults into RFC 7807 ProblemDetails responses.
/// </summary>
public sealed class GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger) : IExceptionHandler
{
    /// <inheritdoc />
    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        if (exception is ValidationException validationEx)
        {
            httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            await httpContext.Response.WriteAsJsonAsync(new
            {
                error = validationEx.Errors.Values.SelectMany(v => v).FirstOrDefault() ?? "Validation failed.",
                errors = validationEx.Errors
            }, cancellationToken);
            return true;
        }

        if (exception is ArgumentException argumentException)
        {
            httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            await httpContext.Response.WriteAsJsonAsync(new
            {
                error = argumentException.Message,
                errors = new Dictionary<string, string[]>()
            }, cancellationToken);
            return true;
        }

        logger.LogError(exception, "Unhandled exception while processing {Path}", httpContext.Request.Path);
        httpContext.Response.StatusCode = StatusCodes.Status500InternalServerError;
        await httpContext.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Status = StatusCodes.Status500InternalServerError,
            Title = "An unexpected error occurred.",
            Detail = "Please try again or contact your system administrator."
        }, cancellationToken);
        return true;
    }
}

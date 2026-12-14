using System.Diagnostics;
using MediatR;
using Microsoft.Extensions.Logging;

namespace SmarterHealth.Application.Common.Behaviors;

/// <summary>
/// MediatR pipeline behavior that records structured execution timing telemetry for every CQRS request.
/// </summary>
/// <typeparam name="TRequest">Incoming CQRS command or query type.</typeparam>
/// <typeparam name="TResponse">Expected handler response type.</typeparam>
public sealed class LoggingBehavior<TRequest, TResponse>(
    ILogger<LoggingBehavior<TRequest, TResponse>> logger)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    /// <summary>Logs request start and elapsed execution duration around <paramref name="next"/>.</summary>
    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken)
    {
        var requestName = typeof(TRequest).Name;
        var sw = Stopwatch.StartNew();
        logger.LogInformation("Handling CQRS request {RequestName}", requestName);

        var response = await next();

        sw.Stop();
        logger.LogInformation("Handled CQRS request {RequestName} in {ElapsedMs}ms", requestName, sw.ElapsedMilliseconds);
        return response;
    }
}

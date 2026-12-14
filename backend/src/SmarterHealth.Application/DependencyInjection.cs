using FluentValidation;
using MediatR;
using Microsoft.Extensions.DependencyInjection;
using SmarterHealth.Application.Common.Behaviors;

namespace SmarterHealth.Application;

/// <summary>
/// Registers MediatR CQRS handlers, FluentValidation validators, and cross-cutting pipeline behaviors.
/// </summary>
public static class DependencyInjection
{
    /// <summary>Adds SmarterHealth Application layer services to <paramref name="services"/>.</summary>
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        var assembly = typeof(DependencyInjection).Assembly;

        services.AddMediatR(cfg =>
        {
            cfg.RegisterServicesFromAssembly(assembly);
            cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(LoggingBehavior<,>));
            cfg.AddBehavior(typeof(IPipelineBehavior<,>), typeof(ValidationBehavior<,>));
        });

        services.AddValidatorsFromAssembly(assembly);
        return services;
    }
}

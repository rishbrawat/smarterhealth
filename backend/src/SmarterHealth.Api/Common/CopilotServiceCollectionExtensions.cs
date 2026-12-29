using SmarterHealth.Api.Services;
using SmarterHealth.Api.Services.Copilot;

namespace SmarterHealth.Api.Common;

/// <summary>
/// Dependency injection registration helpers for Scopilot services.
/// </summary>
public static class CopilotServiceCollectionExtensions
{
    /// <summary>
    /// Registers Scopilot retrieval, Gemini client, action execution, bulk export, and proposal state services with scoped lifetime.
    /// </summary>
    public static IServiceCollection AddCopilotServices(this IServiceCollection services)
    {
        services.AddScoped<CopilotRagService>();
        services.AddScoped<CopilotGeminiClient>();
        services.AddScoped<CopilotActionExecutor>();
        services.AddScoped<CopilotBulkExportService>();
        services.AddScoped<CopilotProposalStateService>();
        return services;
    }
}

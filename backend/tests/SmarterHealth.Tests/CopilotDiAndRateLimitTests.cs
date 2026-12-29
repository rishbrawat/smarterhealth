using System.Reflection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SmarterHealth.Api.Common;
using SmarterHealth.Api.Controllers;
using SmarterHealth.Api.Services;
using SmarterHealth.Api.Services.Copilot;
using SmarterHealth.Application;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Infrastructure;
using SmarterHealth.Infrastructure.AI;

namespace SmarterHealth.Tests;

public sealed class CopilotDiAndRateLimitTests
{
    private sealed class FakeCurrentUserService : ICurrentUserService
    {
        public Guid? UserId { get; } = Guid.NewGuid();
        public string? Email { get; } = "admin@smarterhealth.test";
        public string? Role { get; } = "Admin";
    }

    private static ServiceProvider BuildServiceProvider()
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] =
                    "Server=127.0.0.1,1433;Database=SmarterHealthTestDb;User Id=test;Password=not-a-real-password;Encrypt=False;",
                ["Jwt:Issuer"] = "SmarterHealth.Tests",
                ["Jwt:Audience"] = "SmarterHealth.Tests",
                ["Jwt:SigningKey"] = "synthetic-test-signing-key-at-least-32-chars-long"
            })
            .Build();

        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(config);
        services.AddLogging();
        services.AddApplication();
        services.AddInfrastructure(config);
        services.AddCopilotServices();
        services.AddScoped<ICurrentUserService, FakeCurrentUserService>();

        return services.BuildServiceProvider(new ServiceProviderOptions
        {
            ValidateScopes = true
        });
    }

    [Fact]
    public void ServiceCollection_ResolvesAllCopilotServicesAndControllersWithoutMissingRegistrations()
    {
        using var provider = BuildServiceProvider();
        using var scope = provider.CreateScope();
        var sp = scope.ServiceProvider;

        var keyProvider = sp.GetRequiredService<IGeminiKeyProvider>();
        Assert.IsType<GeminiKeyProvider>(keyProvider);
        Assert.Same(keyProvider, provider.GetRequiredService<IGeminiKeyProvider>());

        Assert.NotNull(sp.GetRequiredService<CopilotRagService>());
        Assert.NotNull(sp.GetRequiredService<CopilotGeminiClient>());
        Assert.NotNull(sp.GetRequiredService<CopilotActionExecutor>());
        Assert.NotNull(sp.GetRequiredService<CopilotBulkExportService>());
        Assert.NotNull(sp.GetRequiredService<CopilotProposalStateService>());

        var copilotController = ActivatorUtilities.CreateInstance<CopilotController>(sp);
        var actionsController = ActivatorUtilities.CreateInstance<CopilotActionsController>(sp);
        var hrmsAiController = ActivatorUtilities.CreateInstance<HrmsAiController>(sp);

        Assert.NotNull(copilotController);
        Assert.NotNull(actionsController);
        Assert.NotNull(hrmsAiController);
    }

    [Theory]
    [InlineData("execute", "copilot-actions")]
    [InlineData("execute-batch", "copilot-actions")]
    [InlineData("proposals/cancel", "copilot-actions")]
    [InlineData("proposals/cancel-batch", "copilot-actions")]
    [InlineData("export-report", "copilot-export")]
    [InlineData("export-bulk", "copilot-export")]
    public void CopilotActionsController_AppliesExpectedRateLimitPolicyToEndpoints(
        string routeTemplate,
        string expectedPolicy)
    {
        var method = typeof(CopilotActionsController)
            .GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)
            .SingleOrDefault(m => m.GetCustomAttributes<HttpPostAttribute>()
                .Any(attr => string.Equals(attr.Template, routeTemplate, StringComparison.Ordinal)));

        Assert.NotNull(method);

        var rateLimitAttr = method!.GetCustomAttribute<EnableRateLimitingAttribute>();
        Assert.NotNull(rateLimitAttr);
        Assert.Equal(expectedPolicy, rateLimitAttr!.PolicyName);
    }
}

using Microsoft.Extensions.Configuration;
using SmarterHealth.Infrastructure.AI;

namespace SmarterHealth.Tests;

[CollectionDefinition("GeminiEnvTests", DisableParallelization = true)]
public sealed class GeminiEnvTestsCollection;

[Collection("GeminiEnvTests")]
public sealed class GeminiKeyProviderTests
{
    private static GeminiKeyProvider CreateProvider(Dictionary<string, string?>? values = null)
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(values ?? new Dictionary<string, string?>())
            .Build();
        return new GeminiKeyProvider(config);
    }

    private static void WithEnvVars(
        string? geminiApiKeys,
        string? geminiApiKey,
        Action test)
    {
        var prevKeys = Environment.GetEnvironmentVariable("GEMINI_API_KEYS");
        var prevKey = Environment.GetEnvironmentVariable("GEMINI_API_KEY");
        try
        {
            Environment.SetEnvironmentVariable("GEMINI_API_KEYS", geminiApiKeys);
            Environment.SetEnvironmentVariable("GEMINI_API_KEY", geminiApiKey);
            test();
        }
        finally
        {
            Environment.SetEnvironmentVariable("GEMINI_API_KEYS", prevKeys);
            Environment.SetEnvironmentVariable("GEMINI_API_KEY", prevKey);
        }
    }

    [Fact]
    public void GetApiKeys_RespectsPriorityOrderAndDeduplicatesCaseSensitively()
    {
        WithEnvVars(
            geminiApiKeys: "env-list-1, env-list-2",
            geminiApiKey: "env-single-key",
            test: () =>
            {
                var provider = CreateProvider(new Dictionary<string, string?>
                {
                    ["Gemini:ApiKeys:0"] = "  array-key-1  ",
                    ["Gemini:ApiKeys:1"] = "   ",
                    ["Gemini:ApiKeys:2"] = "array-key-1",
                    ["Gemini:ApiKeys:3"] = "Array-Key-1",
                    ["GEMINI_API_KEYS"] = "cfg-csv-1, array-key-1, , cfg-csv-2 ",
                    ["Gemini:ApiKey"] = "  cfg-single-key  "
                });

                var keys = provider.GetApiKeys();

                Assert.Equal(
                    new[]
                    {
                        "array-key-1",
                        "Array-Key-1",
                        "cfg-csv-1",
                        "cfg-csv-2",
                        "cfg-single-key",
                        "env-single-key"
                    },
                    keys);
            });
    }

    [Fact]
    public void GetApiKeys_FallsBackToEnvironmentCsvWhenConfigCsvIsBlank()
    {
        WithEnvVars(
            geminiApiKeys: " env-a , , env-b , env-a ",
            geminiApiKey: "  env-c  ",
            test: () =>
            {
                var provider = CreateProvider(new Dictionary<string, string?>
                {
                    ["GEMINI_API_KEYS"] = "   "
                });

                Assert.Equal(new[] { "env-a", "env-b", "env-c" }, provider.GetApiKeys());
            });
    }

    [Fact]
    public void GetApiKeys_ReturnsEmptyWhenAllSourcesAreBlankOrMissing()
    {
        WithEnvVars(
            geminiApiKeys: "  ,  , ",
            geminiApiKey: "   ",
            test: () =>
            {
                var provider = CreateProvider(new Dictionary<string, string?>
                {
                    ["Gemini:ApiKeys:0"] = "",
                    ["Gemini:ApiKeys:1"] = "   ",
                    ["Gemini:ApiKey"] = "\t"
                });

                Assert.Empty(provider.GetApiKeys());
            });
    }

    [Fact]
    public void GetModelChain_ReturnsDefaultFallbacksWhenUnconfigured()
    {
        var provider = CreateProvider();

        var chain = provider.GetModelChain();

        Assert.Equal(
            new[]
            {
                "gemini-3.8-flash",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite"
            },
            chain);
    }

    [Fact]
    public void GetModelChain_UsesOverrideFallbacksWhenConfigFallbacksAreMissingOrBlank()
    {
        var provider = CreateProvider(new Dictionary<string, string?>
        {
            ["Gemini:Model"] = "  gemini-custom-pro  ",
            ["Gemini:FallbackModels:0"] = "   "
        });

        var chain = provider.GetModelChain(
            overrideFallbacks: ["GEMINI-CUSTOM-PRO", "gemini-override-1", "  ", "gemini-override-2", "gemini-override-1"]);

        Assert.Equal(
            new[]
            {
                "gemini-custom-pro",
                "gemini-override-1",
                "gemini-override-2"
            },
            chain);
    }

    [Fact]
    public void GetModelChain_ConfigFallbackModelsTakePrecedenceOverOverridesAndDeduplicateCaseInsensitively()
    {
        var provider = CreateProvider(new Dictionary<string, string?>
        {
            ["Gemini:Model"] = "gemini-primary",
            ["Gemini:FallbackModels:0"] = "GEMINI-PRIMARY",
            ["Gemini:FallbackModels:1"] = "  gemini-cfg-fb-1  ",
            ["Gemini:FallbackModels:2"] = "gemini-cfg-fb-1",
            ["Gemini:FallbackModels:3"] = "gemini-cfg-fb-2"
        });

        var chain = provider.GetModelChain(overrideFallbacks: ["gemini-override-ignored"]);

        Assert.Equal(
            new[]
            {
                "gemini-primary",
                "gemini-cfg-fb-1",
                "gemini-cfg-fb-2"
            },
            chain);
    }
}

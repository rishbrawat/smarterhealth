using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions;

namespace SmarterHealth.Infrastructure.AI;

/// <summary>
/// Default <see cref="IGeminiKeyProvider"/> resolving keys and model chains from <see cref="IConfiguration"/> and environment variables.
/// </summary>
public sealed class GeminiKeyProvider(IConfiguration configuration) : IGeminiKeyProvider
{
    private static readonly string[] DefaultFallbackModels =
    [
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite"
    ];

    /// <inheritdoc />
    public IReadOnlyList<string> GetApiKeys()
    {
        var keys = new List<string>();

        var configuredList = configuration.GetSection("Gemini:ApiKeys").Get<string[]>();
        if (configuredList is { Length: > 0 })
        {
            foreach (var key in configuredList)
            {
                AddUnique(keys, key, StringComparer.Ordinal);
            }
        }

        var csvKeys = configuration["GEMINI_API_KEYS"];
        if (string.IsNullOrWhiteSpace(csvKeys))
        {
            csvKeys = Environment.GetEnvironmentVariable("GEMINI_API_KEYS");
        }

        if (!string.IsNullOrWhiteSpace(csvKeys))
        {
            foreach (var key in csvKeys.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                AddUnique(keys, key, StringComparer.Ordinal);
            }
        }

        AddUnique(keys, configuration["Gemini:ApiKey"], StringComparer.Ordinal);
        AddUnique(keys, Environment.GetEnvironmentVariable("GEMINI_API_KEY"), StringComparer.Ordinal);

        return keys;
    }

    /// <inheritdoc />
    public IReadOnlyList<string> GetModelChain(IReadOnlyList<string>? overrideFallbacks = null)
    {
        var chain = new List<string>();
        AddUnique(chain, configuration["Gemini:Model"], StringComparer.OrdinalIgnoreCase);

        var configuredFallbacks = NormalizeNonEmpty(configuration.GetSection("Gemini:FallbackModels").Get<string[]>());
        IEnumerable<string> fallbacks;
        if (configuredFallbacks.Count > 0)
        {
            fallbacks = configuredFallbacks;
        }
        else
        {
            var normalizedOverrides = NormalizeNonEmpty(overrideFallbacks);
            fallbacks = normalizedOverrides.Count > 0 ? normalizedOverrides : DefaultFallbackModels;
        }

        foreach (var model in fallbacks)
        {
            AddUnique(chain, model, StringComparer.OrdinalIgnoreCase);
        }

        return chain;
    }

    private static List<string> NormalizeNonEmpty(IEnumerable<string>? values)
    {
        var result = new List<string>();
        if (values is null)
        {
            return result;
        }

        foreach (var value in values)
        {
            if (!string.IsNullOrWhiteSpace(value))
            {
                result.Add(value.Trim());
            }
        }

        return result;
    }

    private static void AddUnique(List<string> target, string? value, StringComparer comparer)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return;
        }

        var trimmed = value.Trim();
        if (trimmed.Length > 0 && !target.Contains(trimmed, comparer))
        {
            target.Add(trimmed);
        }
    }
}

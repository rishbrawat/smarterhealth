namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// Resolves deduplicated Gemini API keys and model fallback chains from configuration and environment variables.
/// </summary>
public interface IGeminiKeyProvider
{
    /// <summary>Returns deduplicated, trimmed, non-empty Gemini API keys in priority order.</summary>
    IReadOnlyList<string> GetApiKeys();

    /// <summary>Returns deduplicated Gemini model names starting with the configured primary model followed by fallback models.</summary>
    /// <param name="overrideFallbacks">Optional fallback models used when <c>Gemini:FallbackModels</c> is not configured.</param>
    IReadOnlyList<string> GetModelChain(IReadOnlyList<string>? overrideFallbacks = null);
}

using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Infrastructure.AI;

/// <summary>
/// Server-side Gemini intake extraction adapter implementing <see cref="IAiPatientIntakeService"/>.
/// </summary>
public sealed class GeminiPatientIntakeService(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration) : IAiPatientIntakeService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly string[] DefaultFallbackModels =
    [
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite"
    ];

    private static readonly HashSet<string> AllowedMimes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/png", "image/webp", "application/pdf"
    };

    /// <inheritdoc />
    public async Task<AiExtractPatientResponseDto> ExtractAsync(
        string? intakeNotes,
        string? documentBase64,
        string? documentMimeType,
        CancellationToken ct = default)
    {
        var apiKey = configuration["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            throw new InvalidOperationException("Gemini:ApiKey is not configured on the server.");
        }

        var parts = new List<object>();

        if (!string.IsNullOrWhiteSpace(documentBase64) && !string.IsNullOrWhiteSpace(documentMimeType))
        {
            if (!AllowedMimes.Contains(documentMimeType))
            {
                throw new ArgumentException("Unsupported document MIME type. Allowed: JPEG, PNG, WEBP, PDF.");
            }

            parts.Add(new
            {
                inline_data = new
                {
                    mime_type = documentMimeType,
                    data = documentBase64
                }
            });
        }

        var prompt =
            "Extract patient demographic, contact, residential address, emergency contact, allergy, and primary insurance fields " +
            "from the provided intake notes or document. Never fabricate missing values (use null). " +
            "Format dateOfBirth as YYYY-MM-DD. Map gender to Female, Male, Non-Binary, Other, or Prefer Not to Say. " +
            "Populate missingFields with any required fields not found (First Name, Last Name, Date of Birth, Gender, Phone, Address Line 1, City, State/Province, Postal Code) " +
            "and write a concise 1-2 sentence extractionNotes summary. " +
            "Respond with a single raw JSON object only, with no markdown fences and no commentary.\n\n" +
            $"Intake Notes:\n{intakeNotes ?? "(Inspect attached document)"}";

        parts.Add(new { text = prompt });

        var payloadJson = JsonSerializer.Serialize(new
        {
            contents = new[] { new { parts } },
            generationConfig = new { responseMimeType = "application/json" }
        });

        var client = httpClientFactory.CreateClient("GeminiClient");
        var models = GetModelChain();
        string? lastError = null;

        foreach (var candidateModel in models)
        {
            var endpoint = $"https://generativelanguage.googleapis.com/v1beta/models/{candidateModel}:generateContent";
            using var requestMessage = new HttpRequestMessage(HttpMethod.Post, endpoint);
            requestMessage.Headers.Add("x-goog-api-key", apiKey);
            requestMessage.Content = new StringContent(payloadJson, Encoding.UTF8, "application/json");

            try
            {
                using var response = await client.SendAsync(requestMessage, ct);
                var body = await response.Content.ReadAsStringAsync(ct);

                if (!response.IsSuccessStatusCode)
                {
                    var statusCode = (int)response.StatusCode;
                    var detail = ExtractApiError(body);
                    lastError = $"Model '{candidateModel}' failed with HTTP {statusCode}{(string.IsNullOrWhiteSpace(detail) ? "." : $": {detail}")}";

                    if (IsFallbackStatus(statusCode))
                    {
                        continue;
                    }

                    throw new InvalidOperationException(lastError);
                }

                var text = ExtractCandidateText(body);
                if (string.IsNullOrWhiteSpace(text))
                {
                    lastError = $"Model '{candidateModel}' returned an empty extraction payload.";
                    continue;
                }

                return DeserializeExtraction(text);
            }
            catch (HttpRequestException ex)
            {
                lastError = $"Model '{candidateModel}' network error: {ex.Message}";
            }
            catch (TaskCanceledException) when (!ct.IsCancellationRequested)
            {
                lastError = $"Model '{candidateModel}' timed out.";
            }
        }

        throw new InvalidOperationException(lastError ?? "All Gemini fallback models failed.");
    }

    private IReadOnlyList<string> GetModelChain()
    {
        var chain = new List<string>();
        var primary = configuration["Gemini:Model"];
        if (!string.IsNullOrWhiteSpace(primary))
        {
            chain.Add(primary.Trim());
        }

        var configuredFallbacks = configuration.GetSection("Gemini:FallbackModels").Get<string[]>();
        var fallbacks = configuredFallbacks is { Length: > 0 } ? configuredFallbacks : DefaultFallbackModels;
        foreach (var model in fallbacks)
        {
            if (!string.IsNullOrWhiteSpace(model) && !chain.Contains(model.Trim(), StringComparer.OrdinalIgnoreCase))
            {
                chain.Add(model.Trim());
            }
        }

        return chain;
    }

    private static bool IsFallbackStatus(int statusCode) =>
        statusCode is 404 or 408 or 429 or 500 or 502 or 503 or 504;

    private static string ExtractApiError(string body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("error", out var error))
            {
                return error.TryGetProperty("message", out var message)
                    ? message.GetString() ?? string.Empty
                    : error.ToString();
            }
        }
        catch (JsonException)
        {
            // Fall through to the raw body.
        }

        return body.Length > 500 ? body[..500] : body;
    }

    private static string ExtractCandidateText(string body)
    {
        using var doc = JsonDocument.Parse(body);
        var root = doc.RootElement;

        if (!root.TryGetProperty("candidates", out var candidates) || candidates.GetArrayLength() == 0)
        {
            if (root.TryGetProperty("promptFeedback", out var feedback) &&
                feedback.TryGetProperty("blockReason", out var blockReason))
            {
                throw new InvalidOperationException($"AI extraction was blocked by the provider: {blockReason.GetString()}.");
            }

            throw new InvalidOperationException("AI service returned no candidates.");
        }

        var candidate = candidates[0];
        if (!candidate.TryGetProperty("content", out var content) ||
            !content.TryGetProperty("parts", out var parts) ||
            parts.GetArrayLength() == 0)
        {
            var reason = candidate.TryGetProperty("finishReason", out var finishReason)
                ? finishReason.GetString()
                : null;

            throw new InvalidOperationException(
                $"AI service returned an incomplete candidate{(string.IsNullOrWhiteSpace(reason) ? "." : $" ({reason}).")}");
        }

        var builder = new StringBuilder();
        foreach (var part in parts.EnumerateArray())
        {
            if (part.TryGetProperty("text", out var text))
            {
                builder.Append(text.GetString());
            }
        }

        return builder.ToString();
    }

    private static AiExtractPatientResponseDto DeserializeExtraction(string text)
    {
        var json = StripCodeFence(text);

        try
        {
            return JsonSerializer.Deserialize<AiExtractPatientResponseDto>(json, JsonOptions)
                ?? throw new InvalidOperationException("Unable to deserialize AI patient extraction output.");
        }
        catch (JsonException ex)
        {
            throw new InvalidOperationException("AI service returned malformed extraction JSON.", ex);
        }
    }

    private static string StripCodeFence(string text)
    {
        const char fence = (char)96;

        var trimmed = text.Trim();
        if (trimmed.Length == 0 || trimmed[0] != fence)
        {
            return trimmed;
        }

        var firstNewLine = trimmed.IndexOf('\n');
        if (firstNewLine == -1)
        {
            return trimmed;
        }

        var withoutOpening = trimmed[(firstNewLine + 1)..];
        var closing = withoutOpening.LastIndexOf(fence);
        return (closing >= 0 ? withoutOpening[..closing] : withoutOpening).Trim();
    }
}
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

    private static int _keyCursor;

    private static readonly string[] DefaultFallbackModels =
    [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-3.8-flash"
    ];

    private static readonly TimeSpan PerAttemptTimeout = TimeSpan.FromSeconds(12);

    private static readonly object ExtractionResponseSchema = BuildResponseSchema();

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
        var apiKeys = GetApiKeys();
        if (apiKeys.Count == 0)
        {
            throw new InvalidOperationException("Gemini:ApiKey / Gemini:ApiKeys is not configured on the server.");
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
            generationConfig = new
            {
                responseMimeType = "application/json",
                responseSchema = ExtractionResponseSchema
            }
        });

        var client = httpClientFactory.CreateClient("GeminiClient");
        var models = GetModelChain();
        var startIndex = Math.Abs(Interlocked.Increment(ref _keyCursor));
        string? lastError = null;

        foreach (var candidateModel in models)
        {
            var endpoint = $"https://generativelanguage.googleapis.com/v1beta/models/{candidateModel}:generateContent";
            for (var k = 0; k < apiKeys.Count; k++)
            {
                var apiKey = apiKeys[(startIndex + k) % apiKeys.Count];
                using var requestMessage = new HttpRequestMessage(HttpMethod.Post, endpoint);
                requestMessage.Headers.Add("x-goog-api-key", apiKey);
                requestMessage.Content = new StringContent(payloadJson, Encoding.UTF8, "application/json");
                using var attemptCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                attemptCts.CancelAfter(PerAttemptTimeout);

                try
                {
                    using var response = await client.SendAsync(requestMessage, attemptCts.Token);
                    var body = await response.Content.ReadAsStringAsync(attemptCts.Token);

                    if (!response.IsSuccessStatusCode)
                    {
                        var statusCode = (int)response.StatusCode;
                        var detail = ExtractApiError(body);
                        lastError = $"Model '{candidateModel}' failed with HTTP {statusCode}{(string.IsNullOrWhiteSpace(detail) ? "." : $": {detail}")}";

                        if (statusCode is 401 or 403 or 408 or 429 or 500 or 502 or 503 or 504)
                        {
                            continue;
                        }

                        if (statusCode == 404)
                        {
                            break;
                        }

                        throw new InvalidOperationException(lastError);
                    }

                    var text = ExtractCandidateText(body);
                    if (string.IsNullOrWhiteSpace(text))
                    {
                        lastError = $"Model '{candidateModel}' returned an empty extraction payload.";
                        break;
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
        }

        throw new InvalidOperationException(lastError ?? "All Gemini fallback models failed.");
    }

    private IReadOnlyList<string> GetApiKeys()
    {
        var keys = new List<string>();
        var configuredList = configuration.GetSection("Gemini:ApiKeys").Get<string[]>();
        if (configuredList is { Length: > 0 })
        {
            foreach (var key in configuredList)
            {
                if (!string.IsNullOrWhiteSpace(key) && !keys.Contains(key.Trim(), StringComparer.Ordinal))
                {
                    keys.Add(key.Trim());
                }
            }
        }

        var single = configuration["Gemini:ApiKey"] ?? Environment.GetEnvironmentVariable("GEMINI_API_KEY");
        if (!string.IsNullOrWhiteSpace(single) && !keys.Contains(single.Trim(), StringComparer.Ordinal))
        {
            keys.Add(single.Trim());
        }

        return keys;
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

    private static object BuildResponseSchema()
    {
        string[] nullableStrings =
        [
            "firstName", "middleName", "lastName", "dateOfBirth", "gender", "maritalStatus",
            "preferredLanguage", "bloodGroup", "phone", "alternatePhone", "email",
            "addressLine1", "addressLine2", "city", "stateProvince", "postalCode", "country",
            "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation",
            "allergies", "primaryInsuranceProvider", "insurancePolicyNumber", "insuranceGroupNumber",
            "extractionNotes"
        ];

        var properties = new Dictionary<string, object>();
        foreach (var field in nullableStrings)
        {
            properties[field] = new { type = "STRING", nullable = true };
        }

        properties["missingFields"] = new
        {
            type = "ARRAY",
            items = new { type = "STRING" }
        };

        return new
        {
            type = "OBJECT",
            properties,
            required = new[] { "missingFields", "extractionNotes" }
        };
    }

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
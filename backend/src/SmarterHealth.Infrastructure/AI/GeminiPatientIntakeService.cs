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

        var model = configuration["Gemini:Model"];
        if (string.IsNullOrWhiteSpace(model))
        {
            model = "gemini-2.5-flash";
        }

        var endpoint = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";

        var payload = new
        {
            contents = new[] { new { parts } },
            generationConfig = new { responseMimeType = "application/json" }
        };

        var client = httpClientFactory.CreateClient("GeminiClient");
        using var requestMessage = new HttpRequestMessage(HttpMethod.Post, endpoint);
        requestMessage.Headers.Add("x-goog-api-key", apiKey);
        requestMessage.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        using var response = await client.SendAsync(requestMessage, ct);
        var body = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            var detail = ExtractApiError(body);
            throw new InvalidOperationException(
                $"AI extraction failed with HTTP {(int)response.StatusCode}{(string.IsNullOrWhiteSpace(detail) ? "." : $": {detail}")}");
        }

        var text = ExtractCandidateText(body);

        if (string.IsNullOrWhiteSpace(text))
        {
            throw new InvalidOperationException("AI service returned an empty extraction payload.");
        }

        return DeserializeExtraction(text);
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
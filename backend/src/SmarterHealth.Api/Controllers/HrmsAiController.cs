using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes AI assistant endpoints for HRMS analytics, payroll reasoning, and HR memo drafting.
/// </summary>
[Route("api/hrms/ai")]
[Authorize(Roles = UserRoles.Admin)]
public sealed partial class HrmsAiController(
    IHttpClientFactory httpClientFactory,
    IGeminiKeyProvider keyProvider,
    ILogger<HrmsAiController> logger) : ApiControllerBase
{
    private const int MaxPromptLength = 4000;
    private const int MaxContextSummaryLength = 20000;
    private const int MaxRawTextLength = 20000;
    private const int MaxNameLength = 150;
    private const int MaxDeptLength = 80;
    private const int MaxRoleLength = 80;
    private const decimal MaxGrossSalary = 10_000_000m;
    private static readonly TimeSpan PerAttemptTimeout = TimeSpan.FromSeconds(12);
    private static int _keyCursor;

    /// <summary>Request payload for HRMS AI Q&amp;A.</summary>
    public sealed record HrmsAiRequest(string Prompt, string Month, string? ContextSummary);
    /// <summary>Response payload from HRMS AI Q&amp;A.</summary>
    public sealed record HrmsAiResponse(string Reply, bool UsedGemini);
    /// <summary>Request payload for parsing unstructured text into employee records.</summary>
    public sealed record ParseStaffTextRequest(string RawText);
    /// <summary>Structured employee draft extracted by AI.</summary>
    public sealed record ParsedStaffDraft(string Name, string Dept, string Role, string Shift, decimal Gross);
    /// <summary>Response payload containing extracted employee drafts.</summary>
    public sealed record ParseStaffTextResponse(IReadOnlyList<ParsedStaffDraft> Employees, bool UsedGemini);

    private async Task<(string? Text, int? LastStatusCode, bool HadException)> PostGenerateContentAsync(
        IReadOnlyList<string> apiKeys,
        object payload,
        CancellationToken ct)
    {
        var client = httpClientFactory.CreateClient("GeminiClient");
        var payloadJson = JsonSerializer.Serialize(payload);
        var startIndex = Interlocked.Increment(ref _keyCursor) & int.MaxValue;
        int? lastStatusCode = null;
        var hadException = false;

        foreach (var model in keyProvider.GetModelChain())
        {
            var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";
            for (var k = 0; k < apiKeys.Count; k++)
            {
                var apiKey = apiKeys[(startIndex + k) % apiKeys.Count];
                using var requestMessage = new HttpRequestMessage(HttpMethod.Post, url);
                requestMessage.Headers.Add("x-goog-api-key", apiKey);
                requestMessage.Content = new StringContent(payloadJson, Encoding.UTF8, "application/json");
                using var attemptCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                attemptCts.CancelAfter(PerAttemptTimeout);

                try
                {
                    using var response = await client.SendAsync(requestMessage, attemptCts.Token);
                    if (!response.IsSuccessStatusCode)
                    {
                        lastStatusCode = (int)response.StatusCode;
                        logger.LogWarning("HRMS AI Gemini model {Model} returned HTTP {StatusCode}.", model, lastStatusCode);

                        if (lastStatusCode is 401 or 403 or 408 or 429 or 500 or 502 or 503 or 504)
                        {
                            continue;
                        }

                        if (lastStatusCode == 404)
                        {
                            break;
                        }

                        return (null, lastStatusCode, false);
                    }

                    using var doc = await JsonDocument.ParseAsync(
                        await response.Content.ReadAsStreamAsync(attemptCts.Token),
                        cancellationToken: attemptCts.Token);
                    var text = doc.RootElement
                        .GetProperty("candidates")[0]
                        .GetProperty("content")
                        .GetProperty("parts")[0]
                        .GetProperty("text")
                        .GetString();

                    return (text, (int)response.StatusCode, false);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw;
                }
                catch (OperationCanceledException)
                {
                    hadException = true;
                    logger.LogWarning("HRMS AI Gemini model {Model} timed out after {TimeoutSeconds}s.", model, PerAttemptTimeout.TotalSeconds);
                }
                catch (Exception ex)
                {
                    hadException = true;
                    logger.LogWarning(ex, "HRMS AI Gemini model {Model} request failed.", model);
                }
            }
        }

        return (null, lastStatusCode, hadException);
    }

    /// <summary>Answers HR questions using Gemini with local summary fallback.</summary>
    [HttpPost("ask")]
    [EnableRateLimiting("ai-extract")]
    public async Task<ActionResult<HrmsAiResponse>> Ask(
        [FromBody] HrmsAiRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Prompt))
        {
            return BadRequest(new { error = "Prompt is required." });
        }

        if (string.IsNullOrWhiteSpace(request.Month) || !PayMonthRegex().IsMatch(request.Month.Trim()))
        {
            return BadRequest(new { error = "Month must be in YYYY-MM format." });
        }

        var normalizedMonth = request.Month.Trim();

        if (request.Prompt.Length > MaxPromptLength)
        {
            return BadRequest(new { error = $"Prompt must not exceed {MaxPromptLength} characters." });
        }

        if (request.ContextSummary is { Length: > MaxContextSummaryLength })
        {
            return BadRequest(new { error = $"ContextSummary must not exceed {MaxContextSummaryLength} characters." });
        }

        var apiKeys = keyProvider.GetApiKeys();
        if (apiKeys.Count == 0)
        {
            return Ok(new HrmsAiResponse(
                $"HRMS AI (local mode for {normalizedMonth}): {request.ContextSummary ?? "No summary provided."}\n\nTip: Configure Gemini:ApiKeys, GEMINI_API_KEYS, or Gemini:ApiKey to enable full generative reasoning.",
                false));
        }

        var systemInstruction =
            "You are the Smart Hospital HRMS AI Agent. Be concise, actionable, and data-driven. " +
            "Use the provided payroll & attendance summary to answer the HR Admin's question.";

        var payload = new
        {
            contents = new[]
            {
                new
                {
                    role = "user",
                    parts = new[]
                    {
                        new { text = $"{systemInstruction}\n\nMonth: {normalizedMonth}\nContext:\n{request.ContextSummary}\n\nQuestion: {request.Prompt}" }
                    }
                }
            }
        };

        var (text, lastStatusCode, hadException) = await PostGenerateContentAsync(apiKeys, payload, ct);
        if (text is not null)
        {
            return Ok(new HrmsAiResponse(text, true));
        }

        if (lastStatusCode is not null)
        {
            logger.LogWarning("HRMS AI Ask falling back to local summary after Gemini HTTP {StatusCode}.", lastStatusCode);
            return Ok(new HrmsAiResponse(
                $"HRMS AI (local fallback for {normalizedMonth} — Gemini returned HTTP {lastStatusCode}). Local summary:\n{request.ContextSummary ?? "No summary provided."}",
                false));
        }

        if (hadException)
        {
            logger.LogWarning("HRMS AI Ask falling back to local summary because Gemini was unreachable.");
            return Ok(new HrmsAiResponse(
                $"HRMS AI (local fallback for {normalizedMonth} — Gemini unavailable right now). Local summary:\n{request.ContextSummary ?? "No summary provided."}",
                false));
        }

        logger.LogWarning("HRMS AI Ask falling back to local summary because Gemini returned no text.");
        return Ok(new HrmsAiResponse("No response generated.", false));
    }

    /// <summary>Extracts structured employee records from unstructured text using Gemini.</summary>
    [HttpPost("parse-staff")]
    [EnableRateLimiting("ai-extract")]
    public async Task<ActionResult<ParseStaffTextResponse>> ParseStaffText(
        [FromBody] ParseStaffTextRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.RawText))
        {
            return BadRequest(new { error = "RawText is required." });
        }

        if (request.RawText.Length > MaxRawTextLength)
        {
            return BadRequest(new { error = $"RawText must not exceed {MaxRawTextLength} characters." });
        }

        var apiKeys = keyProvider.GetApiKeys();
        if (apiKeys.Count == 0)
        {
            return Ok(new ParseStaffTextResponse(Array.Empty<ParsedStaffDraft>(), false));
        }

        var prompt =
            "Extract all hospital staff/employees from the text below and return ONLY a valid JSON array " +
            "of objects with keys: name (string), dept (one of Medical, Nursing, Pharmacy, Laboratory, Radiology, Admin, Support), " +
            "role (string), shift (Day or Night), gross (number, monthly salary in INR). " +
            "If shift is missing use Day. If salary is missing use 6500. Do not include markdown fences.\n\n" +
            request.RawText;

        var payload = new
        {
            contents = new[]
            {
                new
                {
                    role = "user",
                    parts = new[] { new { text = prompt } }
                }
            }
        };

        try
        {
            var (rawText, _, _) = await PostGenerateContentAsync(apiKeys, payload, ct);
            if (rawText is null)
            {
                return Ok(new ParseStaffTextResponse(Array.Empty<ParsedStaffDraft>(), false));
            }

            var text = rawText.Trim();
            if (text.StartsWith("```"))
            {
                var firstNewLine = text.IndexOf('\n');
                var lastFence = text.LastIndexOf("```", StringComparison.Ordinal);
                if (firstNewLine > -1 && lastFence > firstNewLine)
                {
                    text = text[(firstNewLine + 1)..lastFence].Trim();
                }
            }

            var parsed = JsonSerializer.Deserialize<List<ParsedStaffDraft>>(
                text,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? [];

            var validated = new List<ParsedStaffDraft>(parsed.Count);
            foreach (var draft in parsed)
            {
                var name = draft.Name?.Trim() ?? string.Empty;
                var dept = draft.Dept?.Trim() ?? string.Empty;
                var role = draft.Role?.Trim() ?? string.Empty;
                var rawShift = draft.Shift?.Trim() ?? string.Empty;

                if (string.IsNullOrEmpty(name) || name.Length > MaxNameLength)
                {
                    continue;
                }

                if (string.IsNullOrEmpty(dept) || dept.Length > MaxDeptLength)
                {
                    continue;
                }

                if (string.IsNullOrEmpty(role) || role.Length > MaxRoleLength)
                {
                    continue;
                }

                string shift;
                if (string.Equals(rawShift, "Day", StringComparison.OrdinalIgnoreCase))
                {
                    shift = "Day";
                }
                else if (string.Equals(rawShift, "Night", StringComparison.OrdinalIgnoreCase))
                {
                    shift = "Night";
                }
                else
                {
                    continue;
                }

                if (draft.Gross <= 0m || draft.Gross > MaxGrossSalary)
                {
                    continue;
                }

                validated.Add(new ParsedStaffDraft(name, dept, role, shift, draft.Gross));
            }

            return Ok(new ParseStaffTextResponse(validated, true));
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "HRMS AI ParseStaffText failed to parse Gemini response.");
            return Ok(new ParseStaffTextResponse(Array.Empty<ParsedStaffDraft>(), false));
        }
    }

    [GeneratedRegex(@"^\d{4}-(0[1-9]|1[0-2])$")]
    private static partial Regex PayMonthRegex();
}

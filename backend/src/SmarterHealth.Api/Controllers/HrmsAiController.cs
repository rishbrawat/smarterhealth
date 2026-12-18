using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmarterHealth.Api.Common;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Exposes AI assistant endpoints for HRMS analytics, payroll reasoning, and HR memo drafting.
/// </summary>
[Route("api/hrms/ai")]
[Authorize(Roles = UserRoles.Admin)]
public sealed class HrmsAiController(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration) : ApiControllerBase
{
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

    /// <summary>Answers HR questions using Gemini with local summary fallback.</summary>

    [HttpPost("ask")]
    public async Task<ActionResult<HrmsAiResponse>> Ask(
        [FromBody] HrmsAiRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Prompt))
        {
            return BadRequest(new { error = "Prompt is required." });
        }

        var apiKey = configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return Ok(new HrmsAiResponse(
                $"HRMS AI (local mode for {request.Month}): {request.ContextSummary ?? "No summary provided."}\n\nTip: Configure Gemini:ApiKey in appsettings to enable full generative reasoning.",
                false));
        }

        var model = configuration["Gemini:Model"] ?? "gemini-2.5-flash";
        var client = httpClientFactory.CreateClient();
        var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={apiKey}";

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
                        new { text = $"{systemInstruction}\n\nMonth: {request.Month}\nContext:\n{request.ContextSummary}\n\nQuestion: {request.Prompt}" }
                    }
                }
            }
        };

        try
        {
            using var response = await client.PostAsJsonAsync(url, payload, ct);
            if (!response.IsSuccessStatusCode)
            {
                return Ok(new HrmsAiResponse(
                    $"Gemini returned {(int)response.StatusCode}. Local summary:\n{request.ContextSummary}",
                    false));
            }

            using var doc = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var text = doc.RootElement
                .GetProperty("candidates")[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString();

            return Ok(new HrmsAiResponse(text ?? "No response generated.", true));
        }
        catch
        {
            return Ok(new HrmsAiResponse(
                $"Unable to reach Gemini right now. Local summary:\n{request.ContextSummary}",
                false));
        }
    }

    /// <summary>Extracts structured employee records from unstructured text using Gemini.</summary>
    [HttpPost("parse-staff")]
    public async Task<ActionResult<ParseStaffTextResponse>> ParseStaffText(
        [FromBody] ParseStaffTextRequest request,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.RawText))
        {
            return BadRequest(new { error = "RawText is required." });
        }

        var apiKey = configuration["Gemini:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            return Ok(new ParseStaffTextResponse(Array.Empty<ParsedStaffDraft>(), false));
        }

        var model = configuration["Gemini:Model"] ?? "gemini-2.5-flash";
        var client = httpClientFactory.CreateClient();
        var url = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={apiKey}";

        var prompt =
            "Extract all hospital staff/employees from the text below and return ONLY a valid JSON array " +
            "of objects with keys: name (string), dept (one of Medical, Nursing, Pharmacy, Laboratory, Radiology, Admin, Support), " +
            "role (string), shift (Day or Night), gross (number, monthly salary in INR). " +
            "If shift is missing use Day. If salary is missing use 35000. Do not include markdown fences.\n\n" +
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
            using var response = await client.PostAsJsonAsync(url, payload, ct);
            if (!response.IsSuccessStatusCode)
            {
                return Ok(new ParseStaffTextResponse(Array.Empty<ParsedStaffDraft>(), false));
            }

            using var doc = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var text = doc.RootElement
                .GetProperty("candidates")[0]
                .GetProperty("content")
                .GetProperty("parts")[0]
                .GetProperty("text")
                .GetString() ?? "[]";

            text = text.Trim();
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

            return Ok(new ParseStaffTextResponse(parsed, true));
        }
        catch
        {
            return Ok(new ParseStaffTextResponse(Array.Empty<ParsedStaffDraft>(), false));
        }
    }
}

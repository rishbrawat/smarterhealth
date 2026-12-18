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
    public sealed record HrmsAiRequest(string Prompt, string Month, string? ContextSummary);
    public sealed record HrmsAiResponse(string Reply, bool UsedGemini);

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
}

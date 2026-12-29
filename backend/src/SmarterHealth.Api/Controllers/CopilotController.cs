using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Common;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Role-scoped RAG-enabled Gemini AI copilot with persistent SQL Server chat history.
/// HRMS data is accessed exclusively via modular Dapper repositories.
/// </summary>
[Route("api/ai/copilot")]
[Authorize]
public sealed class CopilotController(
    IApplicationReadDbContext readDb,
    IApplicationWriteDbContext writeDb,
    IHrmsEmployeeRepository hrmsEmployees,
    IHrmsLeaveRepository hrmsLeaves,
    IHrmsPayrollRepository hrmsPayroll,
    ICurrentUserService currentUser,
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration,
    ILogger<CopilotController> logger) : ApiControllerBase
{
    private const int MaxPromptLength = 4000;
    private const int MaxAttachmentBase64Length = 14_000_000;
    private const int MaxAttachmentTextLength = 30_000;
    private const int MaxHistoryTurnsForContext = 8;
    private static readonly TimeSpan PerAttemptTimeout = TimeSpan.FromSeconds(20);

    private static int _keyCursor;

    private static readonly string[] DefaultFallbackModels =
    [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-3.8-flash"
    ];

    private static readonly HashSet<string> AllowedBinaryMimes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/png", "image/webp", "application/pdf"
    };

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly JsonSerializerOptions CamelJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    /// <summary>Describes the data scopes, switchable badges, and starter prompts allowed for the authenticated role.</summary>
    public sealed record CopilotCapabilitiesDto(
        string Role,
        string ActualRole,
        string ScopeLabel,
        IReadOnlyList<string> SwitchableRoles,
        IReadOnlyList<string> AllowedScopes,
        IReadOnlyList<string> RestrictedScopes,
        IReadOnlyList<string> StarterPrompts);

    /// <summary>Summary metadata for a saved Scopilot conversation.</summary>
    public sealed record CopilotConversationSummaryDto(
        Guid ConversationId,
        string Title,
        string? ActiveSection,
        int MessageCount,
        string? LastMessagePreview,
        DateTime CreatedAt,
        DateTime UpdatedAt);

    /// <summary>Persisted message within a Scopilot conversation.</summary>
    public sealed record CopilotMessageDto(
        Guid MessageId,
        string Role,
        string Content,
        string? AttachmentName,
        DateTime CreatedAt,
        CopilotResponse? Response);

    /// <summary>Full conversation detail including all persisted messages.</summary>
    public sealed record CopilotConversationDetailDto(
        Guid ConversationId,
        string Title,
        string? ActiveSection,
        string UserRole,
        DateTime CreatedAt,
        DateTime UpdatedAt,
        IReadOnlyList<CopilotMessageDto> Messages);

    /// <summary>Request payload to create a new conversation.</summary>
    public sealed record CreateConversationRequest(string? Title, string? ActiveSection);

    /// <summary>Request payload to rename a conversation.</summary>
    public sealed record RenameConversationRequest(string Title);

    /// <summary>Request payload for the global AI copilot.</summary>
    public sealed record CopilotRequest(
        string Prompt,
        Guid? ConversationId,
        string? ActiveSection,
        string? ScopeRole,
        string? AttachmentName,
        string? AttachmentMimeType,
        string? AttachmentBase64,
        string? AttachmentText);

    /// <summary>RAG citation describing which data source grounded the answer.</summary>
    public sealed record RagSourceDto(string Kind, string Label, int Count);

    /// <summary>Chart specification rendered interactively on the client.</summary>
    public sealed record CopilotChartDto(
        string Title,
        string Type,
        string? Subtitle,
        IReadOnlyList<string> Labels,
        IReadOnlyList<double> Values,
        string? Unit);

    /// <summary>Tabular dataset rendered and exportable to Excel/CSV/PDF/PPTX.</summary>
    public sealed record CopilotTableDto(
        string Title,
        IReadOnlyList<string> Columns,
        IReadOnlyList<IReadOnlyList<string>> Rows);

    /// <summary>Slide outline exported directly to PowerPoint (.pptx).</summary>
    public sealed record CopilotSlideDto(
        string Title,
        IReadOnlyList<string> Bullets,
        string? Note);

    /// <summary>Structured response returned by the global AI copilot.</summary>
    public sealed record CopilotResponse(
        string Reply,
        string ReportTitle,
        bool UsedGemini,
        IReadOnlyList<RagSourceDto> Sources,
        IReadOnlyList<CopilotChartDto> Charts,
        CopilotTableDto? Table,
        IReadOnlyList<CopilotSlideDto> Slides,
        IReadOnlyList<string> SuggestedFollowUps,
        Guid? ConversationId = null,
        string? ConversationTitle = null,
        Guid? MessageId = null,
        string? RoleScope = null);

    private sealed class GeminiEnvelope
    {
        public string? Reply { get; set; }
        public string? ReportTitle { get; set; }
        public List<CopilotChartDto>? Charts { get; set; }
        public CopilotTableDto? Table { get; set; }
        public List<CopilotSlideDto>? Slides { get; set; }
        public List<string>? SuggestedFollowUps { get; set; }
    }

    private sealed record RagBundle(
        string ContextText,
        List<RagSourceDto> Sources,
        List<CopilotChartDto> DefaultCharts,
        CopilotTableDto? DefaultTable,
        List<CopilotSlideDto> DefaultSlides,
        string DefaultSummary);

    private sealed record RolePolicy(
        string Role,
        string ScopeLabel,
        IReadOnlyList<string> AllowedScopes,
        IReadOnlyList<string> RestrictedScopes,
        string SystemBoundaryRule,
        IReadOnlyList<string> StarterPrompts);

    /// <summary>Returns the current user's role-based Scopilot capabilities, switchable scope badges, and starter prompts.</summary>
    [HttpGet("capabilities")]
    public ActionResult<CopilotCapabilitiesDto> GetCapabilities([FromQuery] string? scopeRole)
    {
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var switchable = GetSwitchableRoles(actualRole);
        var effectiveRole = ResolveEffectiveRole(actualRole, scopeRole);
        if (effectiveRole is null)
        {
            return Forbid();
        }

        var policy = GetRolePolicy(effectiveRole);
        return Ok(new CopilotCapabilitiesDto(
            policy.Role,
            actualRole,
            policy.ScopeLabel,
            switchable,
            policy.AllowedScopes,
            policy.RestrictedScopes,
            policy.StarterPrompts));
    }

    /// <summary>Lists persisted Scopilot conversations owned by the authenticated user and role.</summary>
    [HttpGet("conversations")]
    public async Task<ActionResult<IReadOnlyList<CopilotConversationSummaryDto>>> GetConversations(CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var userId = currentUser.UserId.Value;
        var role = currentUser.Role ?? UserRoles.Patient;

        var items = await readDb.CopilotConversations
            .Where(c => c.UserId == userId && c.UserRole == role && !c.IsArchived)
            .OrderByDescending(c => c.UpdatedAt)
            .Take(50)
            .Select(c => new CopilotConversationSummaryDto(
                c.ConversationId,
                c.Title,
                c.ActiveSection,
                c.Messages.Count,
                c.Messages
                    .OrderByDescending(m => m.CreatedAt)
                    .Select(m => m.Content)
                    .FirstOrDefault(),
                c.CreatedAt,
                c.UpdatedAt))
            .ToListAsync(ct);

        var trimmed = items.Select(i => i with
        {
            LastMessagePreview = i.LastMessagePreview is { Length: > 90 }
                ? i.LastMessagePreview[..90] + "…"
                : i.LastMessagePreview
        }).ToList();

        return Ok(trimmed);
    }

    /// <summary>Creates a new empty Scopilot conversation for the authenticated user and role.</summary>
    [HttpPost("conversations")]
    public async Task<ActionResult<CopilotConversationSummaryDto>> CreateConversation(
        [FromBody] CreateConversationRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var role = currentUser.Role ?? UserRoles.Patient;
        var conversation = CopilotConversation.Create(
            currentUser.UserId.Value,
            role,
            request?.Title,
            request?.ActiveSection);

        writeDb.CopilotConversations.Add(conversation);
        await writeDb.SaveChangesAsync(ct);

        return CreatedAtAction(
            nameof(GetConversation),
            new { conversationId = conversation.ConversationId },
            new CopilotConversationSummaryDto(
                conversation.ConversationId,
                conversation.Title,
                conversation.ActiveSection,
                0,
                null,
                conversation.CreatedAt,
                conversation.UpdatedAt));
    }

    /// <summary>Returns a single Scopilot conversation and its message history if owned by the caller.</summary>
    [HttpGet("conversations/{conversationId:guid}")]
    public async Task<ActionResult<CopilotConversationDetailDto>> GetConversation(
        Guid conversationId,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var userId = currentUser.UserId.Value;
        var role = currentUser.Role ?? UserRoles.Patient;

        var conversation = await readDb.CopilotConversations
            .Include(c => c.Messages.OrderBy(m => m.CreatedAt))
            .FirstOrDefaultAsync(c =>
                c.ConversationId == conversationId &&
                c.UserId == userId &&
                c.UserRole == role &&
                !c.IsArchived, ct);

        if (conversation is null)
        {
            return NotFound(new { error = "Conversation not found." });
        }

        var messages = conversation.Messages
            .OrderBy(m => m.CreatedAt)
            .Select(m =>
            {
                CopilotResponse? parsedResponse = null;
                if (!string.IsNullOrWhiteSpace(m.PayloadJson))
                {
                    try
                    {
                        parsedResponse = JsonSerializer.Deserialize<CopilotResponse>(m.PayloadJson, JsonOptions);
                    }
                    catch
                    {
                        parsedResponse = null;
                    }
                }

                return new CopilotMessageDto(
                    m.MessageId,
                    m.SenderRole,
                    m.Content,
                    m.AttachmentName,
                    m.CreatedAt,
                    parsedResponse);
            })
            .ToList();

        return Ok(new CopilotConversationDetailDto(
            conversation.ConversationId,
            conversation.Title,
            conversation.ActiveSection,
            conversation.UserRole,
            conversation.CreatedAt,
            conversation.UpdatedAt,
            messages));
    }

    /// <summary>Renames an existing Scopilot conversation owned by the caller.</summary>
    [HttpPatch("conversations/{conversationId:guid}")]
    public async Task<ActionResult<CopilotConversationSummaryDto>> RenameConversation(
        Guid conversationId,
        [FromBody] RenameConversationRequest request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (string.IsNullOrWhiteSpace(request.Title))
        {
            return BadRequest(new { error = "Title is required." });
        }

        var userId = currentUser.UserId.Value;
        var role = currentUser.Role ?? UserRoles.Patient;

        var conversation = await writeDb.CopilotConversations
            .Include(c => c.Messages)
            .FirstOrDefaultAsync(c =>
                c.ConversationId == conversationId &&
                c.UserId == userId &&
                c.UserRole == role &&
                !c.IsArchived, ct);

        if (conversation is null)
        {
            return NotFound(new { error = "Conversation not found." });
        }

        conversation.Rename(request.Title);
        await writeDb.SaveChangesAsync(ct);

        var lastPreview = conversation.Messages
            .OrderByDescending(m => m.CreatedAt)
            .Select(m => m.Content)
            .FirstOrDefault();

        if (lastPreview is { Length: > 90 })
        {
            lastPreview = lastPreview[..90] + "…";
        }

        return Ok(new CopilotConversationSummaryDto(
            conversation.ConversationId,
            conversation.Title,
            conversation.ActiveSection,
            conversation.Messages.Count,
            lastPreview,
            conversation.CreatedAt,
            conversation.UpdatedAt));
    }

    /// <summary>Deletes a Scopilot conversation and its persisted messages.</summary>
    [HttpDelete("conversations/{conversationId:guid}")]
    public async Task<IActionResult> DeleteConversation(Guid conversationId, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var userId = currentUser.UserId.Value;
        var role = currentUser.Role ?? UserRoles.Patient;

        var conversation = await writeDb.CopilotConversations
            .FirstOrDefaultAsync(c =>
                c.ConversationId == conversationId &&
                c.UserId == userId &&
                c.UserRole == role, ct);

        if (conversation is null)
        {
            return NotFound(new { error = "Conversation not found." });
        }

        writeDb.CopilotConversations.Remove(conversation);
        await writeDb.SaveChangesAsync(ct);
        return NoContent();
    }

    /// <summary>Queries the role-scoped RAG copilot and persists the turn to chat history.</summary>
    [HttpPost("ask")]
    [EnableRateLimiting("ai-extract")]
    public async Task<ActionResult<CopilotResponse>> Ask([FromBody] CopilotRequest request, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (string.IsNullOrWhiteSpace(request.Prompt))
        {
            return BadRequest(new { error = "Prompt is required." });
        }

        if (request.Prompt.Length > MaxPromptLength)
        {
            return BadRequest(new { error = $"Prompt must be {MaxPromptLength} characters or fewer." });
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentBase64) &&
            request.AttachmentBase64.Length > MaxAttachmentBase64Length)
        {
            return BadRequest(new { error = "Uploaded attachment exceeds the 10 MB limit." });
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentText) &&
            request.AttachmentText.Length > MaxAttachmentTextLength)
        {
            return BadRequest(new { error = "Uploaded text attachment exceeds the 30,000 character limit." });
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentBase64) &&
            (string.IsNullOrWhiteSpace(request.AttachmentMimeType) ||
             !AllowedBinaryMimes.Contains(request.AttachmentMimeType.Trim())))
        {
            return BadRequest(new { error = "Unsupported binary attachment type. Allowed: PDF, PNG, JPEG, WEBP." });
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = ResolveEffectiveRole(actualRole, request.ScopeRole);
        if (effectiveRole is null)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                error = $"Role '{actualRole}' is not permitted to switch to the '{request.ScopeRole}' scope."
            });
        }

        var role = effectiveRole;
        var policy = GetRolePolicy(role);

        // Load or create conversation scoped strictly to (UserId, actualRole)
        CopilotConversation conversation;
        var priorMessages = new List<CopilotMessage>();

        if (request.ConversationId.HasValue)
        {
            var existing = await writeDb.CopilotConversations
                .FirstOrDefaultAsync(c =>
                    c.ConversationId == request.ConversationId.Value &&
                    c.UserId == userId &&
                    c.UserRole == actualRole &&
                    !c.IsArchived, ct);

            if (existing is null)
            {
                return NotFound(new { error = "Conversation not found for your account and role." });
            }

            conversation = existing;
            priorMessages = await readDb.CopilotMessages
                .Where(m => m.ConversationId == conversation.ConversationId)
                .OrderByDescending(m => m.CreatedAt)
                .Take(MaxHistoryTurnsForContext)
                .OrderBy(m => m.CreatedAt)
                .ToListAsync(ct);

            if (priorMessages.Count == 0 && conversation.Title == "New conversation")
            {
                conversation.Rename(DeriveConversationTitle(request.Prompt));
            }
        }
        else
        {
            conversation = CopilotConversation.Create(
                userId,
                actualRole,
                DeriveConversationTitle(request.Prompt),
                request.ActiveSection);
            writeDb.CopilotConversations.Add(conversation);
        }

        var userMessage = CopilotMessage.Create(
            conversation.ConversationId,
            "user",
            request.Prompt.Trim(),
            request.AttachmentName);
        writeDb.CopilotMessages.Add(userMessage);
        conversation.Touch();

        // Check for explicit out-of-scope access attempts before calling Gemini
        CopilotResponse responsePayload;
        var restrictionReply = CheckRoleRestriction(request.Prompt, policy);
        if (restrictionReply is not null)
        {
            responsePayload = new CopilotResponse(
                Reply: restrictionReply,
                ReportTitle: "Access Restricted",
                UsedGemini: false,
                Sources: [],
                Charts: [],
                Table: null,
                Slides: [],
                SuggestedFollowUps: policy.StarterPrompts.Take(3).ToList(),
                ConversationId: conversation.ConversationId,
                ConversationTitle: conversation.Title,
                RoleScope: policy.ScopeLabel);
        }
        else
        {
            var rag = await BuildRagBundleAsync(request.Prompt, role, ct);
            responsePayload = await GenerateResponseAsync(request, policy, rag, priorMessages, ct);
            responsePayload = responsePayload with
            {
                ConversationId = conversation.ConversationId,
                ConversationTitle = conversation.Title,
                RoleScope = policy.ScopeLabel
            };
        }

        var payloadJson = JsonSerializer.Serialize(responsePayload, CamelJsonOptions);
        var assistantMessage = CopilotMessage.Create(
            conversation.ConversationId,
            "assistant",
            responsePayload.Reply,
            payloadJson: payloadJson);

        writeDb.CopilotMessages.Add(assistantMessage);
        conversation.Touch();
        await writeDb.SaveChangesAsync(ct);

        responsePayload = responsePayload with { MessageId = assistantMessage.MessageId };
        return Ok(responsePayload);
    }

    private async Task<CopilotResponse> GenerateResponseAsync(
        CopilotRequest request,
        RolePolicy policy,
        RagBundle rag,
        List<CopilotMessage> priorMessages,
        CancellationToken ct)
    {
        var apiKeys = GetApiKeys();
        if (apiKeys.Count == 0)
        {
            logger.LogWarning("Gemini:ApiKey / Gemini:ApiKeys is not configured; returning SQL RAG fallback response.");
            return BuildFallbackResponse(rag, policy, "Gemini API key is not configured.");
        }

        var instruction =
            "You are Scopilot — SmarterHealth's role-based healthcare & operations analytics assistant. " +
            "Answer strictly using the live SQL RAG Context, recent conversation history, and any attached document provided below. " +
            "Never fabricate IDs, names, or numbers. " +
            $"ROLE ACCESS BOUNDARY: {policy.SystemBoundaryRule} " +
            "When useful (or when the user asks for charts, reports, PDF, PPT, slides, spreadsheets, or summaries), populate: " +
            "`charts` (1-3 charts with type 'bar' | 'line' | 'pie', matching labels and numeric values), " +
            "`table` (clean tabular rows as strings), " +
            "`slides` (3-6 executive slide outlines for PowerPoint export), " +
            "`reportTitle` (short descriptive title), and " +
            "`suggestedFollowUps` (3 short next questions within the user's allowed role scope). " +
            "For HRMS salaries (Admin only), always format in USD ($). " +
            "Respond with a single raw JSON object only, no markdown code fences.";

        var promptBuilder = new StringBuilder();
        promptBuilder.AppendLine(instruction);
        promptBuilder.AppendLine();
        promptBuilder.AppendLine($"User Role: {policy.Role} ({policy.ScopeLabel})");
        promptBuilder.AppendLine($"Allowed Data Scopes: {string.Join(", ", policy.AllowedScopes)}");
        if (policy.RestrictedScopes.Count > 0)
        {
            promptBuilder.AppendLine($"Restricted Data Scopes (MUST NOT reveal or speculate): {string.Join(", ", policy.RestrictedScopes)}");
        }
        promptBuilder.AppendLine($"Active Section: {request.ActiveSection ?? "scopilot"}");
        promptBuilder.AppendLine();
        promptBuilder.AppendLine("=== LIVE SQL RAG CONTEXT ===");
        promptBuilder.AppendLine(rag.ContextText);

        if (priorMessages.Count > 0)
        {
            promptBuilder.AppendLine();
            promptBuilder.AppendLine("=== RECENT CONVERSATION HISTORY ===");
            foreach (var msg in priorMessages)
            {
                var label = msg.SenderRole == "assistant" ? "Scopilot" : "User";
                var text = msg.Content.Length > 800 ? msg.Content[..800] + "…" : msg.Content;
                promptBuilder.AppendLine($"{label}: {text}");
            }
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentText))
        {
            promptBuilder.AppendLine();
            promptBuilder.AppendLine($"=== ATTACHED FILE: {request.AttachmentName ?? "document.txt"} ===");
            promptBuilder.AppendLine(request.AttachmentText);
        }

        promptBuilder.AppendLine();
        promptBuilder.AppendLine("=== USER QUESTION ===");
        promptBuilder.AppendLine(request.Prompt.Trim());

        var parts = new List<object>();
        if (!string.IsNullOrWhiteSpace(request.AttachmentBase64) && !string.IsNullOrWhiteSpace(request.AttachmentMimeType))
        {
            parts.Add(new
            {
                inline_data = new
                {
                    mime_type = request.AttachmentMimeType.Trim(),
                    data = request.AttachmentBase64
                }
            });
        }
        parts.Add(new { text = promptBuilder.ToString() });

        var payloadJson = JsonSerializer.Serialize(new
        {
            contents = new[] { new { role = "user", parts } },
            generationConfig = new
            {
                responseMimeType = "application/json",
                responseSchema = BuildResponseSchema()
            }
        });

        var client = httpClientFactory.CreateClient("GeminiClient");
        var startIndex = Math.Abs(Interlocked.Increment(ref _keyCursor));
        foreach (var model in GetModelChain())
        {
            var endpoint = $"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent";
            for (var k = 0; k < apiKeys.Count; k++)
            {
                var apiKey = apiKeys[(startIndex + k) % apiKeys.Count];
                using var req = new HttpRequestMessage(HttpMethod.Post, endpoint);
                req.Headers.Add("x-goog-api-key", apiKey);
                req.Content = new StringContent(payloadJson, Encoding.UTF8, "application/json");
                using var attemptCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                attemptCts.CancelAfter(PerAttemptTimeout);

                try
                {
                    using var response = await client.SendAsync(req, attemptCts.Token);
                    var body = await response.Content.ReadAsStringAsync(attemptCts.Token);

                    if (!response.IsSuccessStatusCode)
                    {
                        var code = (int)response.StatusCode;
                        logger.LogWarning("Copilot model {Model} (key #{KeyIndex}) returned HTTP {StatusCode}.", model, (startIndex + k) % apiKeys.Count, code);
                        if (code is 401 or 403 or 408 or 429 or 500 or 502 or 503 or 504)
                        {
                            continue;
                        }
                        break;
                    }

                    var rawText = ExtractCandidateText(body);
                    if (string.IsNullOrWhiteSpace(rawText))
                    {
                        break;
                    }

                    var parsed = JsonSerializer.Deserialize<GeminiEnvelope>(StripCodeFence(rawText), JsonOptions);
                    if (parsed is null || string.IsNullOrWhiteSpace(parsed.Reply))
                    {
                        break;
                    }

                    return new CopilotResponse(
                        Reply: parsed.Reply.Trim(),
                        ReportTitle: string.IsNullOrWhiteSpace(parsed.ReportTitle) ? "Scopilot Report" : parsed.ReportTitle.Trim(),
                        UsedGemini: true,
                        Sources: rag.Sources,
                        Charts: SanitizeCharts(parsed.Charts),
                        Table: SanitizeTable(parsed.Table),
                        Slides: parsed.Slides?.Where(s => !string.IsNullOrWhiteSpace(s.Title)).Take(8).ToList() ?? [],
                        SuggestedFollowUps: parsed.SuggestedFollowUps?.Where(f => !string.IsNullOrWhiteSpace(f)).Take(3).ToList()
                            ?? policy.StarterPrompts.Take(3).ToList());
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw;
                }
                catch (OperationCanceledException)
                {
                    logger.LogWarning("Copilot model {Model} (key #{KeyIndex}) timed out.", model, (startIndex + k) % apiKeys.Count);
                }
                catch (Exception ex)
                {
                    logger.LogWarning(ex, "Copilot model {Model} (key #{KeyIndex}) failed during request or JSON parsing.", model, (startIndex + k) % apiKeys.Count);
                }
            }
        }

        return BuildFallbackResponse(rag, policy, "Gemini is temporarily unavailable.");
    }

    private static string? CheckRoleRestriction(string prompt, RolePolicy policy)
    {
        if (string.Equals(policy.Role, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var lower = prompt.ToLowerInvariant();
        var asksHrms = ContainsAny(lower, ["payroll", "salary", "salaries", "hrms", "employee", "leave request", "staff attendance", "compensation", "gross pay", "payslip"]);
        var asksAdminUsers = ContainsAny(lower, ["all users", "user accounts", "role access", "admin accounts", "staff accounts", "audit log"]);

        if (asksHrms)
        {
            return $"Access restricted for the {policy.Role} role.\n\nHRMS, employee records, attendance, leave requests, and payroll data are restricted to Administrators only. Ask me about data within your allowed scope: {string.Join(", ", policy.AllowedScopes)}.";
        }

        if (asksAdminUsers)
        {
            return $"Access restricted for the {policy.Role} role.\n\nStaff account administration and system audit logs are restricted to Administrators only. Ask me about data within your allowed scope: {string.Join(", ", policy.AllowedScopes)}.";
        }

        if (string.Equals(policy.Role, UserRoles.Patient, StringComparison.OrdinalIgnoreCase))
        {
            var asksOtherPatients = ContainsAny(lower, ["all patients", "other patients", "patient directory", "patient list", "clinic kpi", "hospital total", "how many patients", "every patient", "all pre-auth"]);
            if (asksOtherPatients)
            {
                return "Access restricted for the Patient role.\n\nFor privacy protection, you can only access your own health profile and your own pre-authorization requests.";
            }
        }

        return null;
    }

    private static bool ContainsAny(string text, IReadOnlyList<string> terms) =>
        terms.Any(t => text.Contains(t, StringComparison.OrdinalIgnoreCase));

    private async Task<RagBundle> BuildRagBundleAsync(string prompt, string role, CancellationToken ct)
    {
        var sb = new StringBuilder();
        var sources = new List<RagSourceDto>();
        var charts = new List<CopilotChartDto>();
        CopilotTableDto? defaultTable = null;
        var slides = new List<CopilotSlideDto>();
        var summaryParts = new List<string>();
        var tokens = ExtractSearchTerms(prompt);

        // PATIENT: strictly self-only data
        if (string.Equals(role, UserRoles.Patient, StringComparison.OrdinalIgnoreCase))
        {
            var email = currentUser.Email?.Trim().ToLowerInvariant();
            var patient = string.IsNullOrWhiteSpace(email)
                ? null
                : await readDb.Patients.FirstOrDefaultAsync(p => p.IsActive && p.Contact.Email == email, ct);

            if (patient is null)
            {
                sb.AppendLine("No linked patient chart found for this account.");
                return new RagBundle(sb.ToString(), sources, charts, null, slides,
                    "No linked patient profile was found for your account yet.");
            }

            var preAuths = await readDb.PreAuthorizations
                .Where(pa => pa.PatientId == patient.PatientId)
                .OrderByDescending(pa => pa.CreatedAt)
                .Take(25)
                .ToListAsync(ct);

            sources.Add(new RagSourceDto("patient", "Your Patient Profile", 1));
            sources.Add(new RagSourceDto("preauth", "Your Pre-Authorizations", preAuths.Count));

            sb.AppendLine($"Patient: {patient.FirstName} {patient.LastName} (MRN: {patient.MRN}), DOB: {patient.DateOfBirth:yyyy-MM-dd}, Gender: {patient.Gender}, Blood Group: {patient.BloodGroup ?? "N/A"}, Insurance: {patient.Insurance.PrimaryProvider ?? "N/A"}, Allergies: {patient.Allergies ?? "None reported"}");
            foreach (var pa in preAuths)
            {
                sb.AppendLine($"- PreAuth {pa.ReferenceNumber}: {pa.ProcedureCode} ({pa.ProcedureDescription}) | Status: {pa.Status} | Urgency: {pa.UrgencyLevel} | Requested: {pa.RequestedServiceDate:yyyy-MM-dd}");
            }

            var grouped = preAuths.GroupBy(p => p.Status).OrderBy(g => g.Key).ToList();
            if (grouped.Count > 0)
            {
                charts.Add(new CopilotChartDto(
                    "Your Pre-Authorizations by Status",
                    "pie",
                    "Live from SQL Server",
                    grouped.Select(g => g.Key).ToList(),
                    grouped.Select(g => (double)g.Count()).ToList(),
                    "requests"));
            }

            defaultTable = preAuths.Count > 0
                ? new CopilotTableDto(
                    "Your Pre-Authorization History",
                    ["Reference", "Procedure", "Status", "Urgency", "Service Date"],
                    preAuths.Select(pa => (IReadOnlyList<string>)[pa.ReferenceNumber, pa.ProcedureCode, pa.Status, pa.UrgencyLevel, pa.RequestedServiceDate.ToString("yyyy-MM-dd")]).ToList())
                : null;

            summaryParts.Add($"Found your chart ({patient.MRN}) and {preAuths.Count} pre-authorization request(s).");
            slides.Add(new CopilotSlideDto(
                "My Health Summary",
                [$"Patient: {patient.FirstName} {patient.LastName} ({patient.MRN})", $"Pre-Authorizations on file: {preAuths.Count}", $"Insurance: {patient.Insurance.PrimaryProvider ?? "N/A"}"],
                null));

            return new RagBundle(sb.ToString(), sources, charts, defaultTable, slides, string.Join(" ", summaryParts));
        }

        // STAFF ROLES (FrontDesk, Doctor, Admin)
        var isAdmin = string.Equals(role, UserRoles.Admin, StringComparison.OrdinalIgnoreCase);
        var isDoctor = string.Equals(role, UserRoles.Doctor, StringComparison.OrdinalIgnoreCase);

        var totalPatients = await readDb.Patients.CountAsync(p => p.IsActive, ct);
        var genderCounts = await readDb.Patients
            .Where(p => p.IsActive)
            .GroupBy(p => p.Gender)
            .Select(g => new { Gender = g.Key, Count = g.Count() })
            .ToListAsync(ct);

        var patientsQuery = readDb.Patients.Where(p => p.IsActive);
        List<Patient> matchedPatients;
        if (tokens.Count > 0)
        {
            matchedPatients = await patientsQuery
                .Where(p => tokens.Any(t =>
                    p.FirstName.Contains(t) ||
                    p.LastName.Contains(t) ||
                    p.MRN.Contains(t) ||
                    (p.Insurance.PrimaryProvider != null && p.Insurance.PrimaryProvider.Contains(t)) ||
                    ((isAdmin || isDoctor) && p.Allergies != null && p.Allergies.Contains(t))))
                .OrderByDescending(p => p.CreatedAt)
                .Take(15)
                .ToListAsync(ct);

            if (matchedPatients.Count == 0)
            {
                matchedPatients = await patientsQuery.OrderByDescending(p => p.CreatedAt).Take(12).ToListAsync(ct);
            }
        }
        else
        {
            matchedPatients = await patientsQuery.OrderByDescending(p => p.CreatedAt).Take(12).ToListAsync(ct);
        }

        sources.Add(new RagSourceDto("patients", "Patients (Active)", totalPatients));
        sb.AppendLine($"TOTAL ACTIVE PATIENTS: {totalPatients}");
        sb.AppendLine("PATIENTS BY GENDER: " + string.Join(", ", genderCounts.Select(g => $"{g.Gender}: {g.Count}")));
        sb.AppendLine("SAMPLE / MATCHING PATIENTS:");
        foreach (var p in matchedPatients)
        {
            if (isAdmin || isDoctor)
            {
                sb.AppendLine($"- {p.MRN} | {p.FirstName} {p.LastName} | DOB {p.DateOfBirth:yyyy-MM-dd} | {p.Gender} | Blood: {p.BloodGroup ?? "N/A"} | Source: {p.RegistrationSource} | Insurance: {p.Insurance.PrimaryProvider ?? "N/A"} | Allergies: {p.Allergies ?? "None"}");
            }
            else
            {
                // FrontDesk: operational registration & insurance view without clinical allergy notes
                sb.AppendLine($"- {p.MRN} | {p.FirstName} {p.LastName} | DOB {p.DateOfBirth:yyyy-MM-dd} | {p.Gender} | Source: {p.RegistrationSource} | Insurance: {p.Insurance.PrimaryProvider ?? "N/A"}");
            }
        }

        if (genderCounts.Count > 0)
        {
            charts.Add(new CopilotChartDto(
                "Patients by Gender",
                "pie",
                "Active SQL patient directory",
                genderCounts.Select(g => g.Gender).ToList(),
                genderCounts.Select(g => (double)g.Count).ToList(),
                "patients"));
        }

        var preAuthStatusCounts = await readDb.PreAuthorizations
            .GroupBy(pa => pa.Status)
            .Select(g => new { Status = g.Key, Count = g.Count() })
            .ToListAsync(ct);

        var recentPreAuths = await readDb.PreAuthorizations
            .Include(pa => pa.Patient)
            .OrderByDescending(pa => pa.CreatedAt)
            .Take(15)
            .ToListAsync(ct);

        var totalPreAuths = preAuthStatusCounts.Sum(x => x.Count);
        sources.Add(new RagSourceDto("preauth", "Pre-Authorizations", totalPreAuths));
        sb.AppendLine();
        sb.AppendLine($"TOTAL PRE-AUTHORIZATIONS: {totalPreAuths}");
        sb.AppendLine("STATUS BREAKDOWN: " + string.Join(", ", preAuthStatusCounts.Select(x => $"{x.Status}: {x.Count}")));
        foreach (var pa in recentPreAuths)
        {
            if (isAdmin || isDoctor)
            {
                sb.AppendLine($"- {pa.ReferenceNumber} | {pa.Patient.FirstName} {pa.Patient.LastName} ({pa.Patient.MRN}) | {pa.ProcedureCode} ({pa.ProcedureDescription}) | Dx: {pa.DiagnosisCode} | Urgency: {pa.UrgencyLevel} | Status: {pa.Status} | EstCost: {pa.EstimatedCost?.ToString("0.00") ?? "N/A"}");
            }
            else
            {
                // FrontDesk: queue tracking view without detailed diagnosis/cost
                sb.AppendLine($"- {pa.ReferenceNumber} | {pa.Patient.FirstName} {pa.Patient.LastName} ({pa.Patient.MRN}) | {pa.ProcedureCode} | Urgency: {pa.UrgencyLevel} | Status: {pa.Status} | ServiceDate: {pa.RequestedServiceDate:yyyy-MM-dd}");
            }
        }

        if (preAuthStatusCounts.Count > 0)
        {
            charts.Add(new CopilotChartDto(
                "Pre-Authorizations by Status",
                "bar",
                "Live queue breakdown",
                preAuthStatusCounts.Select(x => x.Status).ToList(),
                preAuthStatusCounts.Select(x => (double)x.Count).ToList(),
                "requests"));
        }

        defaultTable = recentPreAuths.Count > 0
            ? new CopilotTableDto(
                "Recent Pre-Authorizations",
                ["Reference", "Patient", "Procedure", "Urgency", "Status"],
                recentPreAuths.Take(10).Select(pa => (IReadOnlyList<string>)[pa.ReferenceNumber, $"{pa.Patient.FirstName} {pa.Patient.LastName}", pa.ProcedureCode, pa.UrgencyLevel, pa.Status]).ToList())
            : null;

        summaryParts.Add($"{totalPatients} active patient(s) and {totalPreAuths} pre-authorization(s).");

        // ADMIN-ONLY: HRMS via Dapper (IHrmsRepository) + Staff User Counts
        if (isAdmin)
        {
            var employees = await hrmsEmployees.GetActiveEmployeesAsync(ct);
            var leaves = await hrmsLeaves.GetLeavesAsync(top: 20, ct: ct);
            var payrollRuns = await hrmsPayroll.GetRecentPayrollRunsAsync(top: 6, ct: ct);
            var staffUserCount = await readDb.Users.CountAsync(u => u.IsActive, ct);

            sources.Add(new RagSourceDto("users", "System Users", staffUserCount));
            sources.Add(new RagSourceDto("hrms", "HRMS Employees (Dapper)", employees.Count));
            if (leaves.Count > 0)
            {
                sources.Add(new RagSourceDto("leaves", "HRMS Leave Requests (Dapper)", leaves.Count));
            }

            var deptTotals = employees
                .GroupBy(e => e.DepartmentName)
                .Select(g => new { Dept = g.Key, Count = g.Count(), GrossUsd = g.Sum(x => x.MonthlyGross) })
                .OrderByDescending(x => x.GrossUsd)
                .ToList();

            var totalMonthlyPayroll = employees.Sum(e => e.MonthlyGross);
            sb.AppendLine();
            sb.AppendLine($"ACTIVE SYSTEM USERS: {staffUserCount}");
            sb.AppendLine($"HRMS ACTIVE STAFF: {employees.Count}, TOTAL MONTHLY GROSS: ${totalMonthlyPayroll:N0}");
            sb.AppendLine("DEPARTMENT PAYROLL (USD):");
            foreach (var d in deptTotals)
            {
                sb.AppendLine($"- {d.Dept}: {d.Count} staff | ${d.GrossUsd:N0}/mo");
            }
            foreach (var e in employees.Take(25))
            {
                sb.AppendLine($"- {e.EmployeeCode} | {e.FullName} | {e.DepartmentName} | {e.RoleTitle} | {e.ShiftType} | ${e.MonthlyGross:N0}");
            }
            if (leaves.Count > 0)
            {
                sb.AppendLine("RECENT LEAVE REQUESTS:");
                foreach (var l in leaves.Take(10))
                {
                    sb.AppendLine($"- #{l.LeaveRequestId} {l.EmployeeName} ({l.LeaveType}) {l.FromDate:yyyy-MM-dd} to {l.ToDate:yyyy-MM-dd} | {l.Status}");
                }
            }
            if (payrollRuns.Count > 0)
            {
                sb.AppendLine("PAYROLL RUNS: " + string.Join(", ", payrollRuns.Select(p => $"{p.PayMonth}: {p.Status}")));
            }

            if (deptTotals.Count > 0)
            {
                charts.Add(new CopilotChartDto(
                    "Monthly Payroll by Department ($)",
                    "bar",
                    "Active HRMS staff gross salary",
                    deptTotals.Select(d => d.Dept).ToList(),
                    deptTotals.Select(d => (double)d.GrossUsd).ToList(),
                    "USD"));
            }

            if (employees.Count > 0 && (
                prompt.Contains("hr", StringComparison.OrdinalIgnoreCase) ||
                prompt.Contains("payroll", StringComparison.OrdinalIgnoreCase) ||
                prompt.Contains("salary", StringComparison.OrdinalIgnoreCase) ||
                prompt.Contains("staff", StringComparison.OrdinalIgnoreCase) ||
                prompt.Contains("employee", StringComparison.OrdinalIgnoreCase)))
            {
                defaultTable = new CopilotTableDto(
                    "HRMS Department Payroll Summary",
                    ["Department", "Headcount", "Monthly Gross (USD)"],
                    deptTotals.Select(d => (IReadOnlyList<string>)[d.Dept, d.Count.ToString(), $"${d.GrossUsd:N0}"]).ToList());
            }

            summaryParts.Add($"HRMS has {employees.Count} active staff (${totalMonthlyPayroll:N0}/mo gross) and {leaves.Count(l => l.Status == "Pending")} pending leave request(s).");
        }

        slides.Add(new CopilotSlideDto(
            "Executive Snapshot",
            summaryParts,
            $"Scoped to {role} role permissions."));

        if (preAuthStatusCounts.Count > 0)
        {
            slides.Add(new CopilotSlideDto(
                "Pre-Authorization Queue",
                preAuthStatusCounts.Select(x => $"{x.Status}: {x.Count} request(s)").ToList(),
                null));
        }

        return new RagBundle(sb.ToString(), sources, charts.Take(3).ToList(), defaultTable, slides, string.Join(" ", summaryParts));
    }

    private static CopilotResponse BuildFallbackResponse(RagBundle rag, RolePolicy policy, string reason) =>
        new(
            Reply: $"{rag.DefaultSummary}\n\nNote: {reason}",
            ReportTitle: "Scopilot Summary",
            UsedGemini: false,
            Sources: rag.Sources,
            Charts: rag.DefaultCharts,
            Table: rag.DefaultTable,
            Slides: rag.DefaultSlides,
            SuggestedFollowUps: policy.StarterPrompts.Take(3).ToList());

    private static IReadOnlyList<string> GetSwitchableRoles(string actualRole) =>
        actualRole switch
        {
            UserRoles.Admin => [UserRoles.Admin, UserRoles.Doctor, UserRoles.FrontDesk, UserRoles.Patient],
            UserRoles.Doctor => [UserRoles.Doctor, UserRoles.FrontDesk],
            _ => [actualRole]
        };

    private static string? ResolveEffectiveRole(string actualRole, string? requestedScope)
    {
        if (string.IsNullOrWhiteSpace(requestedScope))
        {
            return actualRole;
        }

        var trimmed = requestedScope.Trim();
        var allowed = GetSwitchableRoles(actualRole);
        return allowed.FirstOrDefault(r => string.Equals(r, trimmed, StringComparison.OrdinalIgnoreCase));
    }

    private static RolePolicy GetRolePolicy(string role) =>
        role switch
        {
            UserRoles.Admin => new RolePolicy(
                Role: UserRoles.Admin,
                ScopeLabel: "Full Organization Access",
                AllowedScopes: ["Patients", "Pre-Authorizations", "HRMS & Payroll", "Attendance & Leave", "Staff Directory"],
                RestrictedScopes: [],
                SystemBoundaryRule: "Admin has full read access to Patients, Pre-Authorizations, System Users, and HRMS/Payroll data.",
                StarterPrompts:
                [
                    "Create an executive report covering patients, pre-auths, and HRMS payroll",
                    "Show monthly payroll by department in USD ($) with a chart and table",
                    "Summarize active staff, pending leave requests, and payroll run statuses",
                    "Build a 5-slide leadership presentation (PPTX) from live SQL data"
                ]),
            UserRoles.Doctor => new RolePolicy(
                Role: UserRoles.Doctor,
                ScopeLabel: "Clinical Access",
                AllowedScopes: ["Patient Clinical Summaries", "Allergies & Blood Groups", "Pre-Authorizations & Diagnoses"],
                RestrictedScopes: ["HRMS & Payroll", "Employee Salaries", "Leave Requests", "Admin User Management"],
                SystemBoundaryRule: "Doctor can ONLY access patient clinical demographics, allergies, blood groups, and pre-authorizations. NEVER discuss, estimate, or reveal HRMS, payroll, salaries, leave requests, or user account administration.",
                StarterPrompts:
                [
                    "Summarize all pending and urgent pre-authorizations with a chart",
                    "Prepare a clinical briefing deck (PPTX) of active patients and pre-auths",
                    "Show patients with documented allergies in a summary table",
                    "Export the pre-authorization queue table for Excel"
                ]),
            UserRoles.Patient => new RolePolicy(
                Role: UserRoles.Patient,
                ScopeLabel: "Personal Health Access",
                AllowedScopes: ["Your Own Patient Profile", "Your Own Pre-Authorizations"],
                RestrictedScopes: ["Other Patients", "Hospital-Wide Analytics", "HRMS & Payroll", "Admin Data"],
                SystemBoundaryRule: "Patient can ONLY access their own personal profile and their own pre-authorization requests. NEVER disclose clinic-wide statistics, other patients' records, or staff/HRMS information.",
                StarterPrompts:
                [
                    "Summarize my health profile and pre-authorization statuses",
                    "Create a PDF summary I can download for my records",
                    "Show a chart of my pre-authorization request statuses",
                    "List any pending approvals on my account"
                ]),
            _ => new RolePolicy(
                Role: UserRoles.FrontDesk,
                ScopeLabel: "Front Desk Operations",
                AllowedScopes: ["Patient Directory & Registration", "Insurance Providers", "Pre-Authorization Queue Statuses"],
                RestrictedScopes: ["HRMS & Payroll", "Employee Salaries", "Leave Requests", "Clinical Notes & Admin Audit Logs"],
                SystemBoundaryRule: "FrontDesk can ONLY access patient registration/demographics, insurance provider names, and operational pre-authorization statuses/dates. NEVER reveal HRMS, payroll, salaries, leave requests, clinical diagnosis notes, or admin user accounts.",
                StarterPrompts:
                [
                    "Summarize our clinic KPIs with a chart and executive PPTX deck",
                    "Show pre-authorization status breakdown and exportable table",
                    "Summarize patient registration sources (AI vs Manual) with a chart",
                    "Draft a front-desk shift handoff report ready for PDF download"
                ])
        };

    private static string DeriveConversationTitle(string prompt)
    {
        var singleLine = prompt.ReplaceLineEndings(" ").Trim();
        return singleLine.Length > 64 ? singleLine[..61] + "…" : singleLine;
    }

    private static List<CopilotChartDto> SanitizeCharts(List<CopilotChartDto>? charts)
    {
        if (charts is null) return [];
        var valid = new List<CopilotChartDto>();
        foreach (var c in charts.Take(3))
        {
            if (string.IsNullOrWhiteSpace(c.Title) || c.Labels is null || c.Values is null) continue;
            var count = Math.Min(c.Labels.Count, c.Values.Count);
            if (count == 0) continue;
            var type = c.Type?.ToLowerInvariant() is "line" or "pie" ? c.Type.ToLowerInvariant() : "bar";
            valid.Add(new CopilotChartDto(
                c.Title.Trim(),
                type,
                c.Subtitle,
                c.Labels.Take(count).ToList(),
                c.Values.Take(count).ToList(),
                c.Unit));
        }
        return valid;
    }

    private static CopilotTableDto? SanitizeTable(CopilotTableDto? table)
    {
        if (table is null || table.Columns is null || table.Columns.Count == 0 || table.Rows is null || table.Rows.Count == 0)
        {
            return null;
        }
        return new CopilotTableDto(
            string.IsNullOrWhiteSpace(table.Title) ? "Data Table" : table.Title.Trim(),
            table.Columns.Take(12).ToList(),
            table.Rows.Take(50).Select(r => (IReadOnlyList<string>)r.Take(12).ToList()).ToList());
    }

    private static List<string> ExtractSearchTerms(string prompt) =>
        prompt
            .Split([' ', ',', '.', '?', '!', ':', ';', '\n', '\r', '\t'], StringSplitOptions.RemoveEmptyEntries)
            .Where(w => w.Length >= 3)
            .Select(w => w.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(6)
            .ToList();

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

    private static object BuildResponseSchema() =>
        new
        {
            type = "OBJECT",
            properties = new
            {
                reply = new { type = "STRING" },
                reportTitle = new { type = "STRING" },
                charts = new
                {
                    type = "ARRAY",
                    items = new
                    {
                        type = "OBJECT",
                        properties = new
                        {
                            title = new { type = "STRING" },
                            type = new { type = "STRING", @enum = new[] { "bar", "line", "pie" } },
                            subtitle = new { type = "STRING", nullable = true },
                            labels = new { type = "ARRAY", items = new { type = "STRING" } },
                            values = new { type = "ARRAY", items = new { type = "NUMBER" } },
                            unit = new { type = "STRING", nullable = true }
                        },
                        required = new[] { "title", "type", "labels", "values" }
                    }
                },
                table = new
                {
                    type = "OBJECT",
                    nullable = true,
                    properties = new
                    {
                        title = new { type = "STRING" },
                        columns = new { type = "ARRAY", items = new { type = "STRING" } },
                        rows = new { type = "ARRAY", items = new { type = "ARRAY", items = new { type = "STRING" } } }
                    },
                    required = new[] { "title", "columns", "rows" }
                },
                slides = new
                {
                    type = "ARRAY",
                    items = new
                    {
                        type = "OBJECT",
                        properties = new
                        {
                            title = new { type = "STRING" },
                            bullets = new { type = "ARRAY", items = new { type = "STRING" } },
                            note = new { type = "STRING", nullable = true }
                        },
                        required = new[] { "title", "bullets" }
                    }
                },
                suggestedFollowUps = new { type = "ARRAY", items = new { type = "STRING" } }
            },
            required = new[] { "reply", "reportTitle", "charts", "slides", "suggestedFollowUps" }
        };

    private static string ExtractCandidateText(string body)
    {
        using var doc = JsonDocument.Parse(body);
        if (!doc.RootElement.TryGetProperty("candidates", out var candidates) || candidates.GetArrayLength() == 0)
        {
            return string.Empty;
        }
        var candidate = candidates[0];
        if (!candidate.TryGetProperty("content", out var content) ||
            !content.TryGetProperty("parts", out var parts))
        {
            return string.Empty;
        }
        var sb = new StringBuilder();
        foreach (var part in parts.EnumerateArray())
        {
            if (part.TryGetProperty("text", out var text))
            {
                sb.Append(text.GetString());
            }
        }
        return sb.ToString();
    }

    private static string StripCodeFence(string text)
    {
        const char fence = '`';
        var trimmed = text.Trim();
        if (trimmed.Length == 0 || trimmed[0] != fence) return trimmed;
        var firstNewLine = trimmed.IndexOf('\n');
        if (firstNewLine == -1) return trimmed;
        var body = trimmed[(firstNewLine + 1)..];
        var closing = body.LastIndexOf(fence);
        return (closing >= 0 ? body[..closing] : body).Trim();
    }
}

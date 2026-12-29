using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Common;
using SmarterHealth.Api.Services;
using SmarterHealth.Api.Services.Copilot;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Role-scoped Gemini AI copilot grounded with query-aware weighted lexical SQL retrieval,
/// persistent SQL Server chat history, cross-chat memory, live token SSE streaming for
/// plain-Markdown turns (with chunked replay for structured JSON turns covering charts,
/// tables, slides, and write actions), and safe Proposal -&gt; Confirm -&gt; Execute workflows.
/// HRMS data is accessed exclusively via modular Dapper repositories.
/// </summary>
[Route("api/ai/copilot")]
[Authorize]
public sealed partial class CopilotController(
    IApplicationReadDbContext readDb,
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser,
    CopilotRagService ragService,
    CopilotGeminiClient geminiClient,
    ILogger<CopilotController> logger) : ApiControllerBase
{
    private const int MaxPromptLength = 4000;
    private const int MaxAttachmentBase64Length = 14_000_000;
    private const int MaxAttachmentTextLength = 30_000;
    private const int MaxMemoryLength = 500;
    private const int MaxConversationTitleLength = 120;
    private const int MaxActiveSectionLength = 80;

    private static readonly HashSet<string> AllowedBinaryMimes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/png", "image/webp", "application/pdf"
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

    /// <summary>User-configurable Scopilot runtime controls supplied with chat requests.</summary>
    public sealed record CopilotSettingsDto(
        bool WriteAccessEnabled = true,
        bool MemoryEnabled = true,
        bool RagContextEnabled = true,
        int HistoryTurns = 8,
        string ResponseStyle = "balanced",
        bool AutoFollowUps = true);

    /// <summary>Saved cross-chat memory item owned by a user and role.</summary>
    public sealed record CopilotMemoryDto(
        Guid MemoryId,
        string Category,
        string Content,
        DateTime CreatedAt,
        DateTime UpdatedAt);

    /// <summary>Request payload to manually create a persistent cross-chat memory note.</summary>
    public sealed record CreateMemoryRequest(
        string Category,
        string Content,
        string? ScopeRole = null);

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
        string? AttachmentText,
        CopilotSettingsDto? Settings = null);

    /// <summary>Source citation describing which SQL data source grounded the answer.</summary>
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
        string? RoleScope = null,
        CopilotActionProposalDto? ProposedAction = null,
        string? MemorySaved = null,
        IReadOnlyList<CopilotActionProposalDto>? ProposedActions = null);

    /// <summary>Returns the current user's role-based Scopilot capabilities, switchable scope badges, and starter prompts.</summary>
    [HttpGet("capabilities")]
    public ActionResult<CopilotCapabilitiesDto> GetCapabilities([FromQuery] string? scopeRole)
    {
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var switchable = CopilotPolicyProvider.GetSwitchableRoles(actualRole);
        var effectiveRole = CopilotPolicyProvider.ResolveEffectiveRole(actualRole, scopeRole);
        if (effectiveRole is null)
        {
            return Forbid();
        }

        var policy = CopilotPolicyProvider.GetRolePolicy(effectiveRole);
        return Ok(new CopilotCapabilitiesDto(
            policy.Role,
            actualRole,
            policy.ScopeLabel,
            switchable,
            policy.AllowedScopes,
            policy.RestrictedScopes,
            policy.StarterPrompts));
    }

    /// <summary>Lists persisted active cross-chat memories owned by the authenticated user and effective role.</summary>
    [HttpGet("memories")]
    public async Task<ActionResult<IReadOnlyList<CopilotMemoryDto>>> GetMemories(
        [FromQuery] string? scopeRole,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = CopilotPolicyProvider.ResolveEffectiveRole(actualRole, scopeRole);
        if (effectiveRole is null)
        {
            return Forbid();
        }

        var userId = currentUser.UserId.Value;
        var rawMemories = await readDb.CopilotMemories
            .Where(m => m.UserId == userId && m.UserRole == effectiveRole && m.IsActive)
            .OrderByDescending(m => m.UpdatedAt)
            .Take(100)
            .Select(m => new
            {
                m.MemoryId,
                m.Category,
                m.Content,
                m.CreatedAt,
                m.UpdatedAt
            })
            .ToListAsync(ct);

        var memories = rawMemories
            .Select(m => new CopilotMemoryDto(
                m.MemoryId,
                m.Category,
                m.Content,
                AsUtc(m.CreatedAt),
                AsUtc(m.UpdatedAt)))
            .ToList();

        return Ok(memories);
    }

    /// <summary>Creates a custom persistent cross-chat memory note for the authenticated user and effective role.</summary>
    [HttpPost("memories")]
    public async Task<ActionResult<CopilotMemoryDto>> CreateMemory(
        [FromBody] CreateMemoryRequest request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (string.IsNullOrWhiteSpace(request.Content))
        {
            return BadRequest(new { error = "Memory content is required." });
        }

        var cleanContent = request.Content.ReplaceLineEndings(" ").Trim();
        if (cleanContent.Length < 3)
        {
            return BadRequest(new { error = "Memory content must be at least 3 characters." });
        }
        if (cleanContent.Length > MaxMemoryLength)
        {
            return BadRequest(new { error = $"Memory content must be {MaxMemoryLength} characters or fewer." });
        }

        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = CopilotPolicyProvider.ResolveEffectiveRole(actualRole, request.ScopeRole);
        if (effectiveRole is null)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                error = $"Role '{actualRole}' is not permitted to create memories for scope '{request.ScopeRole}'."
            });
        }

        string category;
        if (string.IsNullOrWhiteSpace(request.Category))
        {
            category = CopilotMemory.CategoryNote;
        }
        else
        {
            var normalizedCategory = request.Category.Trim().ToLowerInvariant();
            if (normalizedCategory is not (
                CopilotMemory.CategoryPreference or
                CopilotMemory.CategoryFact or
                CopilotMemory.CategoryWorkflow or
                CopilotMemory.CategoryNote))
            {
                return BadRequest(new
                {
                    error = "Invalid memory category. Allowed values: preference, fact, workflow, note."
                });
            }
            category = normalizedCategory;
        }

        var userId = currentUser.UserId.Value;
        var normalized = cleanContent.ToLowerInvariant();
        var existing = await writeDb.CopilotMemories
            .Where(m => m.UserId == userId && m.UserRole == effectiveRole && m.IsActive)
            .OrderByDescending(m => m.UpdatedAt)
            .Take(100)
            .ToListAsync(ct);

        var match = existing.FirstOrDefault(m =>
            string.Equals(m.Content.Trim().ToLowerInvariant(), normalized, StringComparison.Ordinal));

        if (match is not null)
        {
            match.UpdateContent(cleanContent);
            await writeDb.SaveChangesAsync(ct);
            return Ok(new CopilotMemoryDto(match.MemoryId, match.Category, match.Content, AsUtc(match.CreatedAt), AsUtc(match.UpdatedAt)));
        }

        var memory = CopilotMemory.Create(userId, effectiveRole, category, cleanContent);
        writeDb.CopilotMemories.Add(memory);
        await writeDb.SaveChangesAsync(ct);

        return StatusCode(StatusCodes.Status201Created, new CopilotMemoryDto(
            memory.MemoryId,
            memory.Category,
            memory.Content,
            AsUtc(memory.CreatedAt),
            AsUtc(memory.UpdatedAt)));
    }

    /// <summary>Soft-deactivates a saved cross-chat memory owned by the authenticated user.</summary>
    [HttpDelete("memories/{memoryId:guid}")]
    public async Task<IActionResult> DeleteMemory(Guid memoryId, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var switchable = CopilotPolicyProvider.GetSwitchableRoles(actualRole).ToList();

        var memory = await writeDb.CopilotMemories
            .FirstOrDefaultAsync(m =>
                m.MemoryId == memoryId &&
                m.UserId == userId &&
                switchable.Contains(m.UserRole) &&
                m.IsActive, ct);

        if (memory is null)
        {
            return NotFound(new { error = "Memory not found." });
        }

        memory.Deactivate();
        await writeDb.SaveChangesAsync(ct);
        return NoContent();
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
                : i.LastMessagePreview,
            CreatedAt = AsUtc(i.CreatedAt),
            UpdatedAt = AsUtc(i.UpdatedAt)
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

        if (!string.IsNullOrWhiteSpace(request?.Title) && request.Title.Trim().Length > MaxConversationTitleLength)
        {
            return BadRequest(new { error = $"Title must be {MaxConversationTitleLength} characters or fewer." });
        }

        if (!string.IsNullOrWhiteSpace(request?.ActiveSection) && request.ActiveSection.Trim().Length > MaxActiveSectionLength)
        {
            return BadRequest(new { error = $"Active section must be {MaxActiveSectionLength} characters or fewer." });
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
                AsUtc(conversation.CreatedAt),
                AsUtc(conversation.UpdatedAt)));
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
                        parsedResponse = JsonSerializer.Deserialize<CopilotResponse>(m.PayloadJson, CopilotPolicyProvider.JsonOptions);
                        if (parsedResponse?.ProposedAction?.ResolvedAt is DateTime resolvedAt)
                        {
                            parsedResponse = parsedResponse with
                            {
                                ProposedAction = parsedResponse.ProposedAction with
                                {
                                    ResolvedAt = AsUtc(resolvedAt)
                                }
                            };
                        }
                        if (parsedResponse?.ProposedActions is { Count: > 0 } actions)
                        {
                            parsedResponse = parsedResponse with
                            {
                                ProposedActions = actions
                                    .Select(a => a.ResolvedAt is DateTime stepResolvedAt
                                        ? a with { ResolvedAt = AsUtc(stepResolvedAt) }
                                        : a)
                                    .ToList()
                            };
                        }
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
                    AsUtc(m.CreatedAt),
                    parsedResponse);
            })
            .ToList();

        return Ok(new CopilotConversationDetailDto(
            conversation.ConversationId,
            conversation.Title,
            conversation.ActiveSection,
            conversation.UserRole,
            AsUtc(conversation.CreatedAt),
            AsUtc(conversation.UpdatedAt),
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

        if (request.Title.Trim().Length > MaxConversationTitleLength)
        {
            return BadRequest(new { error = $"Title must be {MaxConversationTitleLength} characters or fewer." });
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
            AsUtc(conversation.CreatedAt),
            AsUtc(conversation.UpdatedAt)));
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

    /// <summary>Queries the role-scoped copilot using weighted lexical SQL retrieval and persists the turn to chat history.</summary>
    [HttpPost("ask")]
    [EnableRateLimiting("ai-extract")]
    public async Task<ActionResult<CopilotResponse>> Ask([FromBody] CopilotRequest request, CancellationToken ct)
    {
        var (turn, errorResult) = await ValidateAndPrepareTurnAsync(request, ct);
        if (errorResult is not null)
        {
            return errorResult;
        }

        var slashResult = CopilotTools.TryParseSlashCommand(
            request.Prompt,
            turn!.EffectiveRole,
            turn.CanProposeWrites,
            turn.Settings.MemoryEnabled);
        if (slashResult is not null)
        {
            var slashResponse = await BuildSlashCommandResponseAsync(slashResult, turn, ct);
            slashResponse = await PersistAssistantMessageAsync(turn.Conversation, slashResponse, ct);
            return Ok(slashResponse);
        }

        var plan = ragService.ClassifyQuery(request.Prompt);
        var memoryBlock = turn.Settings.MemoryEnabled
            ? await ragService.LoadMemoryContextAsync(turn.UserId, turn.EffectiveRole, ct)
            : string.Empty;

        CopilotResponse responsePayload;
        var restrictionReply = CopilotPolicyProvider.CheckRoleRestriction(request.Prompt, turn.Policy);
        if (restrictionReply is not null)
        {
            responsePayload = CopilotPolicyProvider.BuildRestrictionResponse(restrictionReply, turn);
        }
        else
        {
            var rag = turn.Settings.RagContextEnabled
                ? await ragService.BuildRagBundleAsync(request.Prompt, turn.EffectiveRole, plan, ct)
                : CopilotPolicyProvider.BuildDisabledRagBundle();

            responsePayload = await geminiClient.GenerateStructuredResponseAsync(request, turn, plan, rag, ragService, memoryBlock, ct);
            if (turn.IsFirstTurn && !string.IsNullOrWhiteSpace(responsePayload.ConversationTitle))
            {
                turn.Conversation.Rename(responsePayload.ConversationTitle);
            }
            responsePayload = responsePayload with
            {
                ConversationId = turn.Conversation.ConversationId,
                ConversationTitle = turn.Conversation.Title,
                RoleScope = turn.Policy.ScopeLabel,
                SuggestedFollowUps = turn.Settings.AutoFollowUps ? responsePayload.SuggestedFollowUps : []
            };
        }

        responsePayload = await PersistAssistantMessageAsync(turn.Conversation, responsePayload, ct);
        return Ok(responsePayload);
    }

    /// <summary>
    /// Streams Scopilot responses over Server-Sent Events (SSE).
    /// Conversational read turns stream live plain-Markdown tokens directly from Gemini
    /// <c>streamGenerateContent?alt=sse</c> (<c>streamMode: "live"</c>); structured turns
    /// (charts/tables/slides/actions) execute the structured JSON call and replay the finalized
    /// reply in chunks (<c>streamMode: "structured"</c>). Slash commands, role restrictions,
    /// and unavailable-model fallbacks emit <c>streamMode: "deterministic"</c>.
    /// </summary>
    [HttpPost("stream")]
    [EnableRateLimiting("ai-extract")]
    public async Task Stream([FromBody] CopilotRequest request, CancellationToken ct)
    {
        var (turn, errorResult) = await ValidateAndPrepareTurnAsync(request, ct);
        if (errorResult is not null)
        {
            await errorResult.ExecuteResultAsync(ControllerContext);
            return;
        }

        Response.StatusCode = StatusCodes.Status200OK;
        Response.ContentType = "text/event-stream; charset=utf-8";
        Response.Headers.CacheControl = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no";
        await Response.Body.FlushAsync(ct);

        async Task WriteSseAsync(object payload)
        {
            var json = JsonSerializer.Serialize(payload, CopilotPolicyProvider.CamelJsonOptions);
            await Response.WriteAsync($"data: {json}\n\n", ct);
            await Response.Body.FlushAsync(ct);
        }

        try
        {
            var slashResult = CopilotTools.TryParseSlashCommand(
                request.Prompt,
                turn!.EffectiveRole,
                turn.CanProposeWrites,
                turn.Settings.MemoryEnabled);
            if (slashResult is not null)
            {
                const string streamMode = "deterministic";
                await WriteSseAsync(new
                {
                    type = "meta",
                    conversationId = turn.Conversation.ConversationId,
                    conversationTitle = turn.Conversation.Title,
                    streamMode
                });
                var slashResponse = await BuildSlashCommandResponseAsync(slashResult, turn, ct);
                await CopilotGeminiClient.WriteChunkedDeltasAsync(slashResponse.Reply, WriteSseAsync);
                slashResponse = await PersistAssistantMessageAsync(turn.Conversation, slashResponse, ct);
                await WriteSseAsync(new { type = "done", streamMode, response = slashResponse });
                return;
            }

            var restrictionReply = CopilotPolicyProvider.CheckRoleRestriction(request.Prompt, turn.Policy);
            if (restrictionReply is not null)
            {
                const string streamMode = "deterministic";
                await WriteSseAsync(new
                {
                    type = "meta",
                    conversationId = turn.Conversation.ConversationId,
                    conversationTitle = turn.Conversation.Title,
                    streamMode
                });
                await CopilotGeminiClient.WriteChunkedDeltasAsync(restrictionReply, WriteSseAsync);
                var restricted = CopilotPolicyProvider.BuildRestrictionResponse(restrictionReply, turn);
                restricted = await PersistAssistantMessageAsync(turn.Conversation, restricted, ct);
                await WriteSseAsync(new { type = "done", streamMode, response = restricted });
                return;
            }

            var plan = ragService.ClassifyQuery(request.Prompt);
            var needsStructured =
                plan.WantsChart ||
                plan.WantsTable ||
                plan.WantsSlides ||
                (turn.CanProposeWrites && (plan.WantsAction || CopilotPolicyProvider.LooksLikePendingActionFollowUp(request.Prompt, turn.PriorMessages)));

            await WriteSseAsync(new
            {
                type = "meta",
                conversationId = turn.Conversation.ConversationId,
                conversationTitle = turn.Conversation.Title,
                streamMode = needsStructured ? "structured" : "live"
            });

            var memoryBlock = turn.Settings.MemoryEnabled
                ? await ragService.LoadMemoryContextAsync(turn.UserId, turn.EffectiveRole, ct)
                : string.Empty;
            var rag = turn.Settings.RagContextEnabled
                ? await ragService.BuildRagBundleAsync(request.Prompt, turn.EffectiveRole, plan, ct)
                : CopilotPolicyProvider.BuildDisabledRagBundle();

            CopilotResponse finalResponse;
            string doneStreamMode;
            if (needsStructured)
            {
                finalResponse = await geminiClient.GenerateStructuredResponseAsync(request, turn, plan, rag, ragService, memoryBlock, ct);
                if (turn.IsFirstTurn && !string.IsNullOrWhiteSpace(finalResponse.ConversationTitle))
                {
                    turn.Conversation.Rename(finalResponse.ConversationTitle);
                }
                finalResponse = finalResponse with
                {
                    ConversationId = turn.Conversation.ConversationId,
                    ConversationTitle = turn.Conversation.Title,
                    RoleScope = turn.Policy.ScopeLabel,
                    SuggestedFollowUps = turn.Settings.AutoFollowUps ? finalResponse.SuggestedFollowUps : []
                };
                doneStreamMode = finalResponse.UsedGemini ? "structured" : "deterministic";
                await CopilotGeminiClient.WriteChunkedDeltasAsync(finalResponse.Reply, WriteSseAsync);
            }
            else
            {
                var streamedText = await geminiClient.StreamPlainMarkdownFromGeminiAsync(request, turn, rag, memoryBlock, WriteSseAsync, ct);
                string? memorySaved = null;
                if (turn.Settings.MemoryEnabled)
                {
                    var explicitMem = CopilotPolicyProvider.TryExtractExplicitMemory(request.Prompt);
                    if (explicitMem is not null)
                    {
                        memorySaved = await ragService.SaveMemoryCandidateAsync(
                            turn.UserId,
                            turn.EffectiveRole,
                            CopilotMemory.CategoryPreference,
                            explicitMem,
                            turn.Conversation.ConversationId,
                            ct);
                    }
                }

                if (string.IsNullOrWhiteSpace(streamedText))
                {
                    finalResponse = CopilotPolicyProvider.BuildFallbackResponse(rag, turn.Policy, plan, turn.Settings, "Gemini is temporarily unavailable.");
                    finalResponse = finalResponse with
                    {
                        ConversationId = turn.Conversation.ConversationId,
                        ConversationTitle = turn.Conversation.Title,
                        RoleScope = turn.Policy.ScopeLabel,
                        MemorySaved = memorySaved
                    };
                    doneStreamMode = "deterministic";
                    await CopilotGeminiClient.WriteChunkedDeltasAsync(finalResponse.Reply, WriteSseAsync);
                }
                else
                {
                    var cleanedStreamText = streamedText.Trim();
                    CopilotActionProposalDto? salvagedProposal = null;
                    var leaked = CopilotTools.TryExtractLeakedActionTag(cleanedStreamText, turn.EffectiveRole, turn.CanProposeWrites);
                    if (leaked is not null)
                    {
                        cleanedStreamText = leaked.CleanedReply;
                        salvagedProposal = CopilotPolicyProvider.AuthorizeSalvagedProposal(leaked.ProposedAction, turn);
                    }

                    finalResponse = new CopilotResponse(
                        Reply: cleanedStreamText,
                        ReportTitle: turn.Conversation.Title,
                        UsedGemini: true,
                        Sources: (plan.AsksData && turn.Settings.RagContextEnabled) ? CopilotPolicyProvider.MapSources(rag.Sources) : [],
                        Charts: [],
                        Table: null,
                        Slides: [],
                        SuggestedFollowUps: [],
                        ConversationId: turn.Conversation.ConversationId,
                        ConversationTitle: turn.Conversation.Title,
                        RoleScope: turn.Policy.ScopeLabel,
                        ProposedAction: salvagedProposal,
                        MemorySaved: memorySaved,
                        ProposedActions: salvagedProposal is not null ? [salvagedProposal] : null);
                    doneStreamMode = "live";
                }
            }

            finalResponse = await PersistAssistantMessageAsync(turn.Conversation, finalResponse, ct);
            await WriteSseAsync(new { type = "done", streamMode = doneStreamMode, response = finalResponse });
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            logger.LogDebug("Scopilot SSE stream cancelled by client.");
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Scopilot SSE stream encountered an error.");
            try
            {
                await WriteSseAsync(new { type = "error", error = "Scopilot encountered an error while streaming the response." });
            }
            catch
            {
                // Client disconnected while writing error event.
            }
        }
    }

    private async Task<(CopilotPolicyProvider.PreparedTurn? Turn, ActionResult? Error)> ValidateAndPrepareTurnAsync(
        CopilotRequest request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return (null, Unauthorized());
        }

        if (string.IsNullOrWhiteSpace(request.Prompt))
        {
            return (null, BadRequest(new { error = "Prompt is required." }));
        }

        if (request.Prompt.Length > MaxPromptLength)
        {
            return (null, BadRequest(new { error = $"Prompt must be {MaxPromptLength} characters or fewer." }));
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentBase64) &&
            request.AttachmentBase64.Length > MaxAttachmentBase64Length)
        {
            return (null, BadRequest(new { error = "Uploaded attachment exceeds the 10 MB limit." }));
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentText) &&
            request.AttachmentText.Length > MaxAttachmentTextLength)
        {
            return (null, BadRequest(new { error = "Uploaded text attachment exceeds the 30,000 character limit." }));
        }

        if (!string.IsNullOrWhiteSpace(request.AttachmentBase64) &&
            (string.IsNullOrWhiteSpace(request.AttachmentMimeType) ||
             !AllowedBinaryMimes.Contains(request.AttachmentMimeType.Trim())))
        {
            return (null, BadRequest(new { error = "Unsupported binary attachment type. Allowed: PDF, PNG, JPEG, WEBP." }));
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = CopilotPolicyProvider.ResolveEffectiveRole(actualRole, request.ScopeRole);
        if (effectiveRole is null)
        {
            return (null, StatusCode(StatusCodes.Status403Forbidden, new
            {
                error = $"Role '{actualRole}' is not permitted to switch to the '{request.ScopeRole}' scope."
            }));
        }

        var settings = CopilotPolicyProvider.ResolveSettings(request.Settings);
        var policy = CopilotPolicyProvider.GetRolePolicy(effectiveRole);
        IReadOnlyList<string> allowedWriteActions = settings.WriteAccessEnabled
            ? CopilotActionCatalog.GetAllowedActionsForRole(effectiveRole)
                .Intersect(CopilotActionCatalog.GetAllowedActionsForRole(actualRole), StringComparer.OrdinalIgnoreCase)
                .OrderBy(a => a, StringComparer.Ordinal)
                .ToList()
            : [];
        if (string.Equals(effectiveRole, UserRoles.Patient, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(actualRole, UserRoles.Patient, StringComparison.OrdinalIgnoreCase))
        {
            allowedWriteActions = allowedWriteActions
                .Where(a => string.Equals(a, "export.bulk", StringComparison.OrdinalIgnoreCase))
                .ToList();
        }
        var canProposeWrites = allowedWriteActions.Count > 0;

        CopilotConversation conversation;
        var priorMessages = new List<CopilotMessage>();
        var isFirstTurn = true;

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
                return (null, NotFound(new { error = "Conversation not found for your account and role." }));
            }

            conversation = existing;
            var hasExistingMessages = await readDb.CopilotMessages
                .AnyAsync(m => m.ConversationId == conversation.ConversationId, ct);
            isFirstTurn = !hasExistingMessages;

            if (settings.HistoryTurns > 0 && hasExistingMessages)
            {
                priorMessages = await readDb.CopilotMessages
                    .Where(m => m.ConversationId == conversation.ConversationId)
                    .OrderByDescending(m => m.CreatedAt)
                    .Take(settings.HistoryTurns)
                    .OrderBy(m => m.CreatedAt)
                    .ToListAsync(ct);
            }

            if (isFirstTurn && conversation.Title == "New conversation")
            {
                conversation.Rename(CopilotPolicyProvider.DeriveConversationTitle(request.Prompt));
            }
        }
        else
        {
            conversation = CopilotConversation.Create(
                userId,
                actualRole,
                CopilotPolicyProvider.DeriveConversationTitle(request.Prompt),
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

        return (new CopilotPolicyProvider.PreparedTurn(
            userId,
            actualRole,
            effectiveRole,
            policy,
            settings,
            canProposeWrites,
            allowedWriteActions,
            conversation,
            isFirstTurn,
            priorMessages,
            userMessage), null);
    }

    private async Task<CopilotResponse> PersistAssistantMessageAsync(
        CopilotConversation conversation,
        CopilotResponse responsePayload,
        CancellationToken ct)
    {
        var payloadJson = JsonSerializer.Serialize(responsePayload, CopilotPolicyProvider.CamelJsonOptions);
        var assistantMessage = CopilotMessage.Create(
            conversation.ConversationId,
            "assistant",
            responsePayload.Reply,
            payloadJson: payloadJson);

        writeDb.CopilotMessages.Add(assistantMessage);
        conversation.Touch();
        await writeDb.SaveChangesAsync(ct);

        return responsePayload with { MessageId = assistantMessage.MessageId };
    }

    private async Task<CopilotResponse> BuildSlashCommandResponseAsync(
        CopilotTools.SlashCommandResult slash,
        CopilotPolicyProvider.PreparedTurn turn,
        CancellationToken ct)
    {
        CopilotActionProposalDto? authorized = null;
        if (slash.ProposedAction is not null)
        {
            authorized = CopilotPolicyProvider.AuthorizeSalvagedProposal(slash.ProposedAction, turn);
        }

        string? memorySaved = null;
        if (!string.IsNullOrWhiteSpace(slash.MemoryContent))
        {
            memorySaved = await ragService.SaveMemoryCandidateAsync(
                turn.UserId,
                turn.EffectiveRole,
                slash.MemoryCategory,
                slash.MemoryContent,
                turn.Conversation.ConversationId,
                ct);
        }

        return new CopilotResponse(
            Reply: slash.Reply,
            ReportTitle: slash.ReportTitle,
            UsedGemini: false,
            Sources: [],
            Charts: [],
            Table: null,
            Slides: [],
            SuggestedFollowUps: [],
            ConversationId: turn.Conversation.ConversationId,
            ConversationTitle: turn.Conversation.Title,
            RoleScope: turn.Policy.ScopeLabel,
            ProposedAction: authorized,
            MemorySaved: memorySaved,
            ProposedActions: authorized is not null ? [authorized] : null);
    }

    private static DateTime AsUtc(DateTime value) =>
        value.Kind == DateTimeKind.Utc ? value : DateTime.SpecifyKind(value, DateTimeKind.Utc);
}

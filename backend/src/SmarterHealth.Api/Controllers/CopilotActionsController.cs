using System.Globalization;
using System.Text;
using System.Text.Json;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Common;
using SmarterHealth.Api.Services;
using SmarterHealth.Api.Services.Copilot;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Application.Common.Behaviors;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Controllers;

/// <summary>
/// Executes confirmed Scopilot write-action proposals through existing CQRS commands and
/// Dapper repositories, persists audit logs, and generates hashed server-side report exports.
/// </summary>
[Route("api/ai/copilot")]
[Authorize]
public sealed class CopilotActionsController(
    ISender sender,
    IApplicationReadDbContext readDb,
    IApplicationWriteDbContext writeDb,
    IHrmsEmployeeRepository hrmsEmployees,
    IHrmsLeaveRepository hrmsLeaves,
    IHrmsAttendanceRepository hrmsAttendance,
    IHrmsPayrollRepository hrmsPayroll,
    ICurrentUserService currentUser,
    ILogger<CopilotActionsController> logger) : ApiControllerBase
{
    private const int MaxExportContentLength = 500_000;
    private const int MaxBatchSteps = 20;

    private static readonly JsonSerializerOptions CamelJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    /// <summary>Request payload to confirm and execute a proposed Scopilot write action.</summary>
    public sealed record ExecuteCopilotActionRequest(
        Guid? ConversationId,
        Guid? MessageId,
        string? ScopeRole,
        CopilotActionProposalDto Proposal);

    /// <summary>Request payload to cancel a proposed Scopilot write action before execution.</summary>
    public sealed record CancelCopilotProposalRequest(
        Guid? ConversationId,
        Guid? MessageId,
        string? ScopeRole,
        CopilotActionProposalDto Proposal);

    /// <summary>Uniform outcome returned by Scopilot action execution and cancellation endpoints.</summary>
    public sealed record CopilotActionExecutionResponse(
        bool Ok,
        string Status,
        string? AuditId,
        string Message,
        object? ResultData = null,
        CopilotActionProposalDto? UpdatedProposal = null);

    /// <summary>Request payload for generating a timestamped, SHA-256 hashed server-side report download.</summary>
    public sealed record ExportCopilotReportRequest(
        string Title,
        string Content,
        string? Format = "md",
        Guid? ConversationId = null);

    /// <summary>Request payload to confirm and execute a chained batch of Scopilot proposals.</summary>
    public sealed record ExecuteCopilotBatchRequest(
        Guid? ConversationId,
        Guid? MessageId,
        string? ScopeRole,
        IReadOnlyList<CopilotActionProposalDto> Proposals);

    /// <summary>Request payload to cancel all proposals in a multi-step Scopilot batch.</summary>
    public sealed record CancelCopilotBatchRequest(
        Guid? ConversationId,
        Guid? MessageId,
        string? ScopeRole,
        IReadOnlyList<CopilotActionProposalDto> Proposals);

    /// <summary>Request payload for exporting a full role-scoped SQL dataset to CSV or JSON.</summary>
    public sealed record ExportBulkRequest(
        string Dataset,
        string? Format = "csv",
        Guid? ConversationId = null);

    private CopilotActionExecutor CreateActionExecutor() =>
        new(sender, readDb, hrmsEmployees, hrmsLeaves, hrmsAttendance, hrmsPayroll);

    private CopilotBulkExportService CreateBulkExportService() =>
        new(readDb, hrmsEmployees, hrmsLeaves, hrmsAttendance, hrmsPayroll, currentUser);

    private CopilotProposalStateService CreateProposalStateService() =>
        new(readDb, writeDb, logger);

    /// <summary>Re-validates RBAC/scope and executes a confirmed write-action proposal, always writing an audit record.</summary>
    [HttpPost("execute")]
    public async Task<ActionResult<CopilotActionExecutionResponse>> Execute(
        [FromBody] ExecuteCopilotActionRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (request?.Proposal is null)
        {
            return BadRequest(new CopilotActionExecutionResponse(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                AuditId: null,
                Message: "Action proposal payload is required."));
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = ResolveEffectiveRole(actualRole, request.ScopeRole);

        if (effectiveRole is null)
        {
            var redactedEsc = CopilotActionCatalog.RedactSensitiveFields(request.Proposal);
            var deniedAudit = CopilotActionAudit.Create(
                userId: userId,
                userRole: actualRole,
                effectiveRole: Truncate(request.ScopeRole?.Trim() ?? actualRole, 50),
                actionType: Truncate(redactedEsc.ActionType ?? "unknown", 80),
                summary: Truncate($"Denied scope escalation attempt for {redactedEsc.ActionType}", 400),
                payloadJson: JsonSerializer.Serialize(redactedEsc, CamelJsonOptions),
                conversationId: request.ConversationId,
                messageId: request.MessageId,
                targetId: TruncateOrNull(redactedEsc.TargetId, 120));
            deniedAudit.MarkFailed(Truncate($"Role '{actualRole}' cannot execute actions under scope '{request.ScopeRole}'.", 1000));
            writeDb.CopilotActionAudits.Add(deniedAudit);
            await writeDb.SaveChangesAsync(ct);

            return StatusCode(StatusCodes.Status403Forbidden, new CopilotActionExecutionResponse(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                AuditId: deniedAudit.AuditId.ToString(),
                Message: $"Role '{actualRole}' is not permitted to act under the '{request.ScopeRole}' scope."));
        }

        // Anti-spoofing: re-sanitize and strictly enforce the intersection of JWT actualRole and preview effectiveRole
        var isAllowedForActualRole = CopilotActionCatalog.IsAllowed(request.Proposal.ActionType, actualRole);
        var sanitized = isAllowedForActualRole
            ? CopilotActionCatalog.SanitizeProposal(request.Proposal, effectiveRole)
            : null;
        if (sanitized is not null && sanitized.ActionType == CopilotActionCatalog.ExportBulk)
        {
            var dataset = sanitized.Parameters.GetValueOrDefault("dataset");
            if (!CopilotActionCatalog.IsBulkDatasetAllowed(dataset, actualRole))
            {
                sanitized = null;
            }
        }
        if (sanitized is null)
        {
            var rawAction = Truncate(request.Proposal.ActionType ?? "unknown", 80);
            var reason = !isAllowedForActualRole
                ? $"JWT role '{actualRole}' is not permitted to execute action '{rawAction}'."
                : $"Action '{rawAction}' is not permitted for the '{effectiveRole}' role.";
            var redactedDenied = CopilotActionCatalog.RedactSensitiveFields(request.Proposal);
            var deniedAudit = CopilotActionAudit.Create(
                userId: userId,
                userRole: actualRole,
                effectiveRole: Truncate(effectiveRole, 50),
                actionType: rawAction,
                summary: Truncate($"Unauthorized or unsupported action '{rawAction}'", 400),
                payloadJson: JsonSerializer.Serialize(redactedDenied, CamelJsonOptions),
                conversationId: request.ConversationId,
                messageId: request.MessageId,
                targetId: TruncateOrNull(redactedDenied.TargetId, 120));
            deniedAudit.MarkFailed(Truncate(reason, 1000));
            writeDb.CopilotActionAudits.Add(deniedAudit);
            await writeDb.SaveChangesAsync(ct);

            return StatusCode(StatusCodes.Status403Forbidden, new CopilotActionExecutionResponse(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                AuditId: deniedAudit.AuditId.ToString(),
                Message: reason));
        }

        var proposalState = CreateProposalStateService();

        // Double-submit guard: block re-execution if the persisted proposal is already Executed or Cancelled
        if (request.MessageId.HasValue)
        {
            var existingState = await proposalState.GetPersistedProposalStateAsync(
                userId, actualRole, request.ConversationId, request.MessageId.Value, ct);
            if (existingState is not null &&
                (string.Equals(existingState.Status, CopilotActionAudit.StatusExecuted, StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(existingState.Status, CopilotActionAudit.StatusCancelled, StringComparison.OrdinalIgnoreCase)))
            {
                return StatusCode(StatusCodes.Status409Conflict, new CopilotActionExecutionResponse(
                    Ok: false,
                    Status: existingState.Status,
                    AuditId: existingState.AuditId,
                    Message: $"This action proposal has already been {existingState.Status.ToLowerInvariant()} and cannot be executed again."));
            }
        }

        var redactedForAudit = CopilotActionCatalog.RedactSensitiveFields(sanitized);
        var audit = CopilotActionAudit.Create(
            userId: userId,
            userRole: actualRole,
            effectiveRole: Truncate(effectiveRole, 50),
            actionType: Truncate(sanitized.ActionType, 80),
            summary: Truncate(sanitized.Summary, 400),
            payloadJson: JsonSerializer.Serialize(redactedForAudit, CamelJsonOptions),
            conversationId: request.ConversationId,
            messageId: request.MessageId,
            targetId: TruncateOrNull(sanitized.TargetId, 120));

        var executor = CreateActionExecutor();
        CopilotActionExecutor.ExecutionOutcome outcome;
        try
        {
            outcome = await executor.DispatchActionAsync(
                sanitized,
                actualRole,
                effectiveRole,
                HttpContext.Connection.RemoteIpAddress?.ToString(),
                ct);
        }
        catch (ValidationException vex)
        {
            var details = string.Join("; ", vex.Errors.SelectMany(kvp => kvp.Value).Distinct());
            outcome = new CopilotActionExecutor.ExecutionOutcome(
                Success: false,
                Message: string.IsNullOrWhiteSpace(details) ? "Validation failed." : details);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Scopilot action execution failed for {ActionType} (AuditId {AuditId}).",
                sanitized.ActionType, audit.AuditId);
            outcome = new CopilotActionExecutor.ExecutionOutcome(
                Success: false,
                Message: "An unexpected error occurred while executing the action.");
        }

        if (outcome.Success)
        {
            var resultJson = outcome.ResultData is null
                ? null
                : JsonSerializer.Serialize(outcome.ResultData, CamelJsonOptions);
            audit.MarkExecuted(resultJson);
        }
        else
        {
            audit.MarkFailed(Truncate(outcome.Message, 1000));
        }

        writeDb.CopilotActionAudits.Add(audit);
        await writeDb.SaveChangesAsync(ct);

        var updatedProposal = redactedForAudit with
        {
            TargetId = outcome.ResolvedTargetId ?? redactedForAudit.TargetId,
            Status = audit.Status,
            AuditId = audit.AuditId.ToString(),
            ResultMessage = outcome.Message,
            ResolvedAt = CopilotBulkExportService.AsUtc(audit.ResolvedAt)
        };

        if (request.MessageId.HasValue)
        {
            await proposalState.UpdateMessageProposalAsync(
                userId,
                actualRole,
                request.ConversationId,
                request.MessageId.Value,
                updatedProposal,
                ct);
        }

        return Ok(new CopilotActionExecutionResponse(
            Ok: outcome.Success,
            Status: audit.Status,
            AuditId: audit.AuditId.ToString(),
            Message: outcome.Message,
            ResultData: outcome.ResultData,
            UpdatedProposal: updatedProposal));
    }

    /// <summary>Cancels a proposed write action, records a Cancelled audit entry, and updates the persisted message payload.</summary>
    [HttpPost("proposals/cancel")]
    public async Task<ActionResult<CopilotActionExecutionResponse>> CancelProposal(
        [FromBody] CancelCopilotProposalRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (request?.Proposal is null)
        {
            return BadRequest(new CopilotActionExecutionResponse(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                AuditId: null,
                Message: "Action proposal payload is required."));
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = ResolveEffectiveRole(actualRole, request.ScopeRole) ?? actualRole;
        var proposalState = CreateProposalStateService();

        // Prevent cancelling an already executed or cancelled proposal
        if (request.MessageId.HasValue)
        {
            var existingState = await proposalState.GetPersistedProposalStateAsync(
                userId, actualRole, request.ConversationId, request.MessageId.Value, ct);
            if (existingState is not null &&
                (string.Equals(existingState.Status, CopilotActionAudit.StatusExecuted, StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(existingState.Status, CopilotActionAudit.StatusCancelled, StringComparison.OrdinalIgnoreCase)))
            {
                return StatusCode(StatusCodes.Status409Conflict, new CopilotActionExecutionResponse(
                    Ok: false,
                    Status: existingState.Status,
                    AuditId: existingState.AuditId,
                    Message: $"This action proposal has already been {existingState.Status.ToLowerInvariant()}."));
            }
        }

        var sanitized = CopilotActionCatalog.RedactSensitiveFields(
            CopilotActionCatalog.SanitizeProposal(request.Proposal, effectiveRole) ?? request.Proposal);

        var audit = CopilotActionAudit.Create(
            userId: userId,
            userRole: actualRole,
            effectiveRole: Truncate(effectiveRole, 50),
            actionType: Truncate(sanitized.ActionType ?? "unknown", 80),
            summary: Truncate(sanitized.Summary ?? "Cancelled Scopilot proposal", 400),
            payloadJson: JsonSerializer.Serialize(sanitized, CamelJsonOptions),
            conversationId: request.ConversationId,
            messageId: request.MessageId,
            targetId: TruncateOrNull(sanitized.TargetId, 120));
        audit.MarkCancelled();

        writeDb.CopilotActionAudits.Add(audit);
        await writeDb.SaveChangesAsync(ct);

        const string cancelMessage = "Action cancelled before execution.";
        var updatedProposal = sanitized with
        {
            Status = CopilotActionAudit.StatusCancelled,
            AuditId = audit.AuditId.ToString(),
            ResultMessage = cancelMessage,
            ResolvedAt = CopilotBulkExportService.AsUtc(audit.ResolvedAt)
        };

        if (request.MessageId.HasValue)
        {
            await proposalState.UpdateMessageProposalAsync(
                userId,
                actualRole,
                request.ConversationId,
                request.MessageId.Value,
                updatedProposal,
                ct);
        }

        return Ok(new CopilotActionExecutionResponse(
            Ok: true,
            Status: CopilotActionAudit.StatusCancelled,
            AuditId: audit.AuditId.ToString(),
            Message: cancelMessage,
            UpdatedProposal: updatedProposal));
    }

    /// <summary>Returns recent Scopilot action audit records. Administrators see all records; others see only their own.</summary>
    [HttpGet("audit")]
    public async Task<ActionResult<IReadOnlyList<CopilotActionAuditDto>>> GetAudit(
        [FromQuery] int limit = 50,
        CancellationToken ct = default)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var clampedLimit = Math.Clamp(limit, 1, 200);

        IQueryable<CopilotActionAudit> query = readDb.CopilotActionAudits;
        if (!string.Equals(actualRole, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            query = query.Where(a => a.UserId == userId);
        }

        var rows = await query
            .OrderByDescending(a => a.CreatedAt)
            .Take(clampedLimit)
            .ToListAsync(ct);

        var entries = rows
            .Select(a => new CopilotActionAuditDto(
                a.AuditId,
                a.UserRole,
                a.EffectiveRole,
                a.ConversationId,
                a.ActionType,
                a.TargetId,
                a.Summary,
                a.Status,
                a.ResultJson,
                a.ErrorMessage,
                CopilotBulkExportService.AsUtc(a.CreatedAt),
                CopilotBulkExportService.AsUtc(a.ResolvedAt)))
            .ToList();

        return Ok(entries);
    }

    /// <summary>Generates a timestamped Markdown or JSON report download with SHA-256 integrity hash and logs an audit entry.</summary>
    [HttpPost("export-report")]
    public async Task<IActionResult> ExportReport(
        [FromBody] ExportCopilotReportRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (request is null || string.IsNullOrWhiteSpace(request.Content))
        {
            return BadRequest(new { error = "Report content is required." });
        }

        if (request.Content.Length > MaxExportContentLength)
        {
            return BadRequest(new { error = $"Report content exceeds the {MaxExportContentLength:N0} character limit." });
        }

        var format = string.Equals(request.Format?.Trim(), "json", StringComparison.OrdinalIgnoreCase)
            ? "json"
            : "md";

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var title = string.IsNullOrWhiteSpace(request.Title) ? "Scopilot Report" : Truncate(request.Title.Trim(), 120);
        var nowUtc = DateTime.UtcNow;
        var timestamp = nowUtc.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
        var slug = CopilotBulkExportService.BuildFileSlug(title);
        var contentHash = CopilotBulkExportService.ComputeSha256Hex(Encoding.UTF8.GetBytes(request.Content));

        byte[] fileBytes;
        string contentType;
        string fileName;

        if (format == "json")
        {
            var payload = new
            {
                title,
                exportedAtUtc = nowUtc.ToString("O", CultureInfo.InvariantCulture),
                role = actualRole,
                conversationId = request.ConversationId,
                contentSha256 = contentHash,
                content = request.Content
            };
            fileBytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
                WriteIndented = true
            }));
            contentType = "application/json; charset=utf-8";
            fileName = $"{slug}-{timestamp}.json";
        }
        else
        {
            var sb = new StringBuilder();
            sb.AppendLine("---");
            sb.AppendLine($"title: \"{title.Replace("\"", "\\\"")}\"");
            sb.AppendLine($"exportedAtUtc: \"{nowUtc:O}\"");
            sb.AppendLine($"role: \"{actualRole}\"");
            sb.AppendLine($"contentSha256: \"{contentHash}\"");
            sb.AppendLine("---");
            sb.AppendLine();
            sb.AppendLine($"# {title}");
            sb.AppendLine();
            sb.AppendLine(request.Content.TrimEnd());
            sb.AppendLine();
            fileBytes = Encoding.UTF8.GetBytes(sb.ToString());
            contentType = "text/markdown; charset=utf-8";
            fileName = $"{slug}-{timestamp}.md";
        }

        var fileHash = CopilotBulkExportService.ComputeSha256Hex(fileBytes);
        var audit = CopilotActionAudit.Create(
            userId: userId,
            userRole: actualRole,
            effectiveRole: Truncate(actualRole, 50),
            actionType: CopilotActionCatalog.ReportExport,
            summary: Truncate($"Exported {format.ToUpperInvariant()} report: {title}", 400),
            payloadJson: JsonSerializer.Serialize(new { title, format, bytes = fileBytes.Length }, CamelJsonOptions),
            conversationId: request.ConversationId,
            targetId: TruncateOrNull(fileName, 120));
        audit.MarkExecuted(JsonSerializer.Serialize(new { fileName, format, sha256 = fileHash, bytes = fileBytes.Length }, CamelJsonOptions));

        writeDb.CopilotActionAudits.Add(audit);
        await writeDb.SaveChangesAsync(ct);

        Response.Headers["X-Content-SHA256"] = fileHash;
        Response.Headers["X-Report-Audit-Id"] = audit.AuditId.ToString();
        return File(fileBytes, contentType, fileName);
    }

    /// <summary>
    /// Re-validates RBAC for every step in a multi-step batch, executes sequentially with
    /// <c>$step[N].&lt;key&gt;</c> placeholder resolution, and persists audit records for each executed/failed step.
    /// </summary>
    [HttpPost("execute-batch")]
    public async Task<ActionResult<CopilotActionBatchResultDto>> ExecuteBatch(
        [FromBody] ExecuteCopilotBatchRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (request?.Proposals is null || request.Proposals.Count == 0)
        {
            return BadRequest(new CopilotActionBatchResultDto(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                CompletedCount: 0,
                TotalCount: 0,
                Message: "At least one proposal is required.",
                UpdatedProposals: []));
        }

        if (request.Proposals.Count > MaxBatchSteps)
        {
            return BadRequest(new CopilotActionBatchResultDto(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                CompletedCount: 0,
                TotalCount: request.Proposals.Count,
                Message: $"A batch may contain at most {MaxBatchSteps} steps.",
                UpdatedProposals: []));
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = ResolveEffectiveRole(actualRole, request.ScopeRole);
        if (effectiveRole is null)
        {
            var deniedAudit = CopilotActionAudit.Create(
                userId: userId,
                userRole: actualRole,
                effectiveRole: Truncate(request.ScopeRole?.Trim() ?? actualRole, 50),
                actionType: "batch.execute",
                summary: Truncate($"Denied batch scope escalation attempt ({request.Proposals.Count} steps)", 400),
                payloadJson: JsonSerializer.Serialize(new { count = request.Proposals.Count }, CamelJsonOptions),
                conversationId: request.ConversationId,
                messageId: request.MessageId);
            deniedAudit.MarkFailed(Truncate($"Role '{actualRole}' cannot execute actions under scope '{request.ScopeRole}'.", 1000));
            writeDb.CopilotActionAudits.Add(deniedAudit);
            await writeDb.SaveChangesAsync(ct);

            return StatusCode(StatusCodes.Status403Forbidden, new CopilotActionBatchResultDto(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                CompletedCount: 0,
                TotalCount: request.Proposals.Count,
                Message: $"Role '{actualRole}' is not permitted to act under the '{request.ScopeRole}' scope.",
                UpdatedProposals: []));
        }

        // Pre-validate RBAC intersection on EVERY step before running step 0
        var sanitizedSteps = new List<CopilotActionProposalDto>(request.Proposals.Count);
        for (var i = 0; i < request.Proposals.Count; i++)
        {
            var rawStep = request.Proposals[i];
            var allowedForActual = CopilotActionCatalog.IsAllowed(rawStep?.ActionType, actualRole);
            var sanitized = allowedForActual
                ? CopilotActionCatalog.SanitizeProposal(rawStep, effectiveRole)
                : null;

            if (sanitized is not null && sanitized.ActionType == CopilotActionCatalog.ExportBulk)
            {
                var dataset = sanitized.Parameters.GetValueOrDefault("dataset");
                if (!CopilotActionCatalog.IsBulkDatasetAllowed(dataset, actualRole))
                {
                    sanitized = null;
                }
            }

            if (sanitized is null)
            {
                var rawAction = Truncate(rawStep?.ActionType ?? "unknown", 80);
                var reason = $"Batch rejected: step {i + 1} ('{rawAction}') is not permitted for role '{actualRole}' (scope '{effectiveRole}').";
                var deniedAudit = CopilotActionAudit.Create(
                    userId: userId,
                    userRole: actualRole,
                    effectiveRole: Truncate(effectiveRole, 50),
                    actionType: rawAction,
                    summary: Truncate($"Denied batch step {i + 1}: {rawAction}", 400),
                    payloadJson: JsonSerializer.Serialize<object>(
                        rawStep is null ? new { step = i + 1 } : CopilotActionCatalog.RedactSensitiveFields(rawStep),
                        CamelJsonOptions),
                    conversationId: request.ConversationId,
                    messageId: request.MessageId,
                    targetId: TruncateOrNull(rawStep?.TargetId, 120));
                deniedAudit.MarkFailed(Truncate(reason, 1000));
                writeDb.CopilotActionAudits.Add(deniedAudit);
                await writeDb.SaveChangesAsync(ct);

                return StatusCode(StatusCodes.Status403Forbidden, new CopilotActionBatchResultDto(
                    Ok: false,
                    Status: CopilotActionAudit.StatusFailed,
                    CompletedCount: 0,
                    TotalCount: request.Proposals.Count,
                    Message: reason,
                    UpdatedProposals: []));
            }

            sanitizedSteps.Add(sanitized);
        }

        var proposalState = CreateProposalStateService();

        // Double-submit guard on persisted batch state
        if (request.MessageId.HasValue)
        {
            var existingState = await proposalState.GetPersistedBatchStateAsync(
                userId, actualRole, request.ConversationId, request.MessageId.Value, ct);
            if (existingState is not null)
            {
                return StatusCode(StatusCodes.Status409Conflict, new CopilotActionBatchResultDto(
                    Ok: false,
                    Status: existingState.Status,
                    CompletedCount: 0,
                    TotalCount: sanitizedSteps.Count,
                    Message: $"This batch has already been {existingState.Status.ToLowerInvariant()} and cannot be executed again.",
                    UpdatedProposals: []));
            }
        }

        var executor = CreateActionExecutor();
        var clientIp = HttpContext.Connection.RemoteIpAddress?.ToString();
        var stepOutputs = new List<IReadOnlyDictionary<string, string>>(sanitizedSteps.Count);
        var updatedProposals = new List<CopilotActionProposalDto>(sanitizedSteps.Count);
        var completedCount = 0;
        var failedAtIndex = -1;
        string? failureMessage = null;

        for (var i = 0; i < sanitizedSteps.Count; i++)
        {
            var step = sanitizedSteps[i];
            if (failedAtIndex >= 0)
            {
                var redactedSkipped = CopilotActionCatalog.RedactSensitiveFields(step);
                updatedProposals.Add(redactedSkipped with
                {
                    Status = "Skipped",
                    ResultMessage = $"Skipped because step {failedAtIndex + 1} failed."
                });
                stepOutputs.Add(new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase));
                continue;
            }

            var resolved = CopilotProposalStateService.ResolveStepPlaceholders(step, stepOutputs);
            var redactedResolved = CopilotActionCatalog.RedactSensitiveFields(resolved);
            var audit = CopilotActionAudit.Create(
                userId: userId,
                userRole: actualRole,
                effectiveRole: Truncate(effectiveRole, 50),
                actionType: Truncate(resolved.ActionType, 80),
                summary: Truncate($"[Step {i + 1}/{sanitizedSteps.Count}] {resolved.Summary}", 400),
                payloadJson: JsonSerializer.Serialize(redactedResolved, CamelJsonOptions),
                conversationId: request.ConversationId,
                messageId: request.MessageId,
                targetId: TruncateOrNull(resolved.TargetId, 120));

            CopilotActionExecutor.ExecutionOutcome outcome;
            try
            {
                outcome = await executor.DispatchActionAsync(resolved, actualRole, effectiveRole, clientIp, ct);
            }
            catch (ValidationException vex)
            {
                var details = string.Join("; ", vex.Errors.SelectMany(kvp => kvp.Value).Distinct());
                outcome = new CopilotActionExecutor.ExecutionOutcome(false, string.IsNullOrWhiteSpace(details) ? "Validation failed." : details);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Scopilot batch step {StepIndex} ({ActionType}) failed (AuditId {AuditId}).",
                    i + 1, resolved.ActionType, audit.AuditId);
                outcome = new CopilotActionExecutor.ExecutionOutcome(false, "An unexpected error occurred while executing this step.");
            }

            if (outcome.Success)
            {
                var resultJson = outcome.ResultData is null
                    ? null
                    : JsonSerializer.Serialize(outcome.ResultData, CamelJsonOptions);
                audit.MarkExecuted(resultJson);
                completedCount++;
                stepOutputs.Add(outcome.Outputs ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase));
            }
            else
            {
                audit.MarkFailed(Truncate(outcome.Message, 1000));
                failedAtIndex = i;
                failureMessage = outcome.Message;
                stepOutputs.Add(new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase));
            }

            writeDb.CopilotActionAudits.Add(audit);
            await writeDb.SaveChangesAsync(ct);

            updatedProposals.Add(redactedResolved with
            {
                TargetId = outcome.ResolvedTargetId ?? redactedResolved.TargetId,
                Status = audit.Status,
                AuditId = audit.AuditId.ToString(),
                ResultMessage = outcome.Message,
                ResolvedAt = CopilotBulkExportService.AsUtc(audit.ResolvedAt)
            });
        }

        var allOk = failedAtIndex < 0;
        var batchStatus = allOk ? CopilotActionAudit.StatusExecuted : CopilotActionAudit.StatusFailed;
        var summaryMessage = allOk
            ? $"Completed {completedCount} of {updatedProposals.Count} steps."
            : $"Stopped at step {failedAtIndex + 1} ({completedCount} of {updatedProposals.Count} completed): {failureMessage}";

        if (request.MessageId.HasValue)
        {
            await proposalState.UpdateMessageProposalsAsync(
                userId, actualRole, request.ConversationId, request.MessageId.Value, updatedProposals, ct);
        }

        return Ok(new CopilotActionBatchResultDto(
            Ok: allOk,
            Status: batchStatus,
            CompletedCount: completedCount,
            TotalCount: updatedProposals.Count,
            Message: summaryMessage,
            UpdatedProposals: updatedProposals));
    }

    /// <summary>Cancels all steps in a multi-step Scopilot proposal batch and logs Cancelled audit entries.</summary>
    [HttpPost("proposals/cancel-batch")]
    public async Task<ActionResult<CopilotActionBatchResultDto>> CancelBatch(
        [FromBody] CancelCopilotBatchRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        if (request?.Proposals is null || request.Proposals.Count == 0)
        {
            return BadRequest(new CopilotActionBatchResultDto(
                Ok: false,
                Status: CopilotActionAudit.StatusFailed,
                CompletedCount: 0,
                TotalCount: 0,
                Message: "At least one proposal is required.",
                UpdatedProposals: []));
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        var effectiveRole = ResolveEffectiveRole(actualRole, request.ScopeRole) ?? actualRole;
        var proposalState = CreateProposalStateService();

        if (request.MessageId.HasValue)
        {
            var existingState = await proposalState.GetPersistedBatchStateAsync(
                userId, actualRole, request.ConversationId, request.MessageId.Value, ct);
            if (existingState is not null)
            {
                return StatusCode(StatusCodes.Status409Conflict, new CopilotActionBatchResultDto(
                    Ok: false,
                    Status: existingState.Status,
                    CompletedCount: 0,
                    TotalCount: request.Proposals.Count,
                    Message: $"This batch has already been {existingState.Status.ToLowerInvariant()}.",
                    UpdatedProposals: []));
            }
        }

        var updatedProposals = new List<CopilotActionProposalDto>(request.Proposals.Count);
        const string cancelMessage = "Cancelled before execution.";

        for (var i = 0; i < Math.Min(request.Proposals.Count, MaxBatchSteps); i++)
        {
            var rawStep = request.Proposals[i];
            var sanitized = CopilotActionCatalog.RedactSensitiveFields(
                CopilotActionCatalog.SanitizeProposal(rawStep, effectiveRole) ?? rawStep);

            var audit = CopilotActionAudit.Create(
                userId: userId,
                userRole: actualRole,
                effectiveRole: Truncate(effectiveRole, 50),
                actionType: Truncate(sanitized.ActionType ?? "unknown", 80),
                summary: Truncate($"[Step {i + 1}] {sanitized.Summary}", 400),
                payloadJson: JsonSerializer.Serialize(sanitized, CamelJsonOptions),
                conversationId: request.ConversationId,
                messageId: request.MessageId,
                targetId: TruncateOrNull(sanitized.TargetId, 120));
            audit.MarkCancelled();
            writeDb.CopilotActionAudits.Add(audit);

            updatedProposals.Add(sanitized with
            {
                Status = CopilotActionAudit.StatusCancelled,
                AuditId = audit.AuditId.ToString(),
                ResultMessage = cancelMessage,
                ResolvedAt = CopilotBulkExportService.AsUtc(audit.ResolvedAt)
            });
        }

        await writeDb.SaveChangesAsync(ct);

        if (request.MessageId.HasValue)
        {
            await proposalState.UpdateMessageProposalsAsync(
                userId, actualRole, request.ConversationId, request.MessageId.Value, updatedProposals, ct);
        }

        return Ok(new CopilotActionBatchResultDto(
            Ok: true,
            Status: CopilotActionAudit.StatusCancelled,
            CompletedCount: 0,
            TotalCount: updatedProposals.Count,
            Message: $"Cancelled {updatedProposals.Count} proposed steps.",
            UpdatedProposals: updatedProposals));
    }

    /// <summary>
    /// Exports a full SQL dataset as CSV (with formula-injection protection) or JSON,
    /// strictly scoped to the caller's JWT role, and records an audit trail entry.
    /// </summary>
    [HttpPost("export-bulk")]
    public async Task<IActionResult> ExportBulk(
        [FromBody] ExportBulkRequest? request,
        CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Unauthorized();
        }

        var dataset = request?.Dataset?.Trim().ToLowerInvariant() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(dataset))
        {
            return BadRequest(new { error = "dataset is required." });
        }

        var userId = currentUser.UserId.Value;
        var actualRole = currentUser.Role ?? UserRoles.Patient;
        if (!CopilotActionCatalog.IsBulkDatasetAllowed(dataset, actualRole))
        {
            var deniedAudit = CopilotActionAudit.Create(
                userId: userId,
                userRole: actualRole,
                effectiveRole: Truncate(actualRole, 50),
                actionType: CopilotActionCatalog.ExportBulk,
                summary: Truncate($"Denied bulk export for dataset '{dataset}'", 400),
                payloadJson: JsonSerializer.Serialize(new { dataset, format = request?.Format ?? "csv" }, CamelJsonOptions),
                conversationId: request?.ConversationId,
                targetId: TruncateOrNull(dataset, 120));
            deniedAudit.MarkFailed(Truncate($"Role '{actualRole}' is not permitted to export dataset '{dataset}'.", 1000));
            writeDb.CopilotActionAudits.Add(deniedAudit);
            await writeDb.SaveChangesAsync(ct);

            return StatusCode(StatusCodes.Status403Forbidden, new
            {
                error = $"Role '{actualRole}' is not permitted to export dataset '{dataset}'."
            });
        }

        var bulkExport = CreateBulkExportService();
        var export = await bulkExport.BuildBulkExportAsync(dataset, request?.Format, actualRole, ct);

        var audit = CopilotActionAudit.Create(
            userId: userId,
            userRole: actualRole,
            effectiveRole: Truncate(actualRole, 50),
            actionType: CopilotActionCatalog.ExportBulk,
            summary: Truncate($"Bulk exported {export.RowCount} row(s) from '{dataset}' ({export.Format.ToUpperInvariant()})", 400),
            payloadJson: JsonSerializer.Serialize(new { dataset, format = export.Format, rowCount = export.RowCount }, CamelJsonOptions),
            conversationId: request?.ConversationId,
            targetId: TruncateOrNull(export.FileName, 120));
        audit.MarkExecuted(JsonSerializer.Serialize(
            new { fileName = export.FileName, dataset, format = export.Format, rowCount = export.RowCount, sha256 = export.Sha256Hash, bytes = export.FileBytes.Length },
            CamelJsonOptions));

        writeDb.CopilotActionAudits.Add(audit);
        await writeDb.SaveChangesAsync(ct);

        Response.Headers["X-Content-SHA256"] = export.Sha256Hash;
        Response.Headers["X-Export-Row-Count"] = export.RowCount.ToString(CultureInfo.InvariantCulture);
        Response.Headers["X-Report-Audit-Id"] = audit.AuditId.ToString();
        return File(export.FileBytes, export.ContentType, export.FileName);
    }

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

    private static string Truncate(string value, int maxLen) =>
        value.Length > maxLen ? value[..maxLen].TrimEnd() : value;

    private static string? TruncateOrNull(string? value, int maxLen) =>
        string.IsNullOrWhiteSpace(value) ? null : Truncate(value.Trim(), maxLen);
}

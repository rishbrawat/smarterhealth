using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Services;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Api.Services.Copilot;

/// <summary>
/// Manages persisted Scopilot proposal/batch double-submit checks, message payload updates,
/// and <c>$step[N].&lt;key&gt;</c> placeholder resolution across chained batch steps.
/// Instantiated directly inside <c>CopilotActionsController</c> without extra DI registration.
/// </summary>
internal sealed partial class CopilotProposalStateService(
    IApplicationReadDbContext readDb,
    IApplicationWriteDbContext writeDb,
    ILogger logger)
{
    private static readonly JsonSerializerOptions CamelJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    /// <summary>Persisted terminal or current status extracted from a message's proposal payload.</summary>
    internal sealed record PersistedProposalState(string Status, string? AuditId);

    /// <summary>Reads the persisted single-proposal status and optional audit ID for double-submit protection.</summary>
    public async Task<PersistedProposalState?> GetPersistedProposalStateAsync(
        Guid userId,
        string actualRole,
        Guid? conversationId,
        Guid messageId,
        CancellationToken ct)
    {
        var query = readDb.CopilotMessages
            .Where(m =>
                m.MessageId == messageId &&
                m.Conversation.UserId == userId &&
                m.Conversation.UserRole == actualRole);

        if (conversationId.HasValue)
        {
            query = query.Where(m => m.ConversationId == conversationId.Value);
        }

        var payloadJson = await query
            .Select(m => m.PayloadJson)
            .FirstOrDefaultAsync(ct);

        if (string.IsNullOrWhiteSpace(payloadJson))
        {
            return null;
        }

        try
        {
            using var doc = JsonDocument.Parse(payloadJson);
            if (doc.RootElement.TryGetProperty("proposedAction", out var prop) &&
                prop.ValueKind == JsonValueKind.Object &&
                prop.TryGetProperty("status", out var statusEl) &&
                statusEl.ValueKind == JsonValueKind.String)
            {
                var status = statusEl.GetString();
                if (!string.IsNullOrWhiteSpace(status))
                {
                    var auditId = prop.TryGetProperty("auditId", out var auditEl) && auditEl.ValueKind == JsonValueKind.String
                        ? auditEl.GetString()
                        : null;
                    return new PersistedProposalState(status, auditId);
                }
            }
        }
        catch
        {
            return null;
        }

        return null;
    }

    /// <summary>Checks whether any step in a persisted proposal batch is already Executed or Cancelled.</summary>
    public async Task<PersistedProposalState?> GetPersistedBatchStateAsync(
        Guid userId,
        string actualRole,
        Guid? conversationId,
        Guid messageId,
        CancellationToken ct)
    {
        var query = readDb.CopilotMessages
            .Where(m =>
                m.MessageId == messageId &&
                m.Conversation.UserId == userId &&
                m.Conversation.UserRole == actualRole);

        if (conversationId.HasValue)
        {
            query = query.Where(m => m.ConversationId == conversationId.Value);
        }

        var payloadJson = await query
            .Select(m => m.PayloadJson)
            .FirstOrDefaultAsync(ct);

        if (string.IsNullOrWhiteSpace(payloadJson))
        {
            return null;
        }

        try
        {
            using var doc = JsonDocument.Parse(payloadJson);
            if (doc.RootElement.TryGetProperty("proposedActions", out var arr) &&
                arr.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in arr.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.Object &&
                        item.TryGetProperty("status", out var statusEl) &&
                        statusEl.ValueKind == JsonValueKind.String)
                    {
                        var st = statusEl.GetString();
                        if (string.Equals(st, CopilotActionAudit.StatusExecuted, StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(st, CopilotActionAudit.StatusCancelled, StringComparison.OrdinalIgnoreCase))
                        {
                            return new PersistedProposalState(st!, null);
                        }
                    }
                }
            }
        }
        catch
        {
            return null;
        }

        return null;
    }

    /// <summary>Persists the resolved single proposal state back onto the owning CopilotMessage payload.</summary>
    public async Task UpdateMessageProposalAsync(
        Guid userId,
        string actualRole,
        Guid? conversationId,
        Guid messageId,
        CopilotActionProposalDto updatedProposal,
        CancellationToken ct)
    {
        try
        {
            var query = readDb.CopilotMessages
                .Where(m =>
                    m.MessageId == messageId &&
                    m.Conversation.UserId == userId &&
                    m.Conversation.UserRole == actualRole);

            if (conversationId.HasValue)
            {
                query = query.Where(m => m.ConversationId == conversationId.Value);
            }

            var message = await query
                .Select(m => new { m.MessageId, m.PayloadJson })
                .FirstOrDefaultAsync(ct);

            if (message is null || string.IsNullOrWhiteSpace(message.PayloadJson))
            {
                return;
            }

            var root = JsonNode.Parse(message.PayloadJson) as JsonObject;
            if (root is null)
            {
                return;
            }

            root["proposedAction"] = JsonSerializer.SerializeToNode(updatedProposal, CamelJsonOptions);
            var updatedJson = root.ToJsonString(CamelJsonOptions);

            await writeDb.CopilotMessages
                .Where(m => m.MessageId == message.MessageId)
                .ExecuteUpdateAsync(s => s.SetProperty(m => m.PayloadJson, updatedJson), ct);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to update PayloadJson on CopilotMessage {MessageId}.", messageId);
        }
    }

    /// <summary>Persists the resolved batch proposal states back onto the owning CopilotMessage payload.</summary>
    public async Task UpdateMessageProposalsAsync(
        Guid userId,
        string actualRole,
        Guid? conversationId,
        Guid messageId,
        IReadOnlyList<CopilotActionProposalDto> updatedProposals,
        CancellationToken ct)
    {
        try
        {
            var query = readDb.CopilotMessages
                .Where(m =>
                    m.MessageId == messageId &&
                    m.Conversation.UserId == userId &&
                    m.Conversation.UserRole == actualRole);

            if (conversationId.HasValue)
            {
                query = query.Where(m => m.ConversationId == conversationId.Value);
            }

            var message = await query
                .Select(m => new { m.MessageId, m.PayloadJson })
                .FirstOrDefaultAsync(ct);

            if (message is null || string.IsNullOrWhiteSpace(message.PayloadJson))
            {
                return;
            }

            var root = JsonNode.Parse(message.PayloadJson) as JsonObject;
            if (root is null)
            {
                return;
            }

            root["proposedActions"] = JsonSerializer.SerializeToNode(updatedProposals, CamelJsonOptions);
            if (updatedProposals.Count == 1)
            {
                root["proposedAction"] = JsonSerializer.SerializeToNode(updatedProposals[0], CamelJsonOptions);
            }
            var updatedJson = root.ToJsonString(CamelJsonOptions);

            await writeDb.CopilotMessages
                .Where(m => m.MessageId == message.MessageId)
                .ExecuteUpdateAsync(s => s.SetProperty(m => m.PayloadJson, updatedJson), ct);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to update proposedActions on CopilotMessage {MessageId}.", messageId);
        }
    }

    /// <summary>Replaces <c>$step[N].&lt;key&gt;</c> placeholders using outputs captured from earlier batch steps.</summary>
    public static CopilotActionProposalDto ResolveStepPlaceholders(
        CopilotActionProposalDto proposal,
        IReadOnlyList<IReadOnlyDictionary<string, string>> stepOutputs)
    {
        if (stepOutputs.Count == 0)
        {
            return proposal;
        }

        string ReplaceTokens(string value) =>
            StepPlaceholderRegex().Replace(value, match =>
            {
                if (int.TryParse(match.Groups[1].Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var idx) &&
                    idx >= 0 && idx < stepOutputs.Count)
                {
                    var key = match.Groups[2].Value;
                    if (stepOutputs[idx].TryGetValue(key, out var replacement))
                    {
                        return replacement;
                    }
                }
                return match.Value;
            });

        var resolvedParams = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var kvp in proposal.Parameters)
        {
            resolvedParams[kvp.Key] = kvp.Value.Contains("$step[", StringComparison.OrdinalIgnoreCase)
                ? ReplaceTokens(kvp.Value)
                : kvp.Value;
        }

        var resolvedFields = proposal.Fields
            .Select(f => f.Value.Contains("$step[", StringComparison.OrdinalIgnoreCase)
                ? f with { Value = ReplaceTokens(f.Value) }
                : f)
            .ToList();

        var resolvedTarget = proposal.TargetId is not null && proposal.TargetId.Contains("$step[", StringComparison.OrdinalIgnoreCase)
            ? ReplaceTokens(proposal.TargetId)
            : proposal.TargetId;

        return proposal with
        {
            TargetId = resolvedTarget,
            Parameters = resolvedParams,
            Fields = resolvedFields
        };
    }

    [GeneratedRegex(@"\$step\[(\d+)\]\.([a-zA-Z0-9_]+)", RegexOptions.IgnoreCase)]
    private static partial Regex StepPlaceholderRegex();
}

using System.Text.Json;
using System.Text.RegularExpressions;
using SmarterHealth.Api.Controllers;
using SmarterHealth.Api.Services;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services.Copilot;

/// <summary>
/// Stateless role-scoping policy, response fallback, input/output sanitization,
/// explicit memory detection, and DTO mapping helpers for Scopilot.
/// </summary>
public static partial class CopilotPolicyProvider
{
    internal static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    internal static readonly JsonSerializerOptions CamelJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    /// <summary>Role-specific data access boundary, label, and starter prompts.</summary>
    public sealed record RolePolicy(
        string Role,
        string ScopeLabel,
        IReadOnlyList<string> AllowedScopes,
        IReadOnlyList<string> RestrictedScopes,
        string SystemBoundaryRule,
        IReadOnlyList<string> StarterPrompts);

    /// <summary>Validated conversation turn context shared across controller, policy, and Gemini helpers.</summary>
    public sealed record PreparedTurn(
        Guid UserId,
        string ActualRole,
        string EffectiveRole,
        RolePolicy Policy,
        CopilotController.CopilotSettingsDto Settings,
        bool CanProposeWrites,
        IReadOnlyList<string> AllowedWriteActions,
        CopilotConversation Conversation,
        bool IsFirstTurn,
        List<CopilotMessage> PriorMessages,
        CopilotMessage UserMessage);

    [GeneratedRegex(@"^(?:please\s+)?(?:always\s+)?remember(?:\s+that|\s+to)?\s+(.+)$", RegexOptions.IgnoreCase)]
    private static partial Regex ExplicitMemoryRegex();

    /// <summary>Returns the scope badges the authenticated role is allowed to switch between.</summary>
    public static IReadOnlyList<string> GetSwitchableRoles(string actualRole) =>
        actualRole switch
        {
            UserRoles.Admin => [UserRoles.Admin, UserRoles.Doctor, UserRoles.FrontDesk, UserRoles.Patient],
            UserRoles.Doctor => [UserRoles.Doctor, UserRoles.FrontDesk],
            _ => [actualRole]
        };

    /// <summary>Resolves the effective scope role if permitted for <paramref name="actualRole"/>; otherwise returns null.</summary>
    public static string? ResolveEffectiveRole(string actualRole, string? requestedScope)
    {
        if (string.IsNullOrWhiteSpace(requestedScope))
        {
            return actualRole;
        }

        var trimmed = requestedScope.Trim();
        var allowed = GetSwitchableRoles(actualRole);
        return allowed.FirstOrDefault(r => string.Equals(r, trimmed, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>Returns the RBAC policy metadata and starter prompts for the specified effective role.</summary>
    public static RolePolicy GetRolePolicy(string role) =>
        role switch
        {
            UserRoles.Admin => new RolePolicy(
                Role: UserRoles.Admin,
                ScopeLabel: "Full Organization Access",
                AllowedScopes: ["Patients", "Pre-Authorizations", "HRMS & Payroll", "Attendance & Leave", "Staff Directory"],
                RestrictedScopes: [],
                SystemBoundaryRule: "Admin has full access to Patients, Pre-Authorizations, System Users, and HRMS/Payroll data.",
                StarterPrompts:
                [
                    "What does our clinic activity look like right now?",
                    "Who are our active staff and what is monthly payroll?",
                    "Any pending pre-authorizations or leave requests?",
                    "Build a 4-slide leadership deck from live data"
                ]),
            UserRoles.Doctor => new RolePolicy(
                Role: UserRoles.Doctor,
                ScopeLabel: "Clinical Access",
                AllowedScopes: ["Patient Clinical Summaries", "Allergies & Blood Groups", "Pre-Authorizations & Diagnoses"],
                RestrictedScopes: ["HRMS & Payroll", "Employee Salaries", "Leave Requests", "Admin User Management"],
                SystemBoundaryRule: "Doctor can ONLY access patient clinical demographics, allergies, blood groups, and pre-authorizations. NEVER discuss, estimate, or reveal HRMS, payroll, salaries, leave requests, or user account administration.",
                StarterPrompts:
                [
                    "Are there any urgent pre-authorizations waiting for review?",
                    "Which active patients have documented allergies?",
                    "Summarize our recent pre-authorization queue",
                    "Chart pre-authorizations by status"
                ]),
            UserRoles.Patient => new RolePolicy(
                Role: UserRoles.Patient,
                ScopeLabel: "Personal Health Access",
                AllowedScopes: ["Your Own Patient Profile", "Your Own Pre-Authorizations"],
                RestrictedScopes: ["Other Patients", "Hospital-Wide Analytics", "HRMS & Payroll", "Admin Data"],
                SystemBoundaryRule: "Patient can ONLY access their own personal profile and their own pre-authorization requests. NEVER disclose clinic-wide statistics, other patients' records, or staff/HRMS information.",
                StarterPrompts:
                [
                    "What is the status of my pre-authorization requests?",
                    "Summarize my patient profile and coverage details",
                    "Do I have any pending approvals right now?",
                    "Generate a PDF summary for my records"
                ]),
            _ => new RolePolicy(
                Role: UserRoles.FrontDesk,
                ScopeLabel: "Front Desk Operations",
                AllowedScopes: ["Patient Directory & Registration", "Insurance Providers", "Pre-Authorization Queue Statuses"],
                RestrictedScopes: ["HRMS & Payroll", "Employee Salaries", "Leave Requests", "Clinical Notes & Admin Audit Logs"],
                SystemBoundaryRule: "FrontDesk can ONLY access patient registration/demographics, insurance provider names, and operational pre-authorization statuses/dates. NEVER reveal HRMS, payroll, salaries, leave requests, clinical diagnosis notes, or admin user accounts.",
                StarterPrompts:
                [
                    "How is our registration queue looking today?",
                    "Which insurance providers appear most in our directory?",
                    "List recent pre-authorization statuses",
                    "Draft a shift handoff summary I can export as PDF"
                ])
        };

    /// <summary>Checks whether a prompt requests data outside the active role policy and returns a refusal message if restricted.</summary>
    public static string? CheckRoleRestriction(string prompt, RolePolicy policy)
    {
        if (string.Equals(policy.Role, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        var lower = prompt.ToLowerInvariant();
        var asksHrms = ContainsAny(lower, ["payroll", "salary", "salaries", "hrms", "employee", "leave request", "leave #", "leave id", "staff attendance", "compensation", "gross pay", "payslip"]);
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

    /// <summary>Builds a structured refusal response when a prompt violates the active role scope.</summary>
    public static CopilotController.CopilotResponse BuildRestrictionResponse(string restrictionReply, PreparedTurn turn) =>
        new(
            Reply: restrictionReply,
            ReportTitle: "Access Restricted",
            UsedGemini: false,
            Sources: [],
            Charts: [],
            Table: null,
            Slides: [],
            SuggestedFollowUps: turn.Settings.AutoFollowUps ? turn.Policy.StarterPrompts.Take(3).ToList() : [],
            ConversationId: turn.Conversation.ConversationId,
            ConversationTitle: turn.Conversation.Title,
            RoleScope: turn.Policy.ScopeLabel);

    /// <summary>Builds a deterministic weighted lexical SQL retrieval fallback response when Gemini is unavailable or unconfigured.</summary>
    public static CopilotController.CopilotResponse BuildFallbackResponse(
        CopilotRagService.RagBundle rag,
        RolePolicy policy,
        CopilotRagService.CopilotQueryPlan plan,
        CopilotController.CopilotSettingsDto settings,
        string reason) =>
        new(
            Reply: $"{rag.DefaultSummary}\n\nNote: {reason}",
            ReportTitle: "Scopilot Summary",
            UsedGemini: false,
            Sources: settings.RagContextEnabled ? MapSources(rag.Sources) : [],
            Charts: plan.WantsChart ? MapCharts(rag.DefaultCharts.Where(c => c.Labels.Count >= 2).ToList()) : [],
            Table: plan.WantsTable ? MapTable(rag.DefaultTable) : null,
            Slides: plan.WantsSlides ? MapSlides(rag.DefaultSlides) : [],
            SuggestedFollowUps: settings.AutoFollowUps ? policy.StarterPrompts.Take(2).ToList() : []);

    /// <summary>Returns an empty retrieval bundle used when live weighted lexical SQL retrieval context is disabled in user settings.</summary>
    public static CopilotRagService.RagBundle BuildDisabledRagBundle() =>
        new(
            "Live SQL RAG context is disabled in user Settings. Answer only from conversation history, memory, and attached files.",
            [],
            [],
            null,
            [],
            "Live SQL RAG context is currently disabled in your Scopilot Settings.");

    /// <summary>
    /// Detects short confirmations (e.g. "yes", "es", "go ahead", "confirm") or follow-up details
    /// replying to an immediately preceding assistant turn that asked to proceed with a write action.
    /// </summary>
    public static bool LooksLikePendingActionFollowUp(string prompt, IReadOnlyList<CopilotMessage> priorMessages)
    {
        if (priorMessages.Count == 0)
        {
            return false;
        }

        var lastAssistant = priorMessages.LastOrDefault(m => m.SenderRole == "assistant");
        if (lastAssistant is null || string.IsNullOrWhiteSpace(lastAssistant.Content))
        {
            return false;
        }

        var lastText = (lastAssistant.Content ?? string.Empty).ToLowerInvariant();
        var hasPendingProposalCard = false;
        if (!string.IsNullOrWhiteSpace(lastAssistant.PayloadJson))
        {
            try
            {
                var priorPayload = JsonSerializer.Deserialize<CopilotController.CopilotResponse>(lastAssistant.PayloadJson, JsonOptions);
                hasPendingProposalCard =
                    string.Equals(priorPayload?.ProposedAction?.Status, "Proposed", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(priorPayload?.ProposedAction?.Status, "Pending", StringComparison.OrdinalIgnoreCase) ||
                    (priorPayload?.ProposedActions?.Any(a =>
                        string.Equals(a.Status, "Proposed", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(a.Status, "Pending", StringComparison.OrdinalIgnoreCase)) ?? false);
            }
            catch
            {
                hasPendingProposalCard = false;
            }
        }

        var assistantPromptedForAction = hasPendingProposalCard || ContainsAny(lastText, [
            "shall i proceed",
            "would you like me to proceed",
            "should i proceed",
            "go ahead and",
            "please confirm",
            "confirm to register",
            "confirm to update",
            "confirm to rename",
            "confirm to create",
            "confirm to delete",
            "confirm to approve",
            "confirm to reject",
            "confirmation card",
            "click confirm",
            "action below",
            "please provide",
            "before i can register",
            "before i can update",
            "before i can create",
            "to register this patient",
            "to update this patient",
            "to register the patient",
            "to update the patient",
            "to complete the registration",
            "need a few more details",
            "missing the following"
        ]);

        if (!assistantPromptedForAction)
        {
            return false;
        }

        var normalized = (prompt ?? string.Empty).Trim().Trim('!', '.', '?', ',').ToLowerInvariant();
        if (string.IsNullOrEmpty(normalized))
        {
            return false;
        }

        string[] confirmations =
        [
            "y", "yes", "es", "ys", "ye", "yea", "yeah", "yep", "yup",
            "ok", "okay", "k", "sure", "confirm", "confirmed", "proceed",
            "go ahead", "do it", "yes please", "please do", "go for it",
            "approve", "submit", "register", "update", "save", "execute"
        ];

        if (confirmations.Contains(normalized))
        {
            return true;
        }

        // Catch correction / modification follow-ups like "no, make his role as admin",
        // "change the department to ICU", "set salary to 15000", "update his shift to night", "actually..."
        if (hasPendingProposalCard && ContainsAny(normalized, [
                "no,", "no ", "actually", "instead", "change ", "make ", "set ", "update ",
                "fix ", "correct ", "switch ", "rename ", "salary", "role", "dept", "department",
                "shift", "gross", "phone", "email", "dob", "address", "status", "date", "wait"
            ]))
        {
            return true;
        }

        // Also route short follow-up replies (e.g. supplying phone, DOB, email, or insurance)
        // when they aren't obviously standalone questions.
        if (normalized.Length <= 220 && !normalized.EndsWith('?') &&
            !normalized.StartsWith("how ", StringComparison.Ordinal) &&
            !normalized.StartsWith("what ", StringComparison.Ordinal) &&
            !normalized.StartsWith("who ", StringComparison.Ordinal) &&
            !normalized.StartsWith("show ", StringComparison.Ordinal) &&
            !normalized.StartsWith("list ", StringComparison.Ordinal))
        {
            return true;
        }

        return false;
    }

    /// <summary>Validates, caps, and normalizes model-generated charts.</summary>
    public static List<CopilotController.CopilotChartDto> SanitizeCharts(List<CopilotController.CopilotChartDto>? charts)
    {
        if (charts is null) return [];
        var valid = new List<CopilotController.CopilotChartDto>();
        foreach (var c in charts.Take(3))
        {
            if (string.IsNullOrWhiteSpace(c.Title) || c.Labels is null || c.Values is null) continue;
            var count = Math.Min(c.Labels.Count, c.Values.Count);
            if (count == 0) continue;
            var type = c.Type?.ToLowerInvariant() is "line" or "pie" ? c.Type.ToLowerInvariant() : "bar";
            valid.Add(new CopilotController.CopilotChartDto(
                c.Title.Trim(),
                type,
                c.Subtitle,
                c.Labels.Take(count).ToList(),
                c.Values.Take(count).ToList(),
                c.Unit));
        }
        return valid;
    }

    /// <summary>Validates and caps a model-generated table specification.</summary>
    public static CopilotController.CopilotTableDto? SanitizeTable(CopilotController.CopilotTableDto? table)
    {
        if (table is null || table.Columns is null || table.Columns.Count == 0 || table.Rows is null || table.Rows.Count == 0)
        {
            return null;
        }
        return new CopilotController.CopilotTableDto(
            string.IsNullOrWhiteSpace(table.Title) ? "Data Table" : table.Title.Trim(),
            table.Columns.Take(12).ToList(),
            table.Rows.Take(50).Select(r => (IReadOnlyList<string>)r.Take(12).ToList()).ToList());
    }

    /// <summary>Normalizes and truncates an AI-generated conversation title.</summary>
    public static string SanitizeChatTitle(string raw)
    {
        var cleaned = raw.ReplaceLineEndings(" ").Trim().Trim('"', '\'', '.', '!', '?');
        return cleaned.Length > 52 ? cleaned[..49].TrimEnd() + "…" : cleaned;
    }

    /// <summary>Derives a concise fallback conversation title from the user's opening prompt.</summary>
    public static string DeriveConversationTitle(string prompt)
    {
        var text = prompt.ReplaceLineEndings(" ").Trim();
        string[] prefixes =
        [
            "can you please ", "could you please ", "would you please ",
            "can you ", "could you ", "please ", "i need ", "i want ",
            "show me ", "give me ", "tell me ", "help me "
        ];
        foreach (var prefix in prefixes)
        {
            if (text.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) && text.Length > prefix.Length + 3)
            {
                text = text[prefix.Length..].Trim();
                break;
            }
        }

        text = text.TrimEnd('.', '!', '?').Trim();
        var words = text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Take(6);
        var joined = string.Join(' ', words);
        if (string.IsNullOrWhiteSpace(joined)) return "New conversation";
        var titled = char.ToUpperInvariant(joined[0]) + joined[1..];
        return titled.Length > 52 ? titled[..49].TrimEnd() + "…" : titled;
    }

    /// <summary>Clamps and normalizes user-supplied Scopilot runtime settings.</summary>
    public static CopilotController.CopilotSettingsDto ResolveSettings(CopilotController.CopilotSettingsDto? input)
    {
        var s = input ?? new CopilotController.CopilotSettingsDto();
        var style = s.ResponseStyle?.Trim().ToLowerInvariant() switch
        {
            "concise" => "concise",
            "detailed" => "detailed",
            _ => "balanced"
        };

        return s with
        {
            HistoryTurns = Math.Clamp(s.HistoryTurns, 0, 24),
            ResponseStyle = style
        };
    }

    /// <summary>Extracts an explicit "remember ..." preference note from a short user prompt.</summary>
    public static string? TryExtractExplicitMemory(string prompt)
    {
        var trimmed = prompt.Trim();
        if (trimmed.Length > 300) return null;
        var match = ExplicitMemoryRegex().Match(trimmed);
        if (!match.Success) return null;
        var note = match.Groups[1].Value.Trim().TrimEnd('.', '!');
        return note.Length >= 6 ? note : null;
    }

    /// <summary>Maps RAG source items to API DTOs.</summary>
    public static List<CopilotController.RagSourceDto> MapSources(IReadOnlyList<CopilotRagService.RagSourceItem> sources) =>
        sources.Select(s => new CopilotController.RagSourceDto(s.Kind, s.Label, s.Count)).ToList();

    /// <summary>Maps RAG chart items to API DTOs.</summary>
    public static List<CopilotController.CopilotChartDto> MapCharts(IReadOnlyList<CopilotRagService.RagChartItem> charts) =>
        charts.Select(c => new CopilotController.CopilotChartDto(c.Title, c.Type, c.Subtitle, c.Labels, c.Values, c.Unit)).ToList();

    /// <summary>Maps an optional RAG table item to an API DTO.</summary>
    public static CopilotController.CopilotTableDto? MapTable(CopilotRagService.RagTableItem? table) =>
        table is null ? null : new CopilotController.CopilotTableDto(table.Title, table.Columns, table.Rows);

    /// <summary>Maps RAG slide items to API DTOs.</summary>
    public static List<CopilotController.CopilotSlideDto> MapSlides(IReadOnlyList<CopilotRagService.RagSlideItem> slides) =>
        slides.Select(s => new CopilotController.CopilotSlideDto(s.Title, s.Bullets, s.Note)).ToList();

    /// <summary>Verifies that a salvaged or slash-command proposal is authorized for both actual and effective roles.</summary>
    public static CopilotActionProposalDto? AuthorizeSalvagedProposal(
        CopilotActionProposalDto? proposal,
        PreparedTurn turn)
    {
        if (!turn.CanProposeWrites || proposal is null)
        {
            return null;
        }

        if (!CopilotActionCatalog.IsAllowed(proposal.ActionType, turn.ActualRole) ||
            !CopilotActionCatalog.IsAllowed(proposal.ActionType, turn.EffectiveRole))
        {
            return null;
        }

        if (string.Equals(proposal.ActionType, CopilotActionCatalog.ExportBulk, StringComparison.OrdinalIgnoreCase))
        {
            var dataset = proposal.Parameters.GetValueOrDefault("dataset");
            if (!CopilotActionCatalog.IsBulkDatasetAllowed(dataset, turn.ActualRole) ||
                !CopilotActionCatalog.IsBulkDatasetAllowed(dataset, turn.EffectiveRole))
            {
                return null;
            }
        }

        return proposal;
    }

    internal static bool ContainsAny(string text, IReadOnlyList<string> terms) =>
        terms.Any(t => text.Contains(t, StringComparison.OrdinalIgnoreCase));
}

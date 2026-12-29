using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services;

/// <summary>
/// Query-aware weighted lexical SQL retrieval and cross-chat memory helper for Scopilot.
/// Uses exact identifier matching and weighted lexical token scoring over EF Core / Dapper SQL slices
/// (no embeddings or vector index). Registered as scoped via <c>AddCopilotServices()</c>.
/// </summary>
public sealed partial class CopilotRagService(
    IApplicationReadDbContext readDb,
    IApplicationWriteDbContext writeDb,
    IHrmsEmployeeRepository hrmsEmployees,
    IHrmsLeaveRepository hrmsLeaves,
    IHrmsAttendanceRepository hrmsAttendance,
    IHrmsPayrollRepository hrmsPayroll,
    ICurrentUserService currentUser)
{
    private const int MaxMatchedRows = 50;
    private const int MaxCandidateFetch = 200;
    private const int MaxActiveMemories = 15;
    private const int MaxMemoryContentLength = 500;
    private const int MinSearchTermLength = 2;

    private static readonly char[] SearchTermTrimChars =
        ['#', '-', '_', '*', '`', '~', '<', '>', '/', '\\', '[', ']', '{', '}', '|'];

    private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
        "have", "has", "had", "not", "but", "what", "when", "where", "who", "whom",
        "why", "how", "can", "could", "would", "should", "will", "shall", "may",
        "might", "please", "tell", "show", "give", "find", "get", "list", "all",
        "any", "some", "our", "your", "their", "his", "her", "its", "about", "into",
        "over", "under", "again", "then", "than", "also", "just", "only", "very",
        "much", "many", "more", "most", "out", "off", "now", "here", "there", "me",
        "you", "them", "they", "him", "she", "need", "want", "like", "know", "make",
        "does", "did", "doing", "been", "being", "each", "both", "few", "own", "same",
        "is", "to", "of", "in", "on", "at", "by", "as", "or", "an", "be", "do",
        "if", "it", "we", "he", "my", "us", "am"
    };

    /// <summary>Parsed intent, output flags, exact record identifiers, and search terms extracted from a user prompt.</summary>
    public sealed record CopilotQueryPlan(
        string PrimaryIntent,
        bool IsCasual,
        bool NeedsPatients,
        bool NeedsPreAuth,
        bool NeedsHrms,
        bool NeedsAttendance,
        bool WantsAction,
        bool WantsChart,
        bool WantsTable,
        bool WantsSlides,
        bool AsksData,
        IReadOnlyList<string> Mrns,
        IReadOnlyList<string> PreAuthRefs,
        IReadOnlyList<string> EmployeeCodes,
        IReadOnlyList<int> LeaveIds,
        IReadOnlyList<string> SearchTerms);

    /// <summary>Source citation item for retrieved SQL context.</summary>
    public sealed record RagSourceItem(string Kind, string Label, int Count);

    /// <summary>Chart specification derived from SQL retrieval context.</summary>
    public sealed record RagChartItem(
        string Title,
        string Type,
        string? Subtitle,
        IReadOnlyList<string> Labels,
        IReadOnlyList<double> Values,
        string? Unit);

    /// <summary>Tabular dataset derived from SQL retrieval context.</summary>
    public sealed record RagTableItem(
        string Title,
        IReadOnlyList<string> Columns,
        IReadOnlyList<IReadOnlyList<string>> Rows);

    /// <summary>Slide outline derived from SQL retrieval context.</summary>
    public sealed record RagSlideItem(
        string Title,
        IReadOnlyList<string> Bullets,
        string? Note);

    /// <summary>Assembled weighted lexical SQL retrieval context bundle and fallback visual artifacts.</summary>
    public sealed record RagBundle(
        string ContextText,
        List<RagSourceItem> Sources,
        List<RagChartItem> DefaultCharts,
        RagTableItem? DefaultTable,
        List<RagSlideItem> DefaultSlides,
        string DefaultSummary);

    [GeneratedRegex(@"\bSH-\d{3,10}\b", RegexOptions.IgnoreCase)]
    private static partial Regex MrnRegex();

    [GeneratedRegex(@"\bPA-\d{3,10}\b", RegexOptions.IgnoreCase)]
    private static partial Regex PreAuthRefRegex();

    [GeneratedRegex(@"\b(?:EMP-?\d{2,6}|E\d{2,6})\b", RegexOptions.IgnoreCase)]
    private static partial Regex EmployeeCodeRegex();

    [GeneratedRegex(@"(?:#|\bleave\s+(?:id|no\.?|number|#)?\s*)(\d{1,7})\b", RegexOptions.IgnoreCase)]
    private static partial Regex LeaveIdRegex();

    [GeneratedRegex(@"\b(create|add|register|rename|submit|file|schedule|reschedule|update|edit|change|modify|correct|fix|approve|reject|deny|deactivate|delete|remove|disable|enable|archive|restore|mark|lock|unlock|finalize|record|upsert|decide|set|assign|onboard|hire|enroll|replace|transfer|reset|reopen|close|import|bulk|batch|export)\b", RegexOptions.IgnoreCase)]
    private static partial Regex ActionVerbRegex();

    [GeneratedRegex(@"\b(patient|patients|preauth|pre-auth|pre\s+auth|authorization|prior\s+auth|mrn|employee|employees|staff|user|users|account|accounts|login|leave|leaves|attendance|payroll|salary|salaries|record|records|profile|status|queue|request|shift|dataset|table|csv|json|xlsx|excel|pdf|spreadsheet|format|pptx|deck|report|database|db|all\s+data|my\s+records|phone|mobile|email|address|name|dob|birth|gender|allergy|allergies|blood|insurance|policy|provider|contact|emergency|department|dept|role|title|pay)\b", RegexOptions.IgnoreCase)]
    private static partial Regex ActionTargetRegex();

    /// <summary>Classifies user intent, detects exact database IDs, and determines whether SQL retrieval scans are required.</summary>
    public CopilotQueryPlan ClassifyQuery(string prompt)
    {
        var trimmed = (prompt ?? string.Empty).Trim();
        var lower = trimmed.ToLowerInvariant();

        var mrns = MrnRegex().Matches(trimmed)
            .Select(m => m.Value.ToUpperInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(10)
            .ToList();

        var preAuthRefs = PreAuthRefRegex().Matches(trimmed)
            .Select(m => m.Value.ToUpperInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(10)
            .ToList();

        var employeeCodes = EmployeeCodeRegex().Matches(trimmed)
            .Select(m => m.Value.ToUpperInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(10)
            .ToList();

        var leaveIds = LeaveIdRegex().Matches(trimmed)
            .Select(m => int.TryParse(m.Groups[1].Value, out var id) ? id : -1)
            .Where(id => id > 0)
            .Distinct()
            .Take(10)
            .ToList();

        var wantsSlides = ContainsAny(lower, ["slide", "slides", "ppt", "pptx", "powerpoint", "deck", "presentation"]);
        var wantsChart = ContainsAny(lower, [
            "chart", "charts", "graph", "graphs", "plot", "visual", "visualize", "visualise",
            "pie", "donut", "bar chart", "line chart", "line graph", "bar graph", "histogram",
            "distribution", "breakdown", "trend", "trends", "diagram", "analytics"
        ]);
        var wantsTable = ContainsAny(lower, ["table", "excel", "xlsx", "csv", "spreadsheet", "export", "roster", "directory", "compare", "pdf", "report"]);

        var wantsBulkExport = ContainsAny(lower, [
            "export all", "export entire", "export full", "export the full", "export every",
            "download all", "download entire", "download full", "download every", "download my records",
            "export my records", "full csv", "full json", "full pdf", "full xlsx", "full excel",
            "bulk export", "entire database", "in pdf", "in a pdf", "pdf format", "xlsx format",
            "excel format", "csv format", "json format", "as pdf", "as xlsx", "as excel", "to pdf",
            "to xlsx", "to excel", "export payroll", "export attendance", "export patients",
            "export employees", "export staff", "export leaves", "export users", "export preauth",
            "export pre-auth", "all patients csv", "all users csv", "all preauth", "all pre-auth",
            "all payroll", "all employees csv", "all staff csv", "all attendance", "all leaves", "dump "
        ]);

        var wantsChainOrBulk = ContainsAny(lower, [
            "bulk register", "bulk create", "bulk add", "bulk upsert", "bulk import", "batch ",
            "and then ", "then open ", "then create ", "then submit ", "then register ", "then approve ",
            "then update ", "then mark ", "and open a ", "and open an ", "and also create", "and also register",
            "and also submit", "and also approve", "and also mark", "register user", "create user",
            "add user", "new user account", "onboard user"
        ]);

        var wantsAction = wantsBulkExport || wantsChainOrBulk || (!IsReadOnlyQuestion(lower) &&
            ActionVerbRegex().IsMatch(lower) &&
            (ActionTargetRegex().IsMatch(lower) || mrns.Count > 0 || preAuthRefs.Count > 0 || employeeCodes.Count > 0 || leaveIds.Count > 0 ||
             ContainsAny(lower, ["rename ", " to ", " his ", " her ", " their ", "payroll", "approved", "denied", "present", "absent", "late", "draft", "locked", "paid", "new patient", "new employee", "new staff", "new preauth", "new pre-auth"])));

        var mentionsPatient = mrns.Count > 0 || ContainsAny(lower, [
            "patient", "patients", "mrn", "allergy", "allergies", "blood group", "blood type",
            "dob", "date of birth", "insurance", "coverage", "policy", "demographic", "gender",
            "emergency contact", "registration", "registered", "profile"
        ]);

        var mentionsPreAuth = preAuthRefs.Count > 0 || ContainsAny(lower, [
            "preauth", "pre-auth", "pre auth", "authorization", "prior auth", "cpt", "icd",
            "diagnosis", "procedure", "urgent", "emergent", "denied", "approved", "under review",
            "more info", "payer", "service date", "estimated cost", "claim", "queue", "pending"
        ]);

        var mentionsAttendance = ContainsAny(lower, [
            "attendance", "absent", "present", "late", "check-in", "check in", "check-out",
            "check out", "half day", "timesheet", "hours worked"
        ]) || Regex.IsMatch(lower, @"\b(wo|ho)\b", RegexOptions.IgnoreCase);

        var mentionsHrms = employeeCodes.Count > 0 || leaveIds.Count > 0 || mentionsAttendance || ContainsAny(lower, [
            "hrms", "payroll", "salary", "salaries", "gross pay", "payslip", "compensation",
            "employee", "employees", "staff", "department", "departments", "headcount",
            "shift", "leave", "leaves", "pto", "sick leave", "casual leave", "earned leave", "unpaid leave"
        ]);

        var mentionsOverview = wantsSlides || wantsChart || wantsTable || ContainsAny(lower, [
            "clinic", "hospital", "kpi", "metric", "metrics", "stat", "stats", "overview",
            "dashboard", "summary", "summarize", "count", "how many", "total", "totals",
            "activity", "snapshot", "status", "who are our", "who are the", "list all", "everything"
        ]);

        var hasExactId = mrns.Count > 0 || preAuthRefs.Count > 0 || employeeCodes.Count > 0 || leaveIds.Count > 0;
        var hasDataSignal = hasExactId || mentionsPatient || mentionsPreAuth || mentionsHrms || mentionsAttendance || mentionsOverview || wantsAction;

        var isCasual = !hasDataSignal && IsCasualGreeting(lower);

        var needsPatients = !isCasual && (mentionsPatient || (mentionsOverview && !mentionsHrms && !mentionsPreAuth) || (mentionsOverview && !mentionsHrms) || (mentionsOverview && mentionsPreAuth) || (mentionsPreAuth && preAuthRefs.Count == 0 && lower.Contains("who")));
        var needsPreAuth = !isCasual && (mentionsPreAuth || mrns.Count > 0 || mentionsOverview);
        var needsHrms = !isCasual && (mentionsHrms || mentionsAttendance || (mentionsOverview && !mentionsPatient && !mentionsPreAuth) || ContainsAny(lower, ["clinic", "hospital", "overview", "dashboard", "snapshot", "kpi", "activity"]));
        var needsAttendance = !isCasual && mentionsAttendance;

        // If user asks something non-casual that didn't hit a specific keyword (e.g. a bare person name "Amit Rawat"),
        // enable patient + preauth + hrms so name lookups work seamlessly across domains.
        if (!isCasual && !needsPatients && !needsPreAuth && !needsHrms && trimmed.Length >= 2)
        {
            needsPatients = true;
            needsPreAuth = true;
            needsHrms = true;
        }

        // Broad overview pulls all authorized domains.
        if (!isCasual && mentionsOverview && !mentionsPatient && !mentionsPreAuth && !mentionsHrms)
        {
            needsPatients = true;
            needsPreAuth = true;
            needsHrms = true;
        }

        var primaryIntent = isCasual
            ? "casual"
            : wantsAction
                ? "action"
                : mentionsHrms || mentionsAttendance
                    ? "hrms"
                    : mentionsPreAuth && !mentionsPatient
                        ? "preauth"
                        : "patients";

        var searchTerms = ExtractSearchTerms(trimmed);

        return new CopilotQueryPlan(
            PrimaryIntent: primaryIntent,
            IsCasual: isCasual,
            NeedsPatients: needsPatients,
            NeedsPreAuth: needsPreAuth,
            NeedsHrms: needsHrms,
            NeedsAttendance: needsAttendance,
            WantsAction: wantsAction,
            WantsChart: wantsChart,
            WantsTable: wantsTable,
            WantsSlides: wantsSlides,
            AsksData: hasDataSignal || (!isCasual && trimmed.Length >= 2),
            Mrns: mrns,
            PreAuthRefs: preAuthRefs,
            EmployeeCodes: employeeCodes,
            LeaveIds: leaveIds,
            SearchTerms: searchTerms);
    }

    /// <summary>Loads top active cross-chat memories for the user and effective role formatted as a prompt block.</summary>
    public async Task<string> LoadMemoryContextAsync(Guid userId, string effectiveRole, CancellationToken ct)
    {
        var memories = await readDb.CopilotMemories
            .Where(m => m.UserId == userId && m.UserRole == effectiveRole && m.IsActive)
            .OrderByDescending(m => m.UpdatedAt)
            .Take(MaxActiveMemories)
            .ToListAsync(ct);

        if (memories.Count == 0)
        {
            return string.Empty;
        }

        var sb = new StringBuilder();
        sb.AppendLine("=== USER MEMORY ===");
        foreach (var mem in memories)
        {
            sb.AppendLine($"- [{mem.Category}] {mem.Content}");
        }
        return sb.ToString().TrimEnd();
    }

    /// <summary>Persists a new durable memory note if non-duplicate and valid. Returns the saved content or null.</summary>
    public async Task<string?> SaveMemoryCandidateAsync(
        Guid userId,
        string effectiveRole,
        string? category,
        string? content,
        Guid? sourceConversationId,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            return null;
        }

        var cleanContent = content.ReplaceLineEndings(" ").Trim();
        if (cleanContent.Length < 6)
        {
            return null;
        }
        if (cleanContent.Length > MaxMemoryContentLength)
        {
            cleanContent = cleanContent[..MaxMemoryContentLength].TrimEnd();
        }

        var cleanCategory = NormalizeMemoryCategory(category);
        var normalized = NormalizeForComparison(cleanContent);

        var existing = await writeDb.CopilotMemories
            .Where(m => m.UserId == userId && m.UserRole == effectiveRole && m.IsActive)
            .OrderByDescending(m => m.UpdatedAt)
            .Take(100)
            .ToListAsync(ct);

        var duplicate = existing.FirstOrDefault(m =>
            string.Equals(NormalizeForComparison(m.Content), normalized, StringComparison.OrdinalIgnoreCase) ||
            (normalized.Length >= 18 && NormalizeForComparison(m.Content).Contains(normalized, StringComparison.OrdinalIgnoreCase)) ||
            (NormalizeForComparison(m.Content).Length >= 18 && normalized.Contains(NormalizeForComparison(m.Content), StringComparison.OrdinalIgnoreCase)));

        if (duplicate is not null)
        {
            return null;
        }

        var memory = CopilotMemory.Create(userId, effectiveRole, cleanCategory, cleanContent, sourceConversationId);
        writeDb.CopilotMemories.Add(memory);
        await writeDb.SaveChangesAsync(ct);
        return memory.Content;
    }

    /// <summary>Builds a role-scoped, query-aware context bundle via weighted lexical SQL retrieval (EF Core + Dapper).</summary>
    public async Task<RagBundle> BuildRagBundleAsync(
        string prompt,
        string role,
        CopilotQueryPlan plan,
        CancellationToken ct)
    {
        if (plan.IsCasual)
        {
            return new RagBundle(
                "Casual conversational message — SQL retrieval scan skipped.",
                [],
                [],
                null,
                [],
                "Hello! I'm Scopilot, your SmarterHealth assistant. How can I help you today?");
        }

        var sb = new StringBuilder();
        var sources = new List<RagSourceItem>();
        var charts = new List<RagChartItem>();
        RagTableItem? defaultTable = null;
        var slides = new List<RagSlideItem>();
        var summaryParts = new List<string>();

        // PATIENT: strictly self-only data
        if (string.Equals(role, UserRoles.Patient, StringComparison.OrdinalIgnoreCase))
        {
            return await BuildPatientSelfBundleAsync(plan, ct);
        }

        var isAdmin = string.Equals(role, UserRoles.Admin, StringComparison.OrdinalIgnoreCase);
        var isDoctor = string.Equals(role, UserRoles.Doctor, StringComparison.OrdinalIgnoreCase);

        // 1. PATIENTS
        if (plan.NeedsPatients || plan.Mrns.Count > 0)
        {
            var totalPatients = await readDb.Patients.CountAsync(p => p.IsActive, ct);
            var genderCounts = await readDb.Patients
                .Where(p => p.IsActive)
                .GroupBy(p => p.Gender)
                .Select(g => new { Gender = g.Key, Count = g.Count() })
                .ToListAsync(ct);

            var insuranceCounts = await readDb.Patients
                .Where(p => p.IsActive && p.Insurance.PrimaryProvider != null)
                .GroupBy(p => p.Insurance.PrimaryProvider!)
                .Select(g => new { Provider = g.Key, Count = g.Count() })
                .OrderByDescending(x => x.Count)
                .Take(10)
                .ToListAsync(ct);

            var mrnList = plan.Mrns.ToList();
            var exactPatients = mrnList.Count > 0
                ? await readDb.Patients
                    .Where(p => p.IsActive && mrnList.Contains(p.MRN))
                    .ToListAsync(ct)
                : [];

            List<Patient> candidates;
            if (plan.SearchTerms.Count > 0)
            {
                var terms = plan.SearchTerms;
                candidates = await readDb.Patients
                    .Where(p => p.IsActive && terms.Any(t =>
                        p.FirstName.Contains(t) ||
                        p.LastName.Contains(t) ||
                        p.MRN.Contains(t) ||
                        (p.Insurance.PrimaryProvider != null && p.Insurance.PrimaryProvider.Contains(t)) ||
                        ((isAdmin || isDoctor) && p.Allergies != null && p.Allergies.Contains(t)) ||
                        ((isAdmin || isDoctor) && p.BloodGroup != null && p.BloodGroup.Contains(t))))
                    .OrderByDescending(p => p.CreatedAt)
                    .Take(MaxCandidateFetch)
                    .ToListAsync(ct);
            }
            else
            {
                candidates = await readDb.Patients
                    .Where(p => p.IsActive)
                    .OrderByDescending(p => p.CreatedAt)
                    .Take(MaxMatchedRows)
                    .ToListAsync(ct);
            }

            var matchedPatients = ScoreAndMergePatients(exactPatients, candidates, plan.SearchTerms, isAdmin || isDoctor);
            if (matchedPatients.Count == 0 && totalPatients > 0)
            {
                matchedPatients = await readDb.Patients
                    .Where(p => p.IsActive)
                    .OrderByDescending(p => p.CreatedAt)
                    .Take(25)
                    .ToListAsync(ct);
            }

            sources.Add(new RagSourceItem("patients", "Patients (Active)", totalPatients));
            sb.AppendLine($"TOTAL ACTIVE PATIENTS: {totalPatients}");
            sb.AppendLine("PATIENTS BY GENDER: " + string.Join(", ", genderCounts.Select(g => $"{g.Gender}: {g.Count}")));
            if (insuranceCounts.Count > 0)
            {
                sb.AppendLine("TOP INSURANCE PROVIDERS: " + string.Join(", ", insuranceCounts.Select(i => $"{i.Provider}: {i.Count}")));
            }
            sb.AppendLine($"MATCHED / RECENT PATIENTS (showing {matchedPatients.Count} of {totalPatients}):");
            foreach (var p in matchedPatients)
            {
                if (isAdmin || isDoctor)
                {
                    sb.AppendLine($"- ID:{p.PatientId} | {p.MRN} | {p.FirstName} {p.LastName} | DOB {p.DateOfBirth:yyyy-MM-dd} | {p.Gender} | Blood: {p.BloodGroup ?? "N/A"} | Source: {p.RegistrationSource} | Phone: {p.Contact.Phone} | Email: {p.Contact.Email ?? "N/A"} | Insurance: {p.Insurance.PrimaryProvider ?? "N/A"} | Policy: {p.Insurance.PolicyNumber ?? "N/A"} | Allergies: {p.Allergies ?? "None"}");
                }
                else
                {
                    sb.AppendLine($"- ID:{p.PatientId} | {p.MRN} | {p.FirstName} {p.LastName} | DOB {p.DateOfBirth:yyyy-MM-dd} | {p.Gender} | Source: {p.RegistrationSource} | Phone: {p.Contact.Phone} | Insurance: {p.Insurance.PrimaryProvider ?? "N/A"}");
                }
            }

            if (genderCounts.Count > 0)
            {
                charts.Add(new RagChartItem(
                    "Patients by Gender",
                    "pie",
                    "Active SQL patient directory",
                    genderCounts.Select(g => g.Gender).ToList(),
                    genderCounts.Select(g => (double)g.Count).ToList(),
                    "patients"));
            }

            summaryParts.Add($"{totalPatients} active patient(s) (matched {matchedPatients.Count}).");
        }

        // 2. PRE-AUTHORIZATIONS
        if (plan.NeedsPreAuth || plan.PreAuthRefs.Count > 0 || plan.Mrns.Count > 0)
        {
            var statusCounts = await readDb.PreAuthorizations
                .GroupBy(pa => pa.Status)
                .Select(g => new { Status = g.Key, Count = g.Count() })
                .ToListAsync(ct);

            var urgencyCounts = await readDb.PreAuthorizations
                .GroupBy(pa => pa.UrgencyLevel)
                .Select(g => new { Urgency = g.Key, Count = g.Count() })
                .ToListAsync(ct);

            var totalPreAuths = statusCounts.Sum(x => x.Count);

            var refList = plan.PreAuthRefs.ToList();
            var mrnFilterList = plan.Mrns.ToList();
            var exactPreAuths = (refList.Count > 0 || mrnFilterList.Count > 0)
                ? await readDb.PreAuthorizations
                    .Include(pa => pa.Patient)
                    .Where(pa => refList.Contains(pa.ReferenceNumber) || mrnFilterList.Contains(pa.Patient.MRN))
                    .ToListAsync(ct)
                : [];

            var urgentPreAuths = await readDb.PreAuthorizations
                .Include(pa => pa.Patient)
                .Where(pa => (pa.UrgencyLevel == UrgencyLevels.Urgent || pa.UrgencyLevel == UrgencyLevels.Emergent) &&
                             pa.Status != PreAuthStatuses.Approved &&
                             pa.Status != PreAuthStatuses.Denied)
                .OrderByDescending(pa => pa.CreatedAt)
                .Take(10)
                .ToListAsync(ct);

            List<PreAuthorization> candidates;
            if (plan.SearchTerms.Count > 0)
            {
                var terms = plan.SearchTerms;
                candidates = await readDb.PreAuthorizations
                    .Include(pa => pa.Patient)
                    .Where(pa => terms.Any(t =>
                        pa.ReferenceNumber.Contains(t) ||
                        pa.ProcedureCode.Contains(t) ||
                        pa.ProcedureDescription.Contains(t) ||
                        pa.DiagnosisCode.Contains(t) ||
                        pa.DiagnosisDescription.Contains(t) ||
                        pa.Status.Contains(t) ||
                        pa.UrgencyLevel.Contains(t) ||
                        pa.InsuranceProvider.Contains(t) ||
                        pa.Patient.FirstName.Contains(t) ||
                        pa.Patient.LastName.Contains(t) ||
                        pa.Patient.MRN.Contains(t)))
                    .OrderByDescending(pa => pa.CreatedAt)
                    .Take(MaxCandidateFetch)
                    .ToListAsync(ct);
            }
            else
            {
                candidates = await readDb.PreAuthorizations
                    .Include(pa => pa.Patient)
                    .OrderByDescending(pa => pa.CreatedAt)
                    .Take(MaxMatchedRows)
                    .ToListAsync(ct);
            }

            var matchedPreAuths = ScoreAndMergePreAuths(exactPreAuths, urgentPreAuths, candidates, plan.SearchTerms);
            if (matchedPreAuths.Count == 0 && totalPreAuths > 0)
            {
                matchedPreAuths = await readDb.PreAuthorizations
                    .Include(pa => pa.Patient)
                    .OrderByDescending(pa => pa.CreatedAt)
                    .Take(25)
                    .ToListAsync(ct);
            }

            sources.Add(new RagSourceItem("preauth", "Pre-Authorizations", totalPreAuths));
            sb.AppendLine();
            sb.AppendLine($"TOTAL PRE-AUTHORIZATIONS: {totalPreAuths}");
            sb.AppendLine("STATUS BREAKDOWN: " + string.Join(", ", statusCounts.Select(x => $"{x.Status}: {x.Count}")));
            if (urgencyCounts.Count > 0)
            {
                sb.AppendLine("URGENCY BREAKDOWN: " + string.Join(", ", urgencyCounts.Select(x => $"{x.Urgency}: {x.Count}")));
            }
            sb.AppendLine($"OPEN URGENT/EMERGENT ITEMS: {urgentPreAuths.Count}");
            sb.AppendLine($"MATCHED / RECENT PRE-AUTHORIZATIONS (showing {matchedPreAuths.Count} of {totalPreAuths}):");
            foreach (var pa in matchedPreAuths)
            {
                if (isAdmin || isDoctor)
                {
                    sb.AppendLine($"- ID:{pa.PreAuthId} | {pa.ReferenceNumber} | {pa.Patient.FirstName} {pa.Patient.LastName} ({pa.Patient.MRN}) | {pa.ProcedureCode} ({pa.ProcedureDescription}) | Dx: {pa.DiagnosisCode} ({pa.DiagnosisDescription}) | Payer: {pa.InsuranceProvider} | Urgency: {pa.UrgencyLevel} | Status: {pa.Status} | ServiceDate: {pa.RequestedServiceDate:yyyy-MM-dd} | EstCost: {(pa.EstimatedCost.HasValue ? $"₹{pa.EstimatedCost.Value:0.00}" : "N/A")} | AuthCode: {pa.PayerAuthorizationCode ?? "N/A"}");
                }
                else
                {
                    sb.AppendLine($"- ID:{pa.PreAuthId} | {pa.ReferenceNumber} | {pa.Patient.FirstName} {pa.Patient.LastName} ({pa.Patient.MRN}) | {pa.ProcedureCode} | Payer: {pa.InsuranceProvider} | Urgency: {pa.UrgencyLevel} | Status: {pa.Status} | ServiceDate: {pa.RequestedServiceDate:yyyy-MM-dd}");
                }
            }

            if (statusCounts.Count > 0)
            {
                charts.Add(new RagChartItem(
                    "Pre-Authorizations by Status",
                    "bar",
                    "Live queue breakdown",
                    statusCounts.Select(x => x.Status).ToList(),
                    statusCounts.Select(x => (double)x.Count).ToList(),
                    "requests"));
            }

            defaultTable = matchedPreAuths.Count > 0
                ? new RagTableItem(
                    "Pre-Authorizations",
                    ["Reference", "Patient", "Procedure", "Urgency", "Status", "Service Date"],
                    matchedPreAuths.Take(20).Select(pa => (IReadOnlyList<string>)[
                        pa.ReferenceNumber,
                        $"{pa.Patient.FirstName} {pa.Patient.LastName}",
                        pa.ProcedureCode,
                        pa.UrgencyLevel,
                        pa.Status,
                        pa.RequestedServiceDate.ToString("yyyy-MM-dd")
                    ]).ToList())
                : null;

            summaryParts.Add($"{totalPreAuths} pre-authorization(s) ({urgentPreAuths.Count} open urgent/emergent).");
        }

        // 3. ADMIN-ONLY: HRMS via Dapper + System Users
        if (isAdmin && (plan.NeedsHrms || plan.NeedsAttendance || plan.EmployeeCodes.Count > 0 || plan.LeaveIds.Count > 0))
        {
            var employees = await hrmsEmployees.GetActiveEmployeesAsync(ct);
            var leaves = await hrmsLeaves.GetLeavesAsync(top: 100, ct: ct);
            var payrollRuns = await hrmsPayroll.GetRecentPayrollRunsAsync(top: 12, ct: ct);
            var staffUserCount = await readDb.Users.CountAsync(u => u.IsActive, ct);

            sources.Add(new RagSourceItem("users", "System Users", staffUserCount));
            sources.Add(new RagSourceItem("hrms", "HRMS Employees (Dapper)", employees.Count));
            if (leaves.Count > 0)
            {
                sources.Add(new RagSourceItem("leaves", "HRMS Leave Requests (Dapper)", leaves.Count));
            }

            var deptTotals = employees
                .GroupBy(e => e.DepartmentName)
                .Select(g => new { Dept = g.Key, Count = g.Count(), GrossInr = g.Sum(x => x.MonthlyGross) })
                .OrderByDescending(x => x.GrossInr)
                .ToList();

            var shiftCounts = employees
                .GroupBy(e => e.ShiftType)
                .Select(g => new { Shift = g.Key, Count = g.Count() })
                .OrderByDescending(x => x.Count)
                .ToList();

            var totalMonthlyPayroll = employees.Sum(e => e.MonthlyGross);
            var matchedEmployees = ScoreEmployees(employees, plan.EmployeeCodes, plan.SearchTerms);
            var matchedLeaves = ScoreLeaves(leaves, plan.LeaveIds, plan.EmployeeCodes, plan.SearchTerms);

            sb.AppendLine();
            sb.AppendLine($"ACTIVE SYSTEM USERS: {staffUserCount}");
            sb.AppendLine($"HRMS ACTIVE STAFF: {employees.Count}, TOTAL MONTHLY GROSS: ₹{totalMonthlyPayroll:N0}");
            sb.AppendLine("SHIFTS: " + string.Join(", ", shiftCounts.Select(s => $"{s.Shift}: {s.Count}")));
            sb.AppendLine("DEPARTMENT PAYROLL (INR):");
            foreach (var d in deptTotals)
            {
                sb.AppendLine($"- {d.Dept}: {d.Count} staff | ₹{d.GrossInr:N0}/mo");
            }

            sb.AppendLine($"MATCHED / ACTIVE EMPLOYEES (showing {matchedEmployees.Count} of {employees.Count}):");
            foreach (var e in matchedEmployees)
            {
                sb.AppendLine($"- EmpID:{e.EmployeeId} | {e.EmployeeCode} | {e.FullName} | {e.DepartmentName} | {e.RoleTitle} | {e.ShiftType} | ₹{e.MonthlyGross:N0}/mo");
            }

            if (leaves.Count > 0)
            {
                var leaveStatusCounts = leaves
                    .GroupBy(l => l.Status)
                    .Select(g => $"{g.Key}: {g.Count()}");
                sb.AppendLine("LEAVE STATUS BREAKDOWN: " + string.Join(", ", leaveStatusCounts));
                sb.AppendLine($"LEAVE REQUESTS (showing {matchedLeaves.Count} of {leaves.Count}):");
                foreach (var l in matchedLeaves)
                {
                    sb.AppendLine($"- #{l.LeaveRequestId} | {l.EmployeeCode} {l.EmployeeName} | {l.LeaveType} | {l.FromDate:yyyy-MM-dd} to {l.ToDate:yyyy-MM-dd} | {l.Status} | Reason: {l.Reason}");
                }
            }

            if (payrollRuns.Count > 0)
            {
                sb.AppendLine("PAYROLL RUNS: " + string.Join(", ", payrollRuns.Select(p => $"{p.PayMonth}: {p.Status}")));
            }

            if (plan.NeedsAttendance || plan.EmployeeCodes.Count > 0)
            {
                var today = DateOnly.FromDateTime(DateTime.UtcNow);
                var startDate = today.AddDays(-14);
                var attendanceRows = await hrmsAttendance.GetAttendanceAsync(startDate, today, ct);
                if (attendanceRows.Count > 0)
                {
                    sources.Add(new RagSourceItem("attendance", "HRMS Attendance (Dapper)", attendanceRows.Count));
                    var attBreakdown = attendanceRows
                        .GroupBy(a => a.Status)
                        .Select(g => $"{g.Key}: {g.Count()}");
                    var lateCount = attendanceRows.Count(a => a.IsLate);
                    sb.AppendLine($"ATTENDANCE LAST 14 DAYS ({startDate:yyyy-MM-dd} to {today:yyyy-MM-dd}): {attendanceRows.Count} records | Late: {lateCount} | " + string.Join(", ", attBreakdown));

                    var filteredAtt = plan.EmployeeCodes.Count > 0
                        ? attendanceRows.Where(a => plan.EmployeeCodes.Contains(a.EmployeeCode, StringComparer.OrdinalIgnoreCase)).Take(MaxMatchedRows).ToList()
                        : attendanceRows.OrderByDescending(a => a.AttendanceDate).Take(30).ToList();

                    foreach (var a in filteredAtt)
                    {
                        sb.AppendLine($"- {a.AttendanceDate:yyyy-MM-dd} | {a.EmployeeCode} | {a.Status} | In:{a.CheckInTime?.ToString("HH:mm") ?? "-"} Out:{a.CheckOutTime?.ToString("HH:mm") ?? "-"} | Hrs:{a.HoursWorked:0.0} | Late:{a.IsLate}");
                    }
                }
            }

            if (deptTotals.Count > 0)
            {
                charts.Add(new RagChartItem(
                    "Monthly Payroll by Department (₹)",
                    "bar",
                    "Active HRMS staff gross salary",
                    deptTotals.Select(d => d.Dept).ToList(),
                    deptTotals.Select(d => (double)d.GrossInr).ToList(),
                    "INR"));
            }

            if (employees.Count > 0 && plan.PrimaryIntent == "hrms")
            {
                defaultTable = new RagTableItem(
                    "HRMS Department Payroll Summary",
                    ["Department", "Headcount", "Monthly Gross (INR)"],
                    deptTotals.Select(d => (IReadOnlyList<string>)[d.Dept, d.Count.ToString(), $"₹{d.GrossInr:N0}"]).ToList());
            }

            summaryParts.Add($"HRMS has {employees.Count} active staff (₹{totalMonthlyPayroll:N0}/mo gross) and {leaves.Count(l => l.Status == "Pending")} pending leave request(s).");
        }

        if (summaryParts.Count == 0)
        {
            summaryParts.Add($"Ready to help with {role} scope data.");
        }

        slides.Add(new RagSlideItem(
            "Executive Snapshot",
            summaryParts,
            $"Scoped to {role} role permissions."));

        return new RagBundle(
            sb.ToString(),
            sources,
            charts.Take(3).ToList(),
            defaultTable,
            slides,
            string.Join(" ", summaryParts));
    }

    private async Task<RagBundle> BuildPatientSelfBundleAsync(CopilotQueryPlan plan, CancellationToken ct)
    {
        var sb = new StringBuilder();
        var sources = new List<RagSourceItem>();
        var charts = new List<RagChartItem>();
        var slides = new List<RagSlideItem>();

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
            .Take(MaxMatchedRows)
            .ToListAsync(ct);

        if (plan.PreAuthRefs.Count > 0)
        {
            var matchedExact = preAuths.Where(pa => plan.PreAuthRefs.Contains(pa.ReferenceNumber, StringComparer.OrdinalIgnoreCase)).ToList();
            if (matchedExact.Count > 0)
            {
                preAuths = matchedExact.Concat(preAuths.Except(matchedExact)).Take(MaxMatchedRows).ToList();
            }
        }

        sources.Add(new RagSourceItem("patient", "Your Patient Profile", 1));
        sources.Add(new RagSourceItem("preauth", "Your Pre-Authorizations", preAuths.Count));

        sb.AppendLine($"Patient: {patient.FirstName} {patient.LastName} (MRN: {patient.MRN}), DOB: {patient.DateOfBirth:yyyy-MM-dd}, Gender: {patient.Gender}, Blood Group: {patient.BloodGroup ?? "N/A"}, Insurance: {patient.Insurance.PrimaryProvider ?? "N/A"}, Allergies: {patient.Allergies ?? "None reported"}");
        foreach (var pa in preAuths)
        {
            sb.AppendLine($"- PreAuth {pa.ReferenceNumber}: {pa.ProcedureCode} ({pa.ProcedureDescription}) | Status: {pa.Status} | Urgency: {pa.UrgencyLevel} | Requested: {pa.RequestedServiceDate:yyyy-MM-dd}");
        }

        var grouped = preAuths.GroupBy(p => p.Status).OrderBy(g => g.Key).ToList();
        if (grouped.Count > 0)
        {
            charts.Add(new RagChartItem(
                "Your Pre-Authorizations by Status",
                "pie",
                "Live from SQL Server",
                grouped.Select(g => g.Key).ToList(),
                grouped.Select(g => (double)g.Count()).ToList(),
                "requests"));
        }

        var defaultTable = preAuths.Count > 0
            ? new RagTableItem(
                "Your Pre-Authorization History",
                ["Reference", "Procedure", "Status", "Urgency", "Service Date"],
                preAuths.Select(pa => (IReadOnlyList<string>)[
                    pa.ReferenceNumber,
                    pa.ProcedureCode,
                    pa.Status,
                    pa.UrgencyLevel,
                    pa.RequestedServiceDate.ToString("yyyy-MM-dd")
                ]).ToList())
            : null;

        slides.Add(new RagSlideItem(
            "My Health Summary",
            [
                $"Patient: {patient.FirstName} {patient.LastName} ({patient.MRN})",
                $"Pre-Authorizations on file: {preAuths.Count}",
                $"Insurance: {patient.Insurance.PrimaryProvider ?? "N/A"}"
            ],
            null));

        return new RagBundle(
            sb.ToString(),
            sources,
            charts,
            defaultTable,
            slides,
            $"Found your chart ({patient.MRN}) and {preAuths.Count} pre-authorization request(s).");
    }

    /// <summary>
    /// Computes deterministic IDF-lite rarity weights for each search term over the fetched candidate slice.
    /// Terms appearing in fewer candidates receive a mild boost (range 1.0 to 1.65); terms appearing in
    /// every candidate remain at weight 1.0.
    /// </summary>
    /// <param name="terms">Filtered search terms extracted from the query.</param>
    /// <param name="candidateDocuments">Combined searchable text for each candidate row in the fetched slice.</param>
    /// <returns>Case-insensitive map from term to rarity multiplier.</returns>
    public static Dictionary<string, double> ComputeTermRarityWeights(
        IReadOnlyList<string> terms,
        IReadOnlyList<string> candidateDocuments)
    {
        var weights = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        if (terms.Count == 0)
        {
            return weights;
        }

        var totalDocs = candidateDocuments.Count;
        if (totalDocs <= 1)
        {
            foreach (var t in terms)
            {
                weights[t] = 1.0;
            }
            return weights;
        }

        var denom = Math.Log(totalDocs + 1.0);
        foreach (var term in terms)
        {
            var docFreq = 0;
            for (var i = 0; i < totalDocs; i++)
            {
                if (candidateDocuments[i].Contains(term, StringComparison.OrdinalIgnoreCase))
                {
                    docFreq++;
                }
            }

            var ratio = docFreq == 0
                ? 1.0
                : Math.Log((totalDocs + 1.0) / (docFreq + 1.0)) / denom;
            weights[term] = 1.0 + (0.65 * Math.Clamp(ratio, 0.0, 1.0));
        }

        return weights;
    }

    /// <summary>
    /// Computes a deterministic weighted lexical score for a single field against <paramref name="term"/>.
    /// Exact field equality scores highest (2.25x for identifiers, 2.0x otherwise), whole-word boundary matches
    /// outrank plain substrings (1.65x/1.5x vs 1.0x), and the score is scaled by <paramref name="rarityWeight"/>.
    /// </summary>
    /// <param name="fieldValue">Candidate field text to inspect.</param>
    /// <param name="term">Search term to match case-insensitively.</param>
    /// <param name="baseWeight">Base field importance weight.</param>
    /// <param name="rarityWeight">Optional IDF-lite rarity multiplier (defaults to 1.0).</param>
    /// <param name="isIdentifier">True for exact identifier fields (MRN, reference number, code).</param>
    /// <returns>Weighted lexical score, or 0 when the field does not match.</returns>
    public static double ComputeTokenScore(
        string? fieldValue,
        string term,
        double baseWeight,
        double rarityWeight = 1.0,
        bool isIdentifier = false)
    {
        if (string.IsNullOrWhiteSpace(fieldValue) || string.IsNullOrWhiteSpace(term) || baseWeight <= 0.0)
        {
            return 0.0;
        }

        var field = fieldValue.Trim();
        var needle = term.Trim();
        if (field.Length == 0 || needle.Length == 0)
        {
            return 0.0;
        }

        var matchMultiplier = 0.0;
        if (string.Equals(field, needle, StringComparison.OrdinalIgnoreCase))
        {
            matchMultiplier = isIdentifier ? 2.25 : 2.0;
        }
        else if (ContainsWholeWord(field, needle))
        {
            matchMultiplier = isIdentifier ? 1.65 : 1.5;
        }
        else if (field.Contains(needle, StringComparison.OrdinalIgnoreCase))
        {
            matchMultiplier = 1.0;
        }

        if (matchMultiplier <= 0.0)
        {
            return 0.0;
        }

        var safeRarity = rarityWeight > 0.0 ? rarityWeight : 1.0;
        return baseWeight * matchMultiplier * safeRarity;
    }

    private static List<Patient> ScoreAndMergePatients(
        List<Patient> exact,
        List<Patient> candidates,
        IReadOnlyList<string> terms,
        bool includeClinical)
    {
        var seen = new HashSet<Guid>();
        var result = new List<Patient>(MaxMatchedRows);

        foreach (var p in exact)
        {
            if (seen.Add(p.PatientId))
            {
                result.Add(p);
            }
        }

        var unseen = candidates.Where(p => !seen.Contains(p.PatientId)).ToList();
        var rarityWeights = terms.Count > 0 && unseen.Count > 0
            ? ComputeTermRarityWeights(
                terms,
                unseen.Select(p => includeClinical
                    ? $"{p.MRN} {p.FirstName} {p.LastName} {p.Insurance.PrimaryProvider} {p.Allergies} {p.BloodGroup}"
                    : $"{p.MRN} {p.FirstName} {p.LastName} {p.Insurance.PrimaryProvider}").ToList())
            : new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);

        var ranked = unseen
            .Select(p =>
            {
                var score = 0.0;
                foreach (var t in terms)
                {
                    var rarity = rarityWeights.GetValueOrDefault(t, 1.0);
                    score += ComputeTokenScore(p.MRN, t, 10.0, rarity, isIdentifier: true);
                    score += ComputeTokenScore(p.FirstName, t, 5.0, rarity);
                    score += ComputeTokenScore(p.LastName, t, 5.0, rarity);
                    score += ComputeTokenScore(p.Insurance.PrimaryProvider, t, 3.0, rarity);
                    if (includeClinical)
                    {
                        score += ComputeTokenScore(p.Allergies, t, 4.0, rarity);
                        score += ComputeTokenScore(p.BloodGroup, t, 3.0, rarity);
                    }
                }
                return new { Patient = p, Score = score };
            })
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Patient.CreatedAt)
            .Select(x => x.Patient);

        foreach (var p in ranked)
        {
            if (result.Count >= MaxMatchedRows) break;
            if (seen.Add(p.PatientId))
            {
                result.Add(p);
            }
        }

        return result;
    }

    private static List<PreAuthorization> ScoreAndMergePreAuths(
        List<PreAuthorization> exact,
        List<PreAuthorization> urgent,
        List<PreAuthorization> candidates,
        IReadOnlyList<string> terms)
    {
        var seen = new HashSet<Guid>();
        var result = new List<PreAuthorization>(MaxMatchedRows);

        foreach (var pa in exact)
        {
            if (seen.Add(pa.PreAuthId)) result.Add(pa);
        }

        var unseen = candidates.Where(pa => !seen.Contains(pa.PreAuthId)).ToList();
        var rarityWeights = terms.Count > 0 && unseen.Count > 0
            ? ComputeTermRarityWeights(
                terms,
                unseen.Select(pa =>
                    $"{pa.ReferenceNumber} {pa.Patient.MRN} {pa.Patient.FirstName} {pa.Patient.LastName} {pa.ProcedureCode} {pa.ProcedureDescription} {pa.DiagnosisCode} {pa.DiagnosisDescription} {pa.Status} {pa.UrgencyLevel} {pa.InsuranceProvider}").ToList())
            : new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);

        var ranked = unseen
            .Select(pa =>
            {
                var score = 0.0;
                foreach (var t in terms)
                {
                    var rarity = rarityWeights.GetValueOrDefault(t, 1.0);
                    score += ComputeTokenScore(pa.ReferenceNumber, t, 10.0, rarity, isIdentifier: true);
                    score += ComputeTokenScore(pa.Patient.MRN, t, 8.0, rarity, isIdentifier: true);
                    score += ComputeTokenScore(pa.Patient.FirstName, t, 5.0, rarity);
                    score += ComputeTokenScore(pa.Patient.LastName, t, 5.0, rarity);
                    score += ComputeTokenScore(pa.ProcedureCode, t, 5.0, rarity, isIdentifier: true);
                    score += ComputeTokenScore(pa.ProcedureDescription, t, 3.0, rarity);
                    score += ComputeTokenScore(pa.DiagnosisCode, t, 5.0, rarity, isIdentifier: true);
                    score += ComputeTokenScore(pa.DiagnosisDescription, t, 3.0, rarity);
                    score += ComputeTokenScore(pa.Status, t, 4.0, rarity);
                    score += ComputeTokenScore(pa.UrgencyLevel, t, 4.0, rarity);
                    score += ComputeTokenScore(pa.InsuranceProvider, t, 3.0, rarity);
                }
                return new { PreAuth = pa, Score = score };
            })
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.PreAuth.CreatedAt)
            .Select(x => x.PreAuth);

        foreach (var pa in ranked)
        {
            if (result.Count >= MaxMatchedRows) break;
            if (seen.Add(pa.PreAuthId)) result.Add(pa);
        }

        foreach (var pa in urgent)
        {
            if (result.Count >= MaxMatchedRows) break;
            if (seen.Add(pa.PreAuthId)) result.Add(pa);
        }

        return result;
    }

    private static List<HrmsEmployeeDto> ScoreEmployees(
        IReadOnlyList<HrmsEmployeeDto> allEmployees,
        IReadOnlyList<string> exactCodes,
        IReadOnlyList<string> terms)
    {
        var seen = new HashSet<int>();
        var result = new List<HrmsEmployeeDto>(MaxMatchedRows);

        foreach (var e in allEmployees.Where(e => exactCodes.Contains(e.EmployeeCode, StringComparer.OrdinalIgnoreCase)))
        {
            if (seen.Add(e.EmployeeId)) result.Add(e);
        }

        if (terms.Count > 0)
        {
            var unseen = allEmployees.Where(e => !seen.Contains(e.EmployeeId)).ToList();
            var rarityWeights = unseen.Count > 0
                ? ComputeTermRarityWeights(
                    terms,
                    unseen.Select(e => $"{e.EmployeeCode} {e.FullName} {e.DepartmentName} {e.RoleTitle} {e.ShiftType}").ToList())
                : new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);

            var ranked = unseen
                .Select(e =>
                {
                    var score = 0.0;
                    foreach (var t in terms)
                    {
                        var rarity = rarityWeights.GetValueOrDefault(t, 1.0);
                        score += ComputeTokenScore(e.EmployeeCode, t, 10.0, rarity, isIdentifier: true);
                        score += ComputeTokenScore(e.FullName, t, 6.0, rarity);
                        score += ComputeTokenScore(e.DepartmentName, t, 4.0, rarity);
                        score += ComputeTokenScore(e.RoleTitle, t, 4.0, rarity);
                        score += ComputeTokenScore(e.ShiftType, t, 3.0, rarity);
                    }
                    return new { Emp = e, Score = score };
                })
                .Where(x => x.Score > 0.0)
                .OrderByDescending(x => x.Score)
                .ThenBy(x => x.Emp.EmployeeCode)
                .Select(x => x.Emp);

            foreach (var e in ranked)
            {
                if (result.Count >= MaxMatchedRows) break;
                if (seen.Add(e.EmployeeId)) result.Add(e);
            }
        }

        foreach (var e in allEmployees)
        {
            if (result.Count >= MaxMatchedRows) break;
            if (seen.Add(e.EmployeeId)) result.Add(e);
        }

        return result;
    }

    private static List<HrmsLeaveDto> ScoreLeaves(
        IReadOnlyList<HrmsLeaveDto> leaves,
        IReadOnlyList<int> exactIds,
        IReadOnlyList<string> exactCodes,
        IReadOnlyList<string> terms)
    {
        var seen = new HashSet<int>();
        var result = new List<HrmsLeaveDto>(MaxMatchedRows);

        foreach (var l in leaves.Where(l =>
                     exactIds.Contains(l.LeaveRequestId) ||
                     exactCodes.Contains(l.EmployeeCode, StringComparer.OrdinalIgnoreCase)))
        {
            if (seen.Add(l.LeaveRequestId)) result.Add(l);
        }

        foreach (var l in leaves.Where(l => string.Equals(l.Status, "Pending", StringComparison.OrdinalIgnoreCase)))
        {
            if (result.Count >= MaxMatchedRows) break;
            if (seen.Add(l.LeaveRequestId)) result.Add(l);
        }

        if (terms.Count > 0)
        {
            var unseen = leaves.Where(l => !seen.Contains(l.LeaveRequestId)).ToList();
            var rarityWeights = unseen.Count > 0
                ? ComputeTermRarityWeights(
                    terms,
                    unseen.Select(l => $"{l.EmployeeCode} {l.EmployeeName} {l.LeaveType} {l.Status} {l.Reason}").ToList())
                : new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);

            var ranked = unseen
                .Select(l =>
                {
                    var score = 0.0;
                    foreach (var t in terms)
                    {
                        var rarity = rarityWeights.GetValueOrDefault(t, 1.0);
                        score += ComputeTokenScore(l.EmployeeName, t, 6.0, rarity);
                        score += ComputeTokenScore(l.EmployeeCode, t, 8.0, rarity, isIdentifier: true);
                        score += ComputeTokenScore(l.LeaveType, t, 4.0, rarity);
                        score += ComputeTokenScore(l.Status, t, 4.0, rarity);
                        score += ComputeTokenScore(l.Reason, t, 3.0, rarity);
                    }
                    return new { Leave = l, Score = score };
                })
                .Where(x => x.Score > 0.0)
                .OrderByDescending(x => x.Score)
                .Select(x => x.Leave);

            foreach (var l in ranked)
            {
                if (result.Count >= MaxMatchedRows) break;
                if (seen.Add(l.LeaveRequestId)) result.Add(l);
            }
        }

        foreach (var l in leaves)
        {
            if (result.Count >= MaxMatchedRows) break;
            if (seen.Add(l.LeaveRequestId)) result.Add(l);
        }

        return result;
    }

    private static bool ContainsWholeWord(string text, string term)
    {
        var searchStart = 0;
        while (searchStart <= text.Length - term.Length)
        {
            var idx = text.IndexOf(term, searchStart, StringComparison.OrdinalIgnoreCase);
            if (idx < 0)
            {
                return false;
            }

            var leftOk = idx == 0 || !IsWordChar(text[idx - 1]);
            var rightIdx = idx + term.Length;
            var rightOk = rightIdx >= text.Length || !IsWordChar(text[rightIdx]);
            if (leftOk && rightOk)
            {
                return true;
            }

            searchStart = idx + 1;
        }

        return false;
    }

    private static bool IsWordChar(char c) => char.IsLetterOrDigit(c) || c == '_';

    private static bool IsCasualGreeting(string lower)
    {
        if (lower.Length > 72) return false;

        string[] exactOrPrefix =
        [
            "hi", "hii", "hiii", "hello", "hey", "heya", "yo", "sup",
            "good morning", "good afternoon", "good evening", "good night",
            "thanks", "thank you", "thx", "ty", "ok", "okay", "cool", "nice", "great",
            "how are you", "who are you", "what can you do", "help",
            "test", "testing", "ping", "hello world"
        ];

        var stripped = lower.Trim(' ', '!', '?', '.', ',');
        if (exactOrPrefix.Contains(stripped)) return true;

        if (stripped.StartsWith("hi ") || stripped.StartsWith("hello ") || stripped.StartsWith("hey ") || stripped.StartsWith("thanks "))
        {
            var words = stripped.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (words.Length <= 7) return true;
        }

        return false;
    }

    private static bool IsReadOnlyQuestion(string lower)
    {
        string[] readPrefixes = ["how many", "who ", "what ", "which ", "when ", "where ", "why ", "is there", "are there", "show me ", "list ", "find ", "get ", "summarize", "summary", "explain", "do you have"];
        return readPrefixes.Any(p => lower.StartsWith(p, StringComparison.OrdinalIgnoreCase)) &&
               !ContainsAny(lower, [
                   "can you create", "can you update", "can you edit", "can you change", "can you modify",
                   "can you approve", "can you reject", "can you deny", "can you delete", "can you deactivate",
                   "can you register", "can you onboard", "can you hire", "can you mark", "can you add",
                   "can you submit", "can you export", "can you lock", "can you unlock", "can you finalize",
                   "please create", "please update", "please edit", "please change", "please approve",
                   "please reject", "please delete", "please deactivate", "please register", "please mark",
                   "please export", "and approve", "and reject", "and update", "and edit", "and create",
                   "and register", "and delete", "and deactivate", "and mark", "and open", "then approve",
                   "then update", "then create", "then submit"
               ]);
    }

    private static List<string> ExtractSearchTerms(string prompt) =>
        prompt
            .Split([' ', ',', '.', '?', '!', ':', ';', '\n', '\r', '\t', '(', ')', '"', '\''], StringSplitOptions.RemoveEmptyEntries)
            .Select(w => w.Trim().Trim(SearchTermTrimChars))
            .Where(w => w.Length >= MinSearchTermLength && !StopWords.Contains(w) && w.Any(char.IsLetterOrDigit))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(10)
            .ToList();

    private static string NormalizeMemoryCategory(string? category) =>
        category?.Trim().ToLowerInvariant() switch
        {
            CopilotMemory.CategoryPreference => CopilotMemory.CategoryPreference,
            CopilotMemory.CategoryFact => CopilotMemory.CategoryFact,
            CopilotMemory.CategoryWorkflow => CopilotMemory.CategoryWorkflow,
            _ => CopilotMemory.CategoryNote
        };

    private static string NormalizeForComparison(string text) =>
        string.Join(' ', text.ToLowerInvariant().Split([' ', '\t', '\r', '\n', '.', ',', ';', ':', '!', '?'], StringSplitOptions.RemoveEmptyEntries));

    private static bool ContainsAny(string text, IReadOnlyList<string> terms) =>
        terms.Any(t => text.Contains(t, StringComparison.OrdinalIgnoreCase));
}

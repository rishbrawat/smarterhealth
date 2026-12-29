using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services;

/// <summary>
/// Gemini native function-calling declarations, deterministic server-side slash command parsing,
/// and fallback sanitization for leaked <c>[ACTION: ...]</c> pseudo-tags in non-compliant model text.
/// </summary>
public static partial class CopilotTools
{
    /// <summary>Outcome produced when parsing a leading <c>/</c> slash command.</summary>
    public sealed record SlashCommandResult(
        string Reply,
        string ReportTitle,
        CopilotActionProposalDto? ProposedAction = null,
        string? MemoryCategory = null,
        string? MemoryContent = null,
        bool IsError = false);

    /// <summary>Outcome produced when sanitizing or recovering a leaked <c>[ACTION: ...]</c> pseudo-tag from non-compliant model text.</summary>
    public sealed record LeakedActionResult(
        string CleanedReply,
        CopilotActionProposalDto? ProposedAction);

    private sealed record ToolParamSpec(string Key, string Type, string Description, string[]? Enum = null);

    private sealed record ToolSpec(
        string ActionType,
        string FunctionName,
        string Description,
        ToolParamSpec[] Parameters,
        string[] Required);

    private sealed record SlashCommandSpec(
        string Command,
        string Label,
        string Description,
        string Usage,
        string? ActionType,
        bool IsMemory = false,
        bool IsHelp = false);

    private static readonly ToolSpec[] ToolSpecs =
    [
        new(
            CopilotActionCatalog.PreAuthCreate,
            "preauth_create",
            "Propose creating a new insurance pre-authorization request for a patient. Always requires user confirmation.",
            [
                new("patientId", "STRING", "Patient GUID if known."),
                new("mrn", "STRING", "Patient MRN (e.g. MRN-2026-0001)."),
                new("procedureCode", "STRING", "CPT/HCPCS procedure code (e.g. 72148)."),
                new("procedureDescription", "STRING", "Procedure description."),
                new("diagnosisCode", "STRING", "ICD-10 diagnosis code (e.g. M54.5)."),
                new("diagnosisDescription", "STRING", "Diagnosis description."),
                new("urgencyLevel", "STRING", "Urgency level.", ["Routine", "Urgent", "Emergent"]),
                new("requestedServiceDate", "STRING", "Requested service date in yyyy-MM-dd format."),
                new("estimatedCost", "NUMBER", "Estimated cost in USD ($)."),
                new("clinicalNotes", "STRING", "Clinical justification / notes."),
                new("insuranceProvider", "STRING", "Insurance provider name."),
                new("policyNumber", "STRING", "Insurance policy number."),
                new("groupNumber", "STRING", "Insurance group number."),
                new("requestingPhysician", "STRING", "Requesting physician name."),
                new("facilityName", "STRING", "Facility name.")
            ],
            ["procedureCode", "procedureDescription", "diagnosisCode", "diagnosisDescription", "urgencyLevel", "requestedServiceDate"]),

        new(
            CopilotActionCatalog.PreAuthUpdateStatus,
            "preauth_update_status",
            "Propose updating the status of an existing pre-authorization request.",
            [
                new("preAuthId", "STRING", "Pre-authorization GUID."),
                new("referenceNumber", "STRING", "Pre-authorization reference number."),
                new("status", "STRING", "New status.", ["Submitted", "Under Review", "Approved", "Denied", "More Info Required"]),
                new("payerAuthorizationCode", "STRING", "Payer authorization code (required when Approved)."),
                new("reviewerNotes", "STRING", "Reviewer notes (required when Denied or More Info Required).")
            ],
            ["status"]),

        new(
            CopilotActionCatalog.PatientRegister,
            "patient_register",
            "Propose registering a new patient chart.",
            [
                new("firstName", "STRING", "First name."),
                new("middleName", "STRING", "Middle name."),
                new("lastName", "STRING", "Last name."),
                new("dateOfBirth", "STRING", "Date of birth in yyyy-MM-dd format."),
                new("gender", "STRING", "Gender.", ["Male", "Female", "Non-Binary", "Other", "Prefer Not to Say"]),
                new("maritalStatus", "STRING", "Marital status."),
                new("preferredLanguage", "STRING", "Preferred language."),
                new("phone", "STRING", "Primary phone number."),
                new("alternatePhone", "STRING", "Alternate phone number."),
                new("email", "STRING", "Email address."),
                new("bloodGroup", "STRING", "Blood group (e.g. O+, A-)."),
                new("addressLine1", "STRING", "Street address line 1."),
                new("addressLine2", "STRING", "Street address line 2."),
                new("city", "STRING", "City."),
                new("stateProvince", "STRING", "State or province."),
                new("postalCode", "STRING", "Postal / ZIP code."),
                new("country", "STRING", "Country."),
                new("emergencyContactName", "STRING", "Emergency contact full name."),
                new("emergencyContactPhone", "STRING", "Emergency contact phone."),
                new("emergencyContactRelation", "STRING", "Emergency contact relationship."),
                new("allergies", "STRING", "Known allergies."),
                new("primaryInsuranceProvider", "STRING", "Primary insurance provider."),
                new("insurancePolicyNumber", "STRING", "Insurance policy number."),
                new("insuranceGroupNumber", "STRING", "Insurance group number.")
            ],
            ["firstName", "lastName", "dateOfBirth", "gender"]),

        new(
            CopilotActionCatalog.PatientUpdate,
            "patient_update",
            "Propose updating an existing patient chart while preserving unmentioned fields.",
            [
                new("patientId", "STRING", "Patient GUID."),
                new("mrn", "STRING", "Patient MRN."),
                new("firstName", "STRING", "First name."),
                new("middleName", "STRING", "Middle name."),
                new("lastName", "STRING", "Last name."),
                new("dateOfBirth", "STRING", "Date of birth in yyyy-MM-dd format."),
                new("gender", "STRING", "Gender.", ["Male", "Female", "Non-Binary", "Other", "Prefer Not to Say"]),
                new("maritalStatus", "STRING", "Marital status."),
                new("preferredLanguage", "STRING", "Preferred language."),
                new("phone", "STRING", "Phone number."),
                new("alternatePhone", "STRING", "Alternate phone number."),
                new("email", "STRING", "Email address."),
                new("bloodGroup", "STRING", "Blood group."),
                new("addressLine1", "STRING", "Address line 1."),
                new("addressLine2", "STRING", "Address line 2."),
                new("city", "STRING", "City."),
                new("stateProvince", "STRING", "State or province."),
                new("postalCode", "STRING", "Postal / ZIP code."),
                new("country", "STRING", "Country."),
                new("emergencyContactName", "STRING", "Emergency contact name."),
                new("emergencyContactPhone", "STRING", "Emergency contact phone."),
                new("emergencyContactRelation", "STRING", "Emergency contact relation."),
                new("allergies", "STRING", "Known allergies."),
                new("primaryInsuranceProvider", "STRING", "Insurance provider."),
                new("insurancePolicyNumber", "STRING", "Policy number."),
                new("insuranceGroupNumber", "STRING", "Group number.")
            ],
            []),

        new(
            CopilotActionCatalog.PatientDeactivate,
            "patient_deactivate",
            "Propose deactivating (archiving) an active patient chart. High risk.",
            [
                new("patientId", "STRING", "Patient GUID."),
                new("mrn", "STRING", "Patient MRN.")
            ],
            []),

        new(
            CopilotActionCatalog.HrmsEmployeeCreate,
            "hrms_employee_create",
            "Propose creating a new HRMS employee record (Admin only). Always use this tool when creating or modifying a pending new employee proposal.",
            [
                new("fullName", "STRING", "Employee full name (2-150 chars)."),
                new("departmentName", "STRING", "Department name (e.g. Nursing, Administration, ICU, Cardiology)."),
                new("roleTitle", "STRING", "Job role or title (e.g. Nurse, Admin, Physician)."),
                new("shiftType", "STRING", "Shift type.", ["Day", "Night"]),
                new("monthlyGross", "NUMBER", "Monthly gross salary in USD ($, numeric, > 0)."),
                new("employeeCode", "STRING", "Optional employee code (auto-assigned if omitted)."),
                new("email", "STRING", "Optional work email."),
                new("phone", "STRING", "Optional phone number."),
                new("joiningDate", "STRING", "Optional joining date (yyyy-MM-dd).")
            ],
            ["fullName", "departmentName", "roleTitle", "shiftType", "monthlyGross"]),

        new(
            CopilotActionCatalog.HrmsEmployeeUpdate,
            "hrms_employee_update",
            "Propose updating an existing HRMS employee record while preserving unmentioned fields (Admin only).",
            [
                new("employeeCode", "STRING", "Employee code (e.g. E101)."),
                new("employeeId", "STRING", "Employee GUID or ID."),
                new("fullName", "STRING", "Full name."),
                new("departmentName", "STRING", "Department name."),
                new("roleTitle", "STRING", "Role title."),
                new("shiftType", "STRING", "Shift type.", ["Day", "Night"]),
                new("monthlyGross", "NUMBER", "Monthly gross salary in USD ($)."),
                new("email", "STRING", "Email address."),
                new("phone", "STRING", "Phone number."),
                new("joiningDate", "STRING", "Joining date (yyyy-MM-dd).")
            ],
            []),

        new(
            CopilotActionCatalog.HrmsLeaveCreate,
            "hrms_leave_create",
            "Propose submitting a new HRMS leave request (Admin only).",
            [
                new("empId", "STRING", "Employee code (e.g. E101)."),
                new("type", "STRING", "Leave type.", ["Sick", "Casual", "Earned", "Unpaid"]),
                new("from", "STRING", "Start date in yyyy-MM-dd format."),
                new("to", "STRING", "End date in yyyy-MM-dd format."),
                new("reason", "STRING", "Reason for leave (1-300 chars).")
            ],
            ["empId", "type", "from", "to", "reason"]),

        new(
            CopilotActionCatalog.HrmsLeaveDecide,
            "hrms_leave_decide",
            "Propose approving or rejecting an HRMS leave request (Admin only).",
            [
                new("leaveRequestId", "INTEGER", "Leave request numeric ID."),
                new("approved", "BOOLEAN", "true to approve, false to reject.")
            ],
            ["leaveRequestId", "approved"]),

        new(
            CopilotActionCatalog.HrmsAttendanceUpsert,
            "hrms_attendance_upsert",
            "Propose recording or updating a single HRMS attendance entry (Admin only).",
            [
                new("employeeCode", "STRING", "Employee code (e.g. E101)."),
                new("date", "STRING", "Date in yyyy-MM-dd format (not Sunday, not future)."),
                new("st", "STRING", "Attendance status code.", ["P", "A", "H", "L", "WO", "HO"]),
                new("inT", "NUMBER", "Optional check-in hour (0-23.99)."),
                new("out", "NUMBER", "Optional check-out hour (0-23.99)."),
                new("hrs", "NUMBER", "Optional hours worked (0-24)."),
                new("late", "BOOLEAN", "Optional late flag.")
            ],
            ["employeeCode", "date", "st"]),

        new(
            CopilotActionCatalog.HrmsPayrollUpdateStatus,
            "hrms_payroll_update_status",
            "Propose updating payroll workflow status for a month (Admin only, high risk).",
            [
                new("payMonth", "STRING", "Payroll month in YYYY-MM format."),
                new("status", "STRING", "Target payroll status.", ["draft", "locked", "approved", "paid"])
            ],
            ["payMonth", "status"]),

        new(
            CopilotActionCatalog.PatientBulkRegister,
            "patient_bulk_register",
            "Propose registering multiple patients at once from a JSON array (up to 50).",
            [
                new("itemsJson", "STRING", "JSON array string of patient objects.")
            ],
            ["itemsJson"]),

        new(
            CopilotActionCatalog.HrmsEmployeeBulkCreate,
            "hrms_employee_bulk_create",
            "Propose creating multiple HRMS employees at once from a JSON array (Admin only, up to 50).",
            [
                new("itemsJson", "STRING", "JSON array string of employee objects.")
            ],
            ["itemsJson"]),

        new(
            CopilotActionCatalog.HrmsAttendanceBulkUpsert,
            "hrms_attendance_bulk_upsert",
            "Propose upserting multiple HRMS attendance records from a JSON array (Admin only, up to 200).",
            [
                new("itemsJson", "STRING", "JSON array string of attendance objects.")
            ],
            ["itemsJson"]),

        new(
            CopilotActionCatalog.AdminUserRegister,
            "admin_user_register",
            "Propose provisioning a new SmarterHealth login account (Admin only, high risk).",
            [
                new("fullName", "STRING", "Full name."),
                new("email", "STRING", "Email address."),
                new("password", "STRING", "Initial password (min 8 chars; never repeat in reply)."),
                new("role", "STRING", "Account role.", ["Admin", "Doctor", "FrontDesk", "Patient"]),
                new("department", "STRING", "Optional department.")
            ],
            ["fullName", "email", "password", "role"]),

        new(
            CopilotActionCatalog.AdminUserUpdateRole,
            "admin_user_update_role",
            "Propose changing an existing SmarterHealth account's role or department (Admin only, high risk).",
            [
                new("email", "STRING", "User email address."),
                new("role", "STRING", "New account role.", ["Admin", "Doctor", "FrontDesk", "Patient"]),
                new("department", "STRING", "Optional updated department.")
            ],
            ["email", "role"]),

        new(
            CopilotActionCatalog.AdminUserSetStatus,
            "admin_user_set_status",
            "Propose activating or deactivating an existing SmarterHealth account (Admin only, high risk).",
            [
                new("email", "STRING", "User email address."),
                new("isActive", "STRING", "Account status (true = active, false = deactivated).", ["true", "false"])
            ],
            ["email", "isActive"]),

        new(
            CopilotActionCatalog.ExportBulk,
            "export_bulk",
            "Propose preparing a role-scoped full-database CSV, JSON, Excel (XLSX), or PDF export.",
            [
                new("dataset", "STRING", "Dataset name (e.g. patients, preauths, hrms_employees, hrms_attendance, hrms_payroll, my_records)."),
                new("format", "STRING", "Export format.", ["csv", "json", "xlsx", "pdf"])
            ],
            ["dataset", "format"])
    ];

    private static readonly Dictionary<string, ToolSpec> ByFunctionName =
        ToolSpecs.ToDictionary(s => s.FunctionName, StringComparer.OrdinalIgnoreCase);

    private static readonly Dictionary<string, ToolSpec> ByActionType =
        ToolSpecs.ToDictionary(s => s.ActionType, StringComparer.OrdinalIgnoreCase);

    private static readonly SlashCommandSpec[] SlashSpecs =
    [
        new("/help", "Help", "Show available slash commands for your current role and settings.", "/help", null, IsHelp: true),
        new("/add-employee", "Add Employee", "Create a new HRMS staff record (confirmation required).", "/add-employee name=\"Jane Doe\" dept=\"Nursing\" role=\"Nurse\" shift=\"Day\" gross=8500", CopilotActionCatalog.HrmsEmployeeCreate),
        new("/register-patient", "Register Patient", "Register a new patient chart (confirmation required).", "/register-patient firstName=\"John\" lastName=\"Doe\" dob=\"1990-01-15\" gender=\"Male\" phone=\"555-0100\"", CopilotActionCatalog.PatientRegister),
        new("/update-patient", "Update Patient", "Update an existing patient's fields (confirmation required).", "/update-patient mrn=\"MRN-...\" phone=\"555-0199\"", CopilotActionCatalog.PatientUpdate),
        new("/create-preauth", "Create Pre-Auth", "Submit a new insurance pre-authorization (confirmation required).", "/create-preauth mrn=\"MRN-...\" cpt=\"72148\" cptDesc=\"Lumbar Spine MRI\" icd=\"M54.5\" icdDesc=\"Low back pain\" urgency=\"Routine\" date=\"YYYY-MM-DD\"", CopilotActionCatalog.PreAuthCreate),
        new("/update-preauth", "Update Pre-Auth", "Update a pre-authorization status (confirmation required).", "/update-preauth preAuthId=\"...\" status=\"Approved\" code=\"AUTH-123\" notes=\"Meets criteria\"", CopilotActionCatalog.PreAuthUpdateStatus),
        new("/mark-attendance", "Mark Attendance", "Record or update an employee's attendance (confirmation required).", "/mark-attendance empId=\"E101\" date=\"YYYY-MM-DD\" status=\"P\"", CopilotActionCatalog.HrmsAttendanceUpsert),
        new("/apply-leave", "Apply Leave", "Submit a new HRMS leave request (confirmation required).", "/apply-leave empId=\"E101\" type=\"Casual\" from=\"YYYY-MM-DD\" to=\"YYYY-MM-DD\" reason=\"Personal errand\"", CopilotActionCatalog.HrmsLeaveCreate),
        new("/decide-leave", "Decide Leave", "Approve or reject a leave request (confirmation required).", "/decide-leave leaveId=1 approved=true", CopilotActionCatalog.HrmsLeaveDecide),
        new("/set-payroll", "Set Payroll Status", "Update payroll month workflow status (confirmation required).", "/set-payroll month=\"YYYY-MM\" status=\"locked\"", CopilotActionCatalog.HrmsPayrollUpdateStatus),
        new("/register-user", "Register User", "Create a new login account (Admin only, confirmation required).", "/register-user fullName=\"Jane Doe\" email=\"jane@clinic.org\" password=\"\" role=\"Doctor\" dept=\"Cardiology\"", CopilotActionCatalog.AdminUserRegister),
        new("/set-user-role", "Set User Role", "Change an existing user's role or department (Admin only, confirmation required).", "/set-user-role email=\"user@clinic.org\" role=\"Doctor\" dept=\"Cardiology\"", CopilotActionCatalog.AdminUserUpdateRole),
        new("/set-user-status", "Set User Status", "Activate or deactivate a login account (Admin only, confirmation required).", "/set-user-status email=\"user@clinic.org\" active=false", CopilotActionCatalog.AdminUserSetStatus),
        new("/remember", "Remember Note", "Save a persistent cross-chat memory note.", "/remember category=\"preference\" content=\"Always show salaries in USD ($)\"", null, IsMemory: true),
        new("/export", "Export Dataset", "Prepare a full-database CSV, JSON, Excel (XLSX), or PDF export (confirmation required).", "/export dataset=\"patients\" format=\"pdf\"", CopilotActionCatalog.ExportBulk)
    ];

    /// <summary>
    /// Builds the Gemini <c>tools</c> payload containing <c>functionDeclarations</c> only for write actions
    /// allowed for <paramref name="effectiveRole"/>. Returns an empty array when writes are disabled.
    /// </summary>
    public static object[] BuildGeminiToolsPayload(string? effectiveRole, bool writeAccessEnabled)
    {
        if (!writeAccessEnabled || string.IsNullOrWhiteSpace(effectiveRole))
        {
            return [];
        }

        var allowedSet = new HashSet<string>(
            CopilotActionCatalog.GetAllowedActionsForRole(effectiveRole),
            StringComparer.OrdinalIgnoreCase);

        if (allowedSet.Count == 0)
        {
            return [];
        }

        var declarations = new List<object>();
        foreach (var spec in ToolSpecs)
        {
            if (!allowedSet.Contains(spec.ActionType))
            {
                continue;
            }

            var props = new Dictionary<string, object>(StringComparer.Ordinal);
            foreach (var p in spec.Parameters)
            {
                if (p.Enum is { Length: > 0 })
                {
                    props[p.Key] = new
                    {
                        type = p.Type,
                        description = p.Description,
                        @enum = p.Enum
                    };
                }
                else
                {
                    props[p.Key] = new
                    {
                        type = p.Type,
                        description = p.Description
                    };
                }
            }

            object schema = spec.Required.Length > 0
                ? new { type = "OBJECT", properties = props, required = spec.Required }
                : new { type = "OBJECT", properties = props };

            declarations.Add(new
            {
                name = spec.FunctionName,
                description = spec.Description,
                parameters = schema
            });
        }

        return declarations.Count == 0 ? [] : [new { functionDeclarations = declarations }];
    }

    /// <summary>
    /// Converts a Gemini native <c>functionCall</c> into a validated, sanitized <see cref="CopilotActionProposalDto"/>.
    /// Accepts both underscore tool names (e.g. <c>hrms_employee_create</c>) and catalog dot names (e.g. <c>hrms.employee.create</c>).
    /// </summary>
    public static CopilotActionProposalDto? TryConvertFunctionCallToProposal(
        string? functionName,
        JsonElement args,
        string? effectiveRole)
    {
        if (string.IsNullOrWhiteSpace(functionName) || string.IsNullOrWhiteSpace(effectiveRole))
        {
            return null;
        }

        var trimmed = functionName.Trim();
        var actionType = ByFunctionName.TryGetValue(trimmed, out var byFn)
            ? byFn.ActionType
            : ByActionType.TryGetValue(trimmed, out var byAction)
                ? byAction.ActionType
                : trimmed;

        if (!CopilotActionCatalog.IsAllowed(actionType, effectiveRole))
        {
            return null;
        }

        var parameters = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (args.ValueKind == JsonValueKind.Object)
        {
            foreach (var prop in args.EnumerateObject())
            {
                var valueStr = prop.Value.ValueKind switch
                {
                    JsonValueKind.String => prop.Value.GetString(),
                    JsonValueKind.Number => prop.Value.GetRawText(),
                    JsonValueKind.True => "true",
                    JsonValueKind.False => "false",
                    JsonValueKind.Null or JsonValueKind.Undefined => null,
                    _ => prop.Value.GetRawText()
                };

                if (!string.IsNullOrWhiteSpace(valueStr))
                {
                    parameters[prop.Name.Trim()] = valueStr.Trim();
                }
            }
        }

        var rawProposal = new CopilotActionProposalDto(
            ActionId: Guid.NewGuid().ToString("N")[..12],
            ActionType: actionType,
            Title: string.Empty,
            Summary: string.Empty,
            RiskLevel: "medium",
            TargetId: null,
            RequiredScope: string.Empty,
            Fields: [],
            Parameters: parameters,
            Status: "Proposed");

        var sanitized = CopilotActionCatalog.SanitizeProposal(rawProposal, effectiveRole);
        if (sanitized is null || (sanitized.Fields.Count == 0 && string.IsNullOrWhiteSpace(sanitized.TargetId)))
        {
            return null;
        }

        return RedactPasswordDisplay(sanitized);
    }

    /// <summary>
    /// Fallback sanitizer for non-compliant model text that leaks pseudo-tags such as
    /// <c>[ACTION: hrms.employee.create | Name: tester3 | Role: Admin | Salary: $8,500/mo]</c>
    /// instead of emitting a native Gemini <c>functionCall</c>. Always strips the leaked tag from
    /// user-facing text and, when permitted, converts it into a validated <see cref="CopilotActionProposalDto"/>.
    /// </summary>
    public static LeakedActionResult? TryExtractLeakedActionTag(string? reply, string? effectiveRole, bool writeAccessEnabled = true)
    {
        if (string.IsNullOrWhiteSpace(reply))
        {
            return null;
        }

        var match = LeakedActionTagRegex().Match(reply);
        if (!match.Success)
        {
            return null;
        }

        var body = match.Groups[1].Value.Trim();
        var cleanedReply = LeakedActionTagRegex().Replace(reply, string.Empty).Trim();
        cleanedReply = MultiBlankLineRegex().Replace(cleanedReply, "\n\n").Trim();

        CopilotActionProposalDto? proposal = null;
        if (writeAccessEnabled && !string.IsNullOrWhiteSpace(effectiveRole))
        {
            var segments = body.Split('|', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (segments.Length > 0)
            {
                var actionToken = segments[0].Trim();
                var actionType = ByFunctionName.TryGetValue(actionToken, out var fnSpec)
                    ? fnSpec.ActionType
                    : actionToken;

                if (CopilotActionCatalog.IsAllowed(actionType, effectiveRole))
                {
                    var parameters = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    for (var i = 1; i < segments.Length; i++)
                    {
                        var kvMatch = KeyValueSegmentRegex().Match(segments[i]);
                        if (!kvMatch.Success) continue;
                        var key = kvMatch.Groups[1].Value.Trim();
                        var val = kvMatch.Groups[2].Value.Trim();
                        if (string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(val)) continue;
                        parameters[NormalizeLeakedKey(key)] = val;
                    }

                    var rawProposal = new CopilotActionProposalDto(
                        ActionId: Guid.NewGuid().ToString("N")[..12],
                        ActionType: actionType,
                        Title: string.Empty,
                        Summary: string.Empty,
                        RiskLevel: "medium",
                        TargetId: null,
                        RequiredScope: string.Empty,
                        Fields: [],
                        Parameters: parameters,
                        Status: "Proposed");

                    var sanitized = CopilotActionCatalog.SanitizeProposal(rawProposal, effectiveRole);
                    if (sanitized is not null && (sanitized.Fields.Count > 0 || !string.IsNullOrWhiteSpace(sanitized.TargetId)))
                    {
                        proposal = RedactPasswordDisplay(sanitized);
                    }
                }
            }
        }

        if (string.IsNullOrWhiteSpace(cleanedReply))
        {
            cleanedReply = proposal is not null
                ? $"I've prepared the **{proposal.Title}** confirmation card below. Please review the details and click **Confirm** to execute."
                : "I detected an action proposal format issue. Please provide the exact details or use a `/` slash command (type `/help` for options) so I can generate a proper confirmation card.";
        }

        return new LeakedActionResult(cleanedReply, proposal);
    }

    /// <summary>
    /// Deterministically parses a leading <c>/</c> slash command into either a validated confirmation card,
    /// a memory-save instruction, a role-scoped <c>/help</c> summary, or a clear validation error message.
    /// Returns <c>null</c> if <paramref name="prompt"/> does not start with <c>/</c>.
    /// </summary>
    public static SlashCommandResult? TryParseSlashCommand(
        string? prompt,
        string effectiveRole,
        bool writeAccessEnabled,
        bool memoryEnabled = true)
    {
        if (string.IsNullOrWhiteSpace(prompt))
        {
            return null;
        }

        var trimmed = prompt.Trim();
        if (!trimmed.StartsWith('/'))
        {
            return null;
        }

        var firstSpace = trimmed.IndexOfAny([' ', '\t', '\r', '\n']);
        var cmdToken = (firstSpace >= 0 ? trimmed[..firstSpace] : trimmed).ToLowerInvariant();
        var argText = firstSpace >= 0 ? trimmed[(firstSpace + 1)..].Trim() : string.Empty;

        var spec = SlashSpecs.FirstOrDefault(s => s.Command.Equals(cmdToken, StringComparison.OrdinalIgnoreCase));
        if (spec is null)
        {
            var available = GetAvailableCommandsForRole(effectiveRole, writeAccessEnabled, memoryEnabled)
                .Select(s => $"`{s.Command}`");
            return new SlashCommandResult(
                Reply: $"Unknown slash command `{cmdToken}`.\n\nAvailable commands for your role ({effectiveRole}): {string.Join(", ", available)}.\n\nType `/help` for full syntax examples.",
                ReportTitle: "Unknown Command",
                IsError: true);
        }

        if (spec.IsHelp)
        {
            return BuildHelpResult(effectiveRole, writeAccessEnabled, memoryEnabled);
        }

        if (spec.IsMemory)
        {
            return ParseRememberCommand(argText, memoryEnabled);
        }

        var actionType = spec.ActionType!;
        if (!writeAccessEnabled)
        {
            return new SlashCommandResult(
                Reply: $"Cannot run `{spec.Command}` because **Write Access** is currently disabled in your Scopilot Settings.",
                ReportTitle: "Write Access Disabled",
                IsError: true);
        }

        if (!CopilotActionCatalog.IsAllowed(actionType, effectiveRole))
        {
            return new SlashCommandResult(
                Reply: $"Access restricted: your current role/scope (**{effectiveRole}**) is not permitted to run `{spec.Command}`.",
                ReportTitle: "Access Restricted",
                IsError: true);
        }

        var args = ParseKeyValueArgs(argText);
        ApplySlashAliases(actionType, args);

        var missingError = ValidateSlashCommandArgs(spec, args, effectiveRole);
        if (missingError is not null)
        {
            return new SlashCommandResult(
                Reply: $"{missingError}\n\n**Usage:**\n```\n{spec.Usage}\n```",
                ReportTitle: $"{spec.Label} — Missing Parameters",
                IsError: true);
        }

        var rawProposal = new CopilotActionProposalDto(
            ActionId: Guid.NewGuid().ToString("N")[..12],
            ActionType: actionType,
            Title: spec.Label,
            Summary: string.Empty,
            RiskLevel: "medium",
            TargetId: null,
            RequiredScope: string.Empty,
            Fields: [],
            Parameters: args,
            Status: "Proposed");

        var sanitized = CopilotActionCatalog.SanitizeProposal(rawProposal, effectiveRole);
        if (sanitized is null || (sanitized.Fields.Count == 0 && string.IsNullOrWhiteSpace(sanitized.TargetId)))
        {
            return new SlashCommandResult(
                Reply: $"Could not build a valid **{spec.Label}** proposal from those parameters.\n\n**Usage:**\n```\n{spec.Usage}\n```",
                ReportTitle: $"{spec.Label} — Invalid Parameters",
                IsError: true);
        }

        sanitized = RedactPasswordDisplay(sanitized);

        return new SlashCommandResult(
            Reply: $"I've prepared the **{sanitized.Title}** confirmation card below from `{spec.Command}`. Review the details and click **Confirm** to execute.",
            ReportTitle: sanitized.Title,
            ProposedAction: sanitized);
    }

    private static SlashCommandResult BuildHelpResult(string effectiveRole, bool writeAccessEnabled, bool memoryEnabled)
    {
        var available = GetAvailableCommandsForRole(effectiveRole, writeAccessEnabled, memoryEnabled);
        var lines = new List<string>
        {
            $"### Available Slash Commands ({effectiveRole})",
            string.Empty
        };

        foreach (var cmd in available)
        {
            lines.Add($"- **`{cmd.Command}`** — {cmd.Description}");
            lines.Add($"  Usage: `{cmd.Usage}`");
        }

        if (!writeAccessEnabled)
        {
            lines.Add(string.Empty);
            lines.Add("> Note: Write Access is currently turned **off** in Scopilot Settings, so write commands are hidden.");
        }

        return new SlashCommandResult(
            Reply: string.Join('\n', lines),
            ReportTitle: "Scopilot Slash Commands");
    }

    private static IReadOnlyList<SlashCommandSpec> GetAvailableCommandsForRole(
        string effectiveRole,
        bool writeAccessEnabled,
        bool memoryEnabled) =>
        SlashSpecs
            .Where(s =>
                s.IsHelp ||
                (s.IsMemory && memoryEnabled) ||
                (s.ActionType is not null && writeAccessEnabled && CopilotActionCatalog.IsAllowed(s.ActionType, effectiveRole)))
            .ToList();

    private static SlashCommandResult ParseRememberCommand(string argText, bool memoryEnabled)
    {
        if (!memoryEnabled)
        {
            return new SlashCommandResult(
                Reply: "Cannot run `/remember` because **Cross-Chat Memory** is currently disabled in your Scopilot Settings.",
                ReportTitle: "Memory Disabled",
                IsError: true);
        }

        var args = ParseKeyValueArgs(argText);
        var category = args.GetValueOrDefault("category")?.Trim().ToLowerInvariant();
        var content = args.GetValueOrDefault("content")?.Trim();

        if (string.IsNullOrWhiteSpace(content))
        {
            // Allow shorthand: /remember Always format salaries in USD ($)
            if (args.Count == 0 && !string.IsNullOrWhiteSpace(argText))
            {
                content = argText.Trim().Trim('"', '\'');
                category = CopilotMemory.CategoryPreference;
            }
            else
            {
                return new SlashCommandResult(
                    Reply: "Missing required parameter `content` for `/remember`.\n\n**Usage:**\n```\n/remember category=\"preference\" content=\"Always show salaries in USD ($)\"\n```",
                    ReportTitle: "Remember Note — Missing Parameters",
                    IsError: true);
            }
        }

        category ??= CopilotMemory.CategoryPreference;
        if (category is not (CopilotMemory.CategoryPreference or CopilotMemory.CategoryFact or CopilotMemory.CategoryWorkflow or CopilotMemory.CategoryNote))
        {
            return new SlashCommandResult(
                Reply: $"Invalid memory category `{category}`. Allowed values: `preference`, `fact`, `workflow`, `note`.",
                ReportTitle: "Remember Note — Invalid Category",
                IsError: true);
        }

        if (content.Length < 3 || content.Length > 500)
        {
            return new SlashCommandResult(
                Reply: "Memory `content` must be between 3 and 500 characters.",
                ReportTitle: "Remember Note — Invalid Content",
                IsError: true);
        }

        return new SlashCommandResult(
            Reply: $"Saved to your **{category}** memory: \"{content}\"",
            ReportTitle: "Memory Saved",
            MemoryCategory: category,
            MemoryContent: content);
    }

    private static string? ValidateSlashCommandArgs(
        SlashCommandSpec spec,
        Dictionary<string, string> args,
        string effectiveRole)
    {
        List<string> missing = [];
        void Require(string key, string label)
        {
            if (!args.TryGetValue(key, out var val) || string.IsNullOrWhiteSpace(val))
            {
                missing.Add(label);
            }
        }

        switch (spec.ActionType)
        {
            case CopilotActionCatalog.HrmsEmployeeCreate:
                Require("fullName", "name");
                Require("departmentName", "dept");
                Require("roleTitle", "role");
                Require("shiftType", "shift");
                Require("monthlyGross", "gross");
                if (args.TryGetValue("monthlyGross", out var g))
                {
                    var cleaned = CleanCurrencyString(g);
                    if (!decimal.TryParse(cleaned, NumberStyles.Number, CultureInfo.InvariantCulture, out var grossVal) ||
                        grossVal <= 0 || grossVal > 10_000_000m)
                    {
                        return "Parameter `gross` must be a positive USD amount up to $10,000,000.";
                    }
                    args["monthlyGross"] = grossVal.ToString(CultureInfo.InvariantCulture);
                }
                break;

            case CopilotActionCatalog.PatientRegister:
                Require("firstName", "firstName");
                Require("lastName", "lastName");
                Require("dateOfBirth", "dob");
                Require("gender", "gender");
                break;

            case CopilotActionCatalog.PatientUpdate:
                if (string.IsNullOrWhiteSpace(args.GetValueOrDefault("patientId")) &&
                    string.IsNullOrWhiteSpace(args.GetValueOrDefault("mrn")))
                {
                    missing.Add("patientId or mrn");
                }
                break;

            case CopilotActionCatalog.PreAuthCreate:
                if (string.IsNullOrWhiteSpace(args.GetValueOrDefault("patientId")) &&
                    string.IsNullOrWhiteSpace(args.GetValueOrDefault("mrn")))
                {
                    missing.Add("patientId or mrn");
                }
                Require("procedureCode", "cpt / procedureCode");
                Require("procedureDescription", "cptDesc / procedureDescription");
                Require("diagnosisCode", "icd / diagnosisCode");
                Require("diagnosisDescription", "icdDesc / diagnosisDescription");
                Require("urgencyLevel", "urgency");
                Require("requestedServiceDate", "date");
                break;

            case CopilotActionCatalog.PreAuthUpdateStatus:
                if (string.IsNullOrWhiteSpace(args.GetValueOrDefault("preAuthId")) &&
                    string.IsNullOrWhiteSpace(args.GetValueOrDefault("referenceNumber")))
                {
                    missing.Add("preAuthId or ref");
                }
                Require("status", "status");
                break;

            case CopilotActionCatalog.HrmsAttendanceUpsert:
                Require("employeeCode", "empId");
                Require("date", "date");
                Require("st", "status");
                break;

            case CopilotActionCatalog.HrmsLeaveCreate:
                Require("empId", "empId");
                Require("type", "type");
                Require("from", "from");
                Require("to", "to");
                Require("reason", "reason");
                break;

            case CopilotActionCatalog.HrmsLeaveDecide:
                Require("leaveRequestId", "leaveId");
                Require("approved", "approved");
                break;

            case CopilotActionCatalog.HrmsPayrollUpdateStatus:
                Require("payMonth", "month");
                Require("status", "status");
                break;

            case CopilotActionCatalog.ExportBulk:
                Require("dataset", "dataset");
                if (!args.ContainsKey("format") || string.IsNullOrWhiteSpace(args["format"]))
                {
                    args["format"] = "csv";
                }
                else
                {
                    args["format"] = args["format"].Trim().ToLowerInvariant() switch
                    {
                        "json" => "json",
                        "xlsx" or "excel" => "xlsx",
                        "pdf" => "pdf",
                        _ => "csv"
                    };
                }
                if (args.TryGetValue("dataset", out var ds) &&
                    !CopilotActionCatalog.IsBulkDatasetAllowed(ds, effectiveRole))
                {
                    var allowed = string.Join(", ", CopilotActionCatalog.GetAllowedBulkDatasetsForRole(effectiveRole));
                    return $"Dataset `{ds}` is not available for role **{effectiveRole}**. Allowed datasets: {allowed}.";
                }
                break;
        }

        if (missing.Count > 0)
        {
            return $"Missing required parameter(s) for `{spec.Command}`: {string.Join(", ", missing.Select(m => $"`{m}`"))}.";
        }

        return null;
    }

    private static void ApplySlashAliases(string actionType, Dictionary<string, string> args)
    {
        void Map(string alias, string canonical)
        {
            if (!args.ContainsKey(canonical) &&
                args.TryGetValue(alias, out var val) &&
                !string.IsNullOrWhiteSpace(val))
            {
                args[canonical] = val;
            }
        }

        switch (actionType)
        {
            case CopilotActionCatalog.HrmsEmployeeCreate:
                Map("name", "fullName");
                Map("dept", "departmentName");
                Map("role", "roleTitle");
                Map("shift", "shiftType");
                Map("gross", "monthlyGross");
                Map("salary", "monthlyGross");
                Map("code", "employeeCode");
                break;

            case CopilotActionCatalog.PatientRegister:
            case CopilotActionCatalog.PatientUpdate:
                Map("dob", "dateOfBirth");
                Map("insurer", "primaryInsuranceProvider");
                Map("policy", "insurancePolicyNumber");
                Map("group", "insuranceGroupNumber");
                Map("address", "addressLine1");
                Map("state", "stateProvince");
                Map("postal", "postalCode");
                Map("zip", "postalCode");
                break;

            case CopilotActionCatalog.PreAuthCreate:
                Map("cpt", "procedureCode");
                Map("cptDesc", "procedureDescription");
                Map("icd", "diagnosisCode");
                Map("icdDesc", "diagnosisDescription");
                Map("urgency", "urgencyLevel");
                Map("date", "requestedServiceDate");
                Map("cost", "estimatedCost");
                Map("justification", "clinicalNotes");
                Map("notes", "clinicalNotes");
                Map("insurer", "insuranceProvider");
                Map("policy", "policyNumber");
                Map("group", "groupNumber");
                Map("physician", "requestingPhysician");
                Map("facility", "facilityName");
                break;

            case CopilotActionCatalog.PreAuthUpdateStatus:
                Map("ref", "referenceNumber");
                Map("code", "payerAuthorizationCode");
                Map("notes", "reviewerNotes");
                break;

            case CopilotActionCatalog.HrmsAttendanceUpsert:
                Map("empId", "employeeCode");
                Map("status", "st");
                Map("in", "inT");
                Map("hours", "hrs");
                break;

            case CopilotActionCatalog.HrmsLeaveCreate:
                Map("employeeCode", "empId");
                Map("leaveType", "type");
                Map("start", "from");
                Map("end", "to");
                break;

            case CopilotActionCatalog.HrmsLeaveDecide:
                Map("leaveId", "leaveRequestId");
                Map("id", "leaveRequestId");
                break;

            case CopilotActionCatalog.HrmsPayrollUpdateStatus:
                Map("month", "payMonth");
                break;
        }
    }

    private static Dictionary<string, string> ParseKeyValueArgs(string input)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(input))
        {
            return result;
        }

        foreach (Match match in KeyValueArgRegex().Matches(input))
        {
            var key = match.Groups["key"].Value.Trim();
            var value = match.Groups["dq"].Success
                ? match.Groups["dq"].Value
                : match.Groups["sq"].Success
                    ? match.Groups["sq"].Value
                    : match.Groups["bare"].Value;

            if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(value))
            {
                result[key] = value.Trim();
            }
        }

        return result;
    }

    private static string NormalizeLeakedKey(string rawKey) =>
        rawKey.Trim().ToLowerInvariant() switch
        {
            "name" or "full name" or "employee name" => "fullName",
            "dept" or "department" or "department name" => "departmentName",
            "role" or "role title" or "designation" or "title" => "roleTitle",
            "shift" or "shift type" => "shiftType",
            "salary" or "gross" or "monthly gross" or "monthly salary" or "pay" => "monthlyGross",
            "code" or "employee code" or "emp code" => "employeeCode",
            "emp id" or "employee id" => "employeeId",
            "joining date" or "join date" => "joiningDate",
            "first name" => "firstName",
            "last name" => "lastName",
            "dob" or "date of birth" => "dateOfBirth",
            "patient id" => "patientId",
            "pre-auth id" or "preauth id" => "preAuthId",
            "ref" or "reference" or "reference number" => "referenceNumber",
            "new status" => "status",
            "payer auth code" or "auth code" => "payerAuthorizationCode",
            "reviewer notes" => "reviewerNotes",
            "pay month" or "month" => "payMonth",
            "leave request id" or "leave id" => "leaveRequestId",
            _ => rawKey.Replace(" ", string.Empty).Trim()
        };

    internal static string CleanCurrencyString(string raw)
    {
        var stripped = CurrencySuffixRegex().Replace(raw.Trim(), string.Empty);
        stripped = CurrencyPrefixRegex().Replace(stripped, string.Empty);
        stripped = stripped.Replace("$", string.Empty, StringComparison.Ordinal)
                           .Replace(",", string.Empty, StringComparison.Ordinal)
                           .Replace(" ", string.Empty, StringComparison.Ordinal)
                           .Trim();
        return stripped;
    }

    private static CopilotActionProposalDto RedactPasswordDisplay(CopilotActionProposalDto proposal)
    {
        if (!proposal.Fields.Any(f => string.Equals(f.Key, "password", StringComparison.OrdinalIgnoreCase)))
        {
            return proposal;
        }

        var redactedFields = proposal.Fields
            .Select(f => string.Equals(f.Key, "password", StringComparison.OrdinalIgnoreCase)
                ? f with { Value = CopilotActionCatalog.RedactedSecret }
                : f)
            .ToList();

        return proposal with { Fields = redactedFields };
    }

    [GeneratedRegex(@"\[ACTION:\s*([^\]]+)\]", RegexOptions.IgnoreCase)]
    private static partial Regex LeakedActionTagRegex();

    [GeneratedRegex(@"\n{3,}")]
    private static partial Regex MultiBlankLineRegex();

    [GeneratedRegex(@"^([^:]+?)\s*:\s*(.+)$")]
    private static partial Regex KeyValueSegmentRegex();

    [GeneratedRegex(@"(?<key>[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(?:""(?<dq>[^""]*)""|'(?<sq>[^']*)'|(?<bare>\S+))")]
    private static partial Regex KeyValueArgRegex();

    [GeneratedRegex(@"^\s*(?:usd(?![a-zA-Z])|\$)\s*", RegexOptions.IgnoreCase)]
    private static partial Regex CurrencyPrefixRegex();

    [GeneratedRegex(@"\s*(?:(?<![a-zA-Z])usd\s*)?(?:/\s*(?:mo|month|yr|year)|per\s+month)\s*$|\s*(?<![a-zA-Z])usd\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex CurrencySuffixRegex();
}

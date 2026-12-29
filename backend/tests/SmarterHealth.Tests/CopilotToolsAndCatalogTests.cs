using System.Text.Json;
using SmarterHealth.Api.Services;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class CopilotToolsAndCatalogTests
{
    private static HashSet<string> ExtractFunctionNames(object[] toolsPayload)
    {
        if (toolsPayload.Length == 0) return [];
        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(toolsPayload));
        var names = new HashSet<string>(StringComparer.Ordinal);
        foreach (var tool in doc.RootElement.EnumerateArray())
        {
            if (tool.TryGetProperty("functionDeclarations", out var decls))
            {
                foreach (var decl in decls.EnumerateArray())
                {
                    if (decl.TryGetProperty("name", out var nameProp) && nameProp.GetString() is { } name)
                    {
                        names.Add(name);
                    }
                }
            }
        }
        return names;
    }

    #region TryExtractLeakedActionTag

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Everything looks good with SH-1001.")]
    public void TryExtractLeakedActionTag_ReturnsNullWhenNoTagPresent(string? reply)
    {
        Assert.Null(CopilotTools.TryExtractLeakedActionTag(reply, UserRoles.Admin));
    }

    [Fact]
    public void TryExtractLeakedActionTag_ExtractsAndNormalizesEmployeeTag()
    {
        const string reply =
            "Here is the draft:\n\n[ACTION: hrms.employee.create | Name: tester3 | Dept: ICU | Role: Admin | Shift: Night | Salary: $12,500/mo]";

        var result = CopilotTools.TryExtractLeakedActionTag(reply, UserRoles.Admin, writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.DoesNotContain("[ACTION:", result!.CleanedReply, StringComparison.OrdinalIgnoreCase);
        Assert.Equal("Here is the draft:", result.CleanedReply);
        Assert.NotNull(result.ProposedAction);
        Assert.Equal(CopilotActionCatalog.HrmsEmployeeCreate, result.ProposedAction!.ActionType);
        Assert.Equal("tester3", result.ProposedAction.Parameters["fullName"]);
        Assert.Equal("ICU", result.ProposedAction.Parameters["departmentName"]);
        Assert.Equal("Admin", result.ProposedAction.Parameters["roleTitle"]);
        Assert.Equal("Night", result.ProposedAction.Parameters["shiftType"]);
        Assert.Equal("12500", result.ProposedAction.Parameters["monthlyGross"]);
    }

    [Fact]
    public void TryExtractLeakedActionTag_MapsFunctionNameAndRedactsPasswordField()
    {
        const string reply =
            "[ACTION: admin_user_register | Name: Jane Doe | Email: jane@clinic.local | Password: SecretPassword1!]";

        var result = CopilotTools.TryExtractLeakedActionTag(reply, UserRoles.Admin, writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.NotNull(result!.ProposedAction);
        Assert.Equal(CopilotActionCatalog.AdminUserRegister, result.ProposedAction!.ActionType);
        Assert.Equal("Jane Doe", result.ProposedAction.Parameters["fullName"]);
        Assert.Equal("jane@clinic.local", result.ProposedAction.Parameters["email"]);
        Assert.Equal(CopilotActionCatalog.RedactedSecret, result.ProposedAction.Fields.First(f => f.Key == "password").Value);
        Assert.Contains("confirmation card", result.CleanedReply, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData(UserRoles.Doctor, true)]
    [InlineData(UserRoles.FrontDesk, true)]
    [InlineData(UserRoles.Patient, true)]
    [InlineData(UserRoles.Admin, false)]
    public void TryExtractLeakedActionTag_StripsTagWithoutProposalWhenUnauthorizedOrWriteDisabled(
        string role,
        bool writeAccessEnabled)
    {
        const string reply =
            "[ACTION: hrms.employee.create | Name: Unauthorized | Dept: HR | Role: Staff | Salary: 5000]";

        var result = CopilotTools.TryExtractLeakedActionTag(reply, role, writeAccessEnabled);

        Assert.NotNull(result);
        Assert.Null(result!.ProposedAction);
        Assert.DoesNotContain("[ACTION:", result.CleanedReply, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("slash command", result.CleanedReply, StringComparison.OrdinalIgnoreCase);
    }

    #endregion

    #region TryParseSlashCommand

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Show me patients")]
    public void TryParseSlashCommand_NonSlashInput_ReturnsNull(string? prompt)
    {
        Assert.Null(CopilotTools.TryParseSlashCommand(prompt, UserRoles.Admin, writeAccessEnabled: true));
    }

    [Fact]
    public void TryParseSlashCommand_UnknownCommand_ReturnsErrorWithRoleCommands()
    {
        var result = CopilotTools.TryParseSlashCommand("/does-not-exist", UserRoles.Doctor, writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.True(result!.IsError);
        Assert.Contains("Unknown slash command", result.Reply);
        Assert.Contains("/update-preauth", result.Reply);
        Assert.DoesNotContain("/add-employee", result.Reply);
    }

    [Theory]
    [InlineData(UserRoles.Admin, true, true, new[] { "/add-employee", "/set-payroll", "/remember", "/export" }, new string[0])]
    [InlineData(UserRoles.Admin, false, true, new[] { "/help", "/remember" }, new[] { "/add-employee", "/export" })]
    [InlineData(UserRoles.Admin, true, false, new[] { "/help", "/add-employee" }, new[] { "/remember" })]
    [InlineData(UserRoles.Doctor, true, true, new[] { "/help", "/update-preauth", "/remember", "/export" }, new[] { "/add-employee", "/register-patient", "/create-preauth" })]
    [InlineData(UserRoles.FrontDesk, true, true, new[] { "/help", "/register-patient", "/create-preauth", "/update-preauth", "/export" }, new[] { "/add-employee", "/set-payroll" })]
    [InlineData(UserRoles.Patient, true, true, new[] { "/help", "/remember", "/export" }, new[] { "/register-patient", "/update-preauth", "/add-employee" })]
    public void TryParseSlashCommand_Help_RespectsRoleWriteAndMemoryFlags(
        string role,
        bool writeAccessEnabled,
        bool memoryEnabled,
        string[] expectedIncluded,
        string[] expectedExcluded)
    {
        var result = CopilotTools.TryParseSlashCommand("/help", role, writeAccessEnabled, memoryEnabled);

        Assert.NotNull(result);
        Assert.False(result!.IsError);
        foreach (var cmd in expectedIncluded)
        {
            Assert.Contains(cmd, result.Reply);
        }
        foreach (var cmd in expectedExcluded)
        {
            Assert.DoesNotContain(cmd, result.Reply);
        }
    }

    [Fact]
    public void TryParseSlashCommand_Remember_SupportsExplicitAndShorthandAndErrors()
    {
        var explicitCmd = CopilotTools.TryParseSlashCommand(
            "/remember category=\"workflow\" content=\"Always include CPT codes\"",
            UserRoles.Doctor,
            writeAccessEnabled: false,
            memoryEnabled: true);
        Assert.NotNull(explicitCmd);
        Assert.False(explicitCmd!.IsError);
        Assert.Equal(CopilotMemory.CategoryWorkflow, explicitCmd.MemoryCategory);
        Assert.Equal("Always include CPT codes", explicitCmd.MemoryContent);

        var shorthand = CopilotTools.TryParseSlashCommand(
            "/remember Always format salaries in USD",
            UserRoles.Admin,
            writeAccessEnabled: false,
            memoryEnabled: true);
        Assert.NotNull(shorthand);
        Assert.False(shorthand!.IsError);
        Assert.Equal(CopilotMemory.CategoryPreference, shorthand.MemoryCategory);
        Assert.Equal("Always format salaries in USD", shorthand.MemoryContent);

        var disabled = CopilotTools.TryParseSlashCommand(
            "/remember Keep notes short",
            UserRoles.Admin,
            writeAccessEnabled: true,
            memoryEnabled: false);
        Assert.NotNull(disabled);
        Assert.True(disabled!.IsError);

        var missingContent = CopilotTools.TryParseSlashCommand(
            "/remember category=\"fact\"",
            UserRoles.Admin,
            writeAccessEnabled: true,
            memoryEnabled: true);
        Assert.NotNull(missingContent);
        Assert.True(missingContent!.IsError);

        var invalidCategory = CopilotTools.TryParseSlashCommand(
            "/remember category=\"bogus\" content=\"Some valid text\"",
            UserRoles.Admin,
            writeAccessEnabled: true,
            memoryEnabled: true);
        Assert.NotNull(invalidCategory);
        Assert.True(invalidCategory!.IsError);

        var tooShort = CopilotTools.TryParseSlashCommand(
            "/remember category=\"note\" content=\"hi\"",
            UserRoles.Admin,
            writeAccessEnabled: true,
            memoryEnabled: true);
        Assert.NotNull(tooShort);
        Assert.True(tooShort!.IsError);
    }

    [Theory]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=6500")]
    [InlineData("/register-patient firstName=\"John\" lastName=\"Doe\" dob=\"1990-01-15\" gender=\"Male\"")]
    [InlineData("/export dataset=\"patients\" format=\"pdf\"")]
    public void TryParseSlashCommand_WriteDisabled_BlocksActionCommands(string prompt)
    {
        var result = CopilotTools.TryParseSlashCommand(prompt, UserRoles.Admin, writeAccessEnabled: false);

        Assert.NotNull(result);
        Assert.True(result!.IsError);
        Assert.Null(result.ProposedAction);
        Assert.Contains("Write Access", result.Reply);
    }

    [Theory]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=6500", UserRoles.Doctor)]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=6500", UserRoles.FrontDesk)]
    [InlineData("/register-patient firstName=\"John\" lastName=\"Doe\" dob=\"1990-01-15\" gender=\"Male\"", UserRoles.Doctor)]
    [InlineData("/register-patient firstName=\"John\" lastName=\"Doe\" dob=\"1990-01-15\" gender=\"Male\"", UserRoles.Patient)]
    [InlineData("/decide-leave leaveId=4 approved=true", UserRoles.FrontDesk)]
    [InlineData("/set-payroll month=\"2026-12\" status=\"locked\"", UserRoles.FrontDesk)]
    [InlineData("/update-preauth preAuthId=\"PA-1\" status=\"Approved\"", UserRoles.Patient)]
    public void TryParseSlashCommand_UnauthorizedRole_ReturnsAccessRestricted(string prompt, string role)
    {
        var result = CopilotTools.TryParseSlashCommand(prompt, role, writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.True(result!.IsError);
        Assert.Null(result.ProposedAction);
        Assert.Contains("Access restricted", result.Reply);
    }

    [Theory]
    [InlineData("/add-employee name=\"Jane\"", UserRoles.Admin)]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=0", UserRoles.Admin)]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=-50", UserRoles.Admin)]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=abc", UserRoles.Admin)]
    [InlineData("/add-employee name=\"Jane\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=10000001", UserRoles.Admin)]
    [InlineData("/register-patient firstName=\"Jane\"", UserRoles.FrontDesk)]
    [InlineData("/update-patient phone=\"555-0100\"", UserRoles.FrontDesk)]
    [InlineData("/create-preauth mrn=\"SH-1001\" cpt=\"72148\"", UserRoles.FrontDesk)]
    [InlineData("/update-preauth status=\"Approved\"", UserRoles.Doctor)]
    [InlineData("/mark-attendance empId=\"E101\"", UserRoles.Admin)]
    [InlineData("/apply-leave empId=\"E101\" type=\"Sick\"", UserRoles.Admin)]
    [InlineData("/decide-leave leaveId=1", UserRoles.Admin)]
    [InlineData("/set-payroll month=\"2026-12\"", UserRoles.Admin)]
    [InlineData("/export format=\"pdf\"", UserRoles.Admin)]
    [InlineData("/export dataset=\"hrms_payroll\" format=\"pdf\"", UserRoles.Doctor)]
    [InlineData("/export dataset=\"patients\" format=\"csv\"", UserRoles.Patient)]
    public void TryParseSlashCommand_MissingInvalidOrDisallowedParams_ReturnsError(string prompt, string role)
    {
        var result = CopilotTools.TryParseSlashCommand(prompt, role, writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.True(result!.IsError);
        Assert.Null(result.ProposedAction);
    }

    [Fact]
    public void TryParseSlashCommand_ValidCommands_BuildSanitizedProposalsWithAliases()
    {
        var addEmp = CopilotTools.TryParseSlashCommand(
            "/add-employee name=\"Jane Doe\" dept=\"Nursing\" role=\"RN\" shift=\"night\" gross=\"$8,500/mo\"",
            UserRoles.Admin,
            writeAccessEnabled: true);
        Assert.NotNull(addEmp);
        Assert.False(addEmp!.IsError);
        Assert.Equal(CopilotActionCatalog.HrmsEmployeeCreate, addEmp.ProposedAction!.ActionType);
        Assert.Equal("Night", addEmp.ProposedAction.Parameters["shiftType"]);
        Assert.Equal("8500", addEmp.ProposedAction.Parameters["monthlyGross"]);

        var updatePa = CopilotTools.TryParseSlashCommand(
            "/update-preauth ref=\"PA-1002\" status=\"approve\" code=\"AUTH-9\"",
            UserRoles.Doctor,
            writeAccessEnabled: true);
        Assert.NotNull(updatePa);
        Assert.False(updatePa!.IsError);
        Assert.Equal(PreAuthStatuses.Approved, updatePa.ProposedAction!.Parameters["status"]);
        Assert.Equal("high", updatePa.ProposedAction.RiskLevel);

        var decideLeave = CopilotTools.TryParseSlashCommand(
            "/decide-leave leaveId=12 approved=yes",
            UserRoles.Admin,
            writeAccessEnabled: true);
        Assert.NotNull(decideLeave);
        Assert.False(decideLeave!.IsError);
        Assert.Equal("12", decideLeave.ProposedAction!.Parameters["leaveRequestId"]);
        Assert.Equal("true", decideLeave.ProposedAction.Parameters["approved"]);

        var exportPatient = CopilotTools.TryParseSlashCommand(
            "/export dataset=\"my_records\"",
            UserRoles.Patient,
            writeAccessEnabled: true);
        Assert.NotNull(exportPatient);
        Assert.False(exportPatient!.IsError);
        Assert.Equal("my_records", exportPatient.ProposedAction!.Parameters["dataset"]);
        Assert.Equal("csv", exportPatient.ProposedAction.Parameters["format"]);
    }

    [Theory]
    [InlineData("csv", "csv")]
    [InlineData("json", "json")]
    [InlineData("xlsx", "xlsx")]
    [InlineData("excel", "xlsx")]
    [InlineData("pdf", "pdf")]
    [InlineData("xml", "csv")]
    public void TryParseSlashCommand_ExportFormats_NormalizeCorrectly(string inputFormat, string expectedFormat)
    {
        var result = CopilotTools.TryParseSlashCommand(
            $"/export dataset=\"patients\" format=\"{inputFormat}\"",
            UserRoles.FrontDesk,
            writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.False(result!.IsError);
        Assert.Equal(expectedFormat, result.ProposedAction!.Parameters["format"]);
    }

    #endregion

    #region BuildGeminiToolsPayload

    [Theory]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("UnknownRole", true)]
    [InlineData(UserRoles.Admin, false)]
    [InlineData(UserRoles.Doctor, false)]
    [InlineData(UserRoles.FrontDesk, false)]
    [InlineData(UserRoles.Patient, false)]
    public void BuildGeminiToolsPayload_ReturnsEmptyWhenDisabledOrInvalidRole(string? role, bool writeAccessEnabled)
    {
        Assert.Empty(CopilotTools.BuildGeminiToolsPayload(role, writeAccessEnabled));
    }

    [Fact]
    public void BuildGeminiToolsPayload_Admin_ExposesAllEighteenTools()
    {
        var names = ExtractFunctionNames(CopilotTools.BuildGeminiToolsPayload(UserRoles.Admin, writeAccessEnabled: true));

        Assert.Equal(18, names.Count);
        Assert.Contains("preauth_create", names);
        Assert.Contains("preauth_update_status", names);
        Assert.Contains("patient_register", names);
        Assert.Contains("patient_update", names);
        Assert.Contains("patient_deactivate", names);
        Assert.Contains("patient_bulk_register", names);
        Assert.Contains("hrms_employee_create", names);
        Assert.Contains("hrms_employee_update", names);
        Assert.Contains("hrms_employee_bulk_create", names);
        Assert.Contains("hrms_leave_create", names);
        Assert.Contains("hrms_leave_decide", names);
        Assert.Contains("hrms_attendance_upsert", names);
        Assert.Contains("hrms_attendance_bulk_upsert", names);
        Assert.Contains("hrms_payroll_update_status", names);
        Assert.Contains("admin_user_register", names);
        Assert.Contains("admin_user_update_role", names);
        Assert.Contains("admin_user_set_status", names);
        Assert.Contains("export_bulk", names);
    }

    [Fact]
    public void BuildGeminiToolsPayload_Doctor_ExposesOnlyReviewAndExportTools()
    {
        var names = ExtractFunctionNames(CopilotTools.BuildGeminiToolsPayload(UserRoles.Doctor, writeAccessEnabled: true));

        Assert.Equal(new HashSet<string> { "preauth_update_status", "export_bulk" }, names);
    }

    [Fact]
    public void BuildGeminiToolsPayload_FrontDesk_ExposesPatientPreAuthAndExportToolsOnly()
    {
        var names = ExtractFunctionNames(CopilotTools.BuildGeminiToolsPayload(UserRoles.FrontDesk, writeAccessEnabled: true));

        Assert.Equal(
            new HashSet<string>
            {
                "preauth_create",
                "preauth_update_status",
                "patient_register",
                "patient_update",
                "patient_deactivate",
                "patient_bulk_register",
                "export_bulk"
            },
            names);
    }

    [Fact]
    public void BuildGeminiToolsPayload_Patient_ExposesOnlyExportBulkTool()
    {
        var names = ExtractFunctionNames(CopilotTools.BuildGeminiToolsPayload(UserRoles.Patient, writeAccessEnabled: true));

        Assert.Equal(new HashSet<string> { "export_bulk" }, names);
    }

    #endregion

    #region CopilotActionCatalog Normalizers

    [Theory]
    [InlineData("m", PatientGenders.Male)]
    [InlineData("Male", PatientGenders.Male)]
    [InlineData("man", PatientGenders.Male)]
    [InlineData("f", PatientGenders.Female)]
    [InlineData("female", PatientGenders.Female)]
    [InlineData("woman", PatientGenders.Female)]
    [InlineData("nb", PatientGenders.NonBinary)]
    [InlineData("nonbinary", PatientGenders.NonBinary)]
    [InlineData("non-binary", PatientGenders.NonBinary)]
    [InlineData("non binary", PatientGenders.NonBinary)]
    [InlineData("other", PatientGenders.Other)]
    [InlineData("prefer not to say", PatientGenders.PreferNotToSay)]
    [InlineData("undisclosed", PatientGenders.PreferNotToSay)]
    [InlineData("unknown", PatientGenders.PreferNotToSay)]
    [InlineData("invalid", null)]
    [InlineData("", null)]
    public void NormalizeGender_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizeGender(raw));

    [Theory]
    [InlineData("routine", UrgencyLevels.Routine)]
    [InlineData("normal", UrgencyLevels.Routine)]
    [InlineData("standard", UrgencyLevels.Routine)]
    [InlineData("urgent", UrgencyLevels.Urgent)]
    [InlineData("expedited", UrgencyLevels.Urgent)]
    [InlineData("high", UrgencyLevels.Urgent)]
    [InlineData("emergent", UrgencyLevels.Emergent)]
    [InlineData("emergency", UrgencyLevels.Emergent)]
    [InlineData("critical", UrgencyLevels.Emergent)]
    [InlineData("stat", UrgencyLevels.Emergent)]
    [InlineData("low", null)]
    [InlineData(null, null)]
    public void NormalizeUrgency_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizeUrgency(raw));

    [Theory]
    [InlineData("submitted", PreAuthStatuses.Submitted)]
    [InlineData("pending", PreAuthStatuses.UnderReview)]
    [InlineData("under  review", PreAuthStatuses.UnderReview)]
    [InlineData("underreview", PreAuthStatuses.UnderReview)]
    [InlineData("in review", PreAuthStatuses.UnderReview)]
    [InlineData("approve", PreAuthStatuses.Approved)]
    [InlineData("Approved", PreAuthStatuses.Approved)]
    [InlineData("deny", PreAuthStatuses.Denied)]
    [InlineData("rejected", PreAuthStatuses.Denied)]
    [InlineData("more info required", PreAuthStatuses.MoreInfoRequired)]
    [InlineData("more info needed", PreAuthStatuses.MoreInfoRequired)]
    [InlineData("info needed", PreAuthStatuses.MoreInfoRequired)]
    [InlineData("closed", null)]
    [InlineData("", null)]
    public void NormalizePreAuthStatus_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizePreAuthStatus(raw));

    [Theory]
    [InlineData("sick", "Sick")]
    [InlineData("medical", "Sick")]
    [InlineData("casual", "Casual")]
    [InlineData("personal", "Casual")]
    [InlineData("earned", "Earned")]
    [InlineData("annual", "Earned")]
    [InlineData("vacation", "Earned")]
    [InlineData("paid", "Earned")]
    [InlineData("unpaid", "Unpaid")]
    [InlineData("lwp", "Unpaid")]
    [InlineData("sabbatical", null)]
    [InlineData(null, null)]
    public void NormalizeLeaveType_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizeLeaveType(raw));

    [Theory]
    [InlineData("p", "P")]
    [InlineData("present", "P")]
    [InlineData("a", "A")]
    [InlineData("absent", "A")]
    [InlineData("h", "H")]
    [InlineData("half day", "H")]
    [InlineData("halfday", "H")]
    [InlineData("l", "L")]
    [InlineData("leave", "L")]
    [InlineData("wo", "WO")]
    [InlineData("weekly off", "WO")]
    [InlineData("ho", "HO")]
    [InlineData("holiday", "HO")]
    [InlineData("remote", null)]
    [InlineData("", null)]
    public void NormalizeAttendanceStatus_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizeAttendanceStatus(raw));

    [Theory]
    [InlineData("draft", "draft")]
    [InlineData("open", "draft")]
    [InlineData("unlocked", "draft")]
    [InlineData("locked", "locked")]
    [InlineData("lock", "locked")]
    [InlineData("approved", "approved")]
    [InlineData("approve", "approved")]
    [InlineData("paid", "paid")]
    [InlineData("settled", "paid")]
    [InlineData("disbursed", "paid")]
    [InlineData("archived", null)]
    [InlineData(null, null)]
    public void NormalizePayrollStatus_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizePayrollStatus(raw));

    [Theory]
    [InlineData("Night", "Night")]
    [InlineData("night", "Night")]
    [InlineData("Day", "Day")]
    [InlineData("evening", "Day")]
    [InlineData("", "Day")]
    [InlineData(null, "Day")]
    public void NormalizeShiftType_DefaultsNonNightToDay(string? raw, string expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizeShiftType(raw));

    [Theory]
    [InlineData("admin", UserRoles.Admin)]
    [InlineData("administrator", UserRoles.Admin)]
    [InlineData("doctor", UserRoles.Doctor)]
    [InlineData("physician", UserRoles.Doctor)]
    [InlineData("frontdesk", UserRoles.FrontDesk)]
    [InlineData("front desk", UserRoles.FrontDesk)]
    [InlineData("front_desk", UserRoles.FrontDesk)]
    [InlineData("reception", UserRoles.FrontDesk)]
    [InlineData("registrar", UserRoles.FrontDesk)]
    [InlineData("patient", UserRoles.Patient)]
    [InlineData("guest", null)]
    [InlineData("", null)]
    public void NormalizeUserRole_MapsExpectedValues(string? raw, string? expected) =>
        Assert.Equal(expected, CopilotActionCatalog.NormalizeUserRole(raw));

    #endregion

    #region BuildPromptInstructions & RBAC Matrix

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("Unknown")]
    public void BuildPromptInstructions_DisabledForMissingOrUnknownRole(string? role)
    {
        var instructions = CopilotActionCatalog.BuildPromptInstructions(role);

        Assert.Contains("Do NOT return proposedAction", instructions);
    }

    [Fact]
    public void BuildPromptInstructions_ScopesActionsAndDatasetsPerRole()
    {
        var admin = CopilotActionCatalog.BuildPromptInstructions(UserRoles.Admin);
        Assert.Contains(CopilotActionCatalog.HrmsEmployeeCreate, admin);
        Assert.Contains(CopilotActionCatalog.AdminUserRegister, admin);
        Assert.Contains("hrms_payroll", admin);
        Assert.Contains("my_records", admin);

        var doctor = CopilotActionCatalog.BuildPromptInstructions(UserRoles.Doctor);
        Assert.Contains(CopilotActionCatalog.PreAuthUpdateStatus, doctor);
        Assert.Contains(CopilotActionCatalog.ExportBulk, doctor);
        Assert.DoesNotContain(CopilotActionCatalog.PreAuthCreate, doctor);
        Assert.DoesNotContain(CopilotActionCatalog.PatientRegister, doctor);
        Assert.DoesNotContain(CopilotActionCatalog.HrmsEmployeeCreate, doctor);
        Assert.Contains("patients, preauths", doctor);

        var frontDesk = CopilotActionCatalog.BuildPromptInstructions(UserRoles.FrontDesk);
        Assert.Contains(CopilotActionCatalog.PatientRegister, frontDesk);
        Assert.Contains(CopilotActionCatalog.PreAuthCreate, frontDesk);
        Assert.DoesNotContain(CopilotActionCatalog.HrmsPayrollUpdateStatus, frontDesk);
        Assert.DoesNotContain(CopilotActionCatalog.AdminUserRegister, frontDesk);
        Assert.Contains("patients, preauths", frontDesk);

        var patient = CopilotActionCatalog.BuildPromptInstructions(UserRoles.Patient);
        Assert.Contains(CopilotActionCatalog.ExportBulk, patient);
        Assert.Contains("my_records", patient);
        Assert.DoesNotContain(CopilotActionCatalog.PatientRegister, patient);
        Assert.DoesNotContain(CopilotActionCatalog.PreAuthCreate, patient);
        Assert.DoesNotContain(CopilotActionCatalog.HrmsEmployeeCreate, patient);
    }

    [Theory]
    [InlineData(CopilotActionCatalog.PreAuthCreate, true, false, true, false)]
    [InlineData(CopilotActionCatalog.PreAuthUpdateStatus, true, true, true, false)]
    [InlineData(CopilotActionCatalog.PatientRegister, true, false, true, false)]
    [InlineData(CopilotActionCatalog.PatientBulkRegister, true, false, true, false)]
    [InlineData(CopilotActionCatalog.PatientUpdate, true, false, true, false)]
    [InlineData(CopilotActionCatalog.PatientDeactivate, true, false, true, false)]
    [InlineData(CopilotActionCatalog.HrmsEmployeeCreate, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsEmployeeBulkCreate, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsEmployeeUpdate, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsLeaveCreate, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsLeaveDecide, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsAttendanceUpsert, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsAttendanceBulkUpsert, true, false, false, false)]
    [InlineData(CopilotActionCatalog.HrmsPayrollUpdateStatus, true, false, false, false)]
    [InlineData(CopilotActionCatalog.AdminUserRegister, true, false, false, false)]
    [InlineData(CopilotActionCatalog.ExportBulk, true, true, true, true)]
    [InlineData("unknown.action", false, false, false, false)]
    public void IsAllowed_EnforcesFullRoleActionMatrix(
        string actionType,
        bool adminAllowed,
        bool doctorAllowed,
        bool frontDeskAllowed,
        bool patientAllowed)
    {
        Assert.Equal(adminAllowed, CopilotActionCatalog.IsAllowed(actionType, UserRoles.Admin));
        Assert.Equal(doctorAllowed, CopilotActionCatalog.IsAllowed(actionType, UserRoles.Doctor));
        Assert.Equal(frontDeskAllowed, CopilotActionCatalog.IsAllowed(actionType, UserRoles.FrontDesk));
        Assert.Equal(patientAllowed, CopilotActionCatalog.IsAllowed(actionType, UserRoles.Patient));
        Assert.False(CopilotActionCatalog.IsAllowed(actionType, null));
        Assert.False(CopilotActionCatalog.IsAllowed(actionType, ""));
    }

    [Theory]
    [InlineData("patients", true, true, true, false)]
    [InlineData("preauths", true, true, true, false)]
    [InlineData("users", true, false, false, false)]
    [InlineData("hrms_employees", true, false, false, false)]
    [InlineData("hrms_leaves", true, false, false, false)]
    [InlineData("hrms_attendance", true, false, false, false)]
    [InlineData("hrms_payroll", true, false, false, false)]
    [InlineData("my_records", true, false, false, true)]
    [InlineData("PATIENTS", true, true, true, false)]
    [InlineData("nonexistent_table", false, false, false, false)]
    public void IsBulkDatasetAllowed_EnforcesFullRoleDatasetMatrix(
        string dataset,
        bool adminAllowed,
        bool doctorAllowed,
        bool frontDeskAllowed,
        bool patientAllowed)
    {
        Assert.Equal(adminAllowed, CopilotActionCatalog.IsBulkDatasetAllowed(dataset, UserRoles.Admin));
        Assert.Equal(doctorAllowed, CopilotActionCatalog.IsBulkDatasetAllowed(dataset, UserRoles.Doctor));
        Assert.Equal(frontDeskAllowed, CopilotActionCatalog.IsBulkDatasetAllowed(dataset, UserRoles.FrontDesk));
        Assert.Equal(patientAllowed, CopilotActionCatalog.IsBulkDatasetAllowed(dataset, UserRoles.Patient));
        Assert.False(CopilotActionCatalog.IsBulkDatasetAllowed(dataset, null));
        Assert.False(CopilotActionCatalog.IsBulkDatasetAllowed(null, UserRoles.Admin));
    }

    [Fact]
    public void SanitizeProposal_PreservesStepPlaceholdersAndAdjustsDynamicRiskLevels()
    {
        var chained = new CopilotActionProposalDto(
            ActionId: "step2",
            ActionType: CopilotActionCatalog.PreAuthCreate,
            Title: "",
            Summary: "",
            RiskLevel: "low",
            TargetId: null,
            RequiredScope: "",
            Fields: [],
            Parameters: new Dictionary<string, string>
            {
                ["patientId"] = "$step[0].patientId",
                ["urgency"] = "emergency",
                ["cost"] = "$1,250.50"
            });

        var sanitizedChained = CopilotActionCatalog.SanitizeProposal(chained, UserRoles.FrontDesk);
        Assert.NotNull(sanitizedChained);
        Assert.Equal("$step[0].patientId", sanitizedChained!.Parameters["patientId"]);
        Assert.Equal(UrgencyLevels.Emergent, sanitizedChained.Parameters["urgencyLevel"]);
        Assert.Equal("1250.50", sanitizedChained.Parameters["estimatedCost"]);

        var payrollDraft = new CopilotActionProposalDto(
            ActionId: "p1",
            ActionType: CopilotActionCatalog.HrmsPayrollUpdateStatus,
            Title: "",
            Summary: "",
            RiskLevel: "low",
            TargetId: null,
            RequiredScope: "",
            Fields: [],
            Parameters: new Dictionary<string, string>
            {
                ["payMonth"] = "2026-12",
                ["status"] = "open"
            });

        var sanitizedDraft = CopilotActionCatalog.SanitizeProposal(payrollDraft, UserRoles.Admin);
        Assert.NotNull(sanitizedDraft);
        Assert.Equal("draft", sanitizedDraft!.Parameters["status"]);
        Assert.Equal("medium", sanitizedDraft.RiskLevel);
    }

    #endregion
}

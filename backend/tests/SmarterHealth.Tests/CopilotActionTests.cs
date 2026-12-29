using System.Text.Json;
using SmarterHealth.Api.Services;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class CopilotActionTests
{
    private static CopilotActionProposalDto MakeProposal(
        string actionType,
        Dictionary<string, string> parameters,
        string? targetId = null,
        string status = "Proposed",
        string riskLevel = "low") =>
        new(
            ActionId: Guid.NewGuid().ToString("N"),
            ActionType: actionType,
            Title: "Test Action",
            Summary: "Test summary",
            RiskLevel: riskLevel,
            TargetId: targetId,
            RequiredScope: "Any",
            Fields: parameters.Select(kv => new CopilotActionFieldDto(kv.Key, kv.Key, kv.Value)).ToList(),
            Parameters: parameters,
            Status: status);

    [Theory]
    [InlineData("pdf", "pdf")]
    [InlineData("PDF", "pdf")]
    [InlineData("xlsx", "xlsx")]
    [InlineData("excel", "xlsx")]
    [InlineData("json", "json")]
    [InlineData("csv", "csv")]
    [InlineData("unknown_fmt", "csv")]
    public void SanitizeProposal_ExportBulk_PreservesSupportedFormats(string inputFormat, string expectedFormat)
    {
        var proposal = MakeProposal(
            CopilotActionCatalog.ExportBulk,
            new Dictionary<string, string>
            {
                ["dataset"] = "patients",
                ["format"] = inputFormat
            });

        var sanitized = CopilotActionCatalog.SanitizeProposal(proposal, UserRoles.Admin);

        Assert.NotNull(sanitized);
        Assert.Equal("patients", sanitized!.Parameters["dataset"]);
        Assert.Equal(expectedFormat, sanitized.Parameters["format"]);
        Assert.Equal("Proposed", sanitized.Status);
    }

    [Fact]
    public void SanitizeProposal_BlocksUnauthorizedRoleAndDatasetSpoofing()
    {
        var patientPayrollExport = MakeProposal(
            CopilotActionCatalog.ExportBulk,
            new Dictionary<string, string>
            {
                ["dataset"] = "hrms_payroll",
                ["format"] = "pdf"
            });

        Assert.Null(CopilotActionCatalog.SanitizeProposal(patientPayrollExport, UserRoles.Patient));
        Assert.Null(CopilotActionCatalog.SanitizeProposal(patientPayrollExport, UserRoles.FrontDesk));
        Assert.Null(CopilotActionCatalog.SanitizeProposal(patientPayrollExport, UserRoles.Doctor));
        Assert.NotNull(CopilotActionCatalog.SanitizeProposal(patientPayrollExport, UserRoles.Admin));

        var patientOwnRecords = MakeProposal(
            CopilotActionCatalog.ExportBulk,
            new Dictionary<string, string>
            {
                ["dataset"] = "my_records",
                ["format"] = "pdf"
            });
        var allowed = CopilotActionCatalog.SanitizeProposal(patientOwnRecords, UserRoles.Patient);
        Assert.NotNull(allowed);
        Assert.Equal("pdf", allowed!.Parameters["format"]);
    }

    [Fact]
    public void SanitizeProposal_ForcesProposedStatusAndRedactsPassword()
    {
        var spoofed = MakeProposal(
            CopilotActionCatalog.AdminUserRegister,
            new Dictionary<string, string>
            {
                ["fullName"] = "Jane Doe",
                ["email"] = "jane@clinic.local",
                ["password"] = "SuperSecret123!",
                ["role"] = "Doctor",
                ["injectedField"] = "evil"
            },
            status: "Executed",
            riskLevel: "low");

        var sanitized = CopilotActionCatalog.SanitizeProposal(spoofed, UserRoles.Admin);
        Assert.NotNull(sanitized);
        Assert.Equal("Proposed", sanitized!.Status);
        Assert.False(sanitized.Parameters.ContainsKey("injectedField"));

        var redacted = CopilotActionCatalog.RedactSensitiveFields(sanitized);
        Assert.Equal("••••••••", redacted.Parameters["password"]);
        Assert.Equal("••••••••", redacted.Fields.First(f => f.Key == "password").Value);
    }

    [Fact]
    public void CopilotTools_BuildGeminiToolsPayload_ExposesAllExportFormatsAndRespectsWriteFlag()
    {
        var disabledTools = CopilotTools.BuildGeminiToolsPayload(UserRoles.Admin, writeAccessEnabled: false);
        Assert.Empty(disabledTools);

        var adminTools = CopilotTools.BuildGeminiToolsPayload(UserRoles.Admin, writeAccessEnabled: true);
        var json = JsonSerializer.Serialize(adminTools);
        Assert.Contains("\"export_bulk\"", json);
        Assert.Contains("\"pdf\"", json);
        Assert.Contains("\"xlsx\"", json);
        Assert.Contains("\"csv\"", json);
        Assert.Contains("\"json\"", json);
    }

    [Theory]
    [InlineData("pdf", "pdf")]
    [InlineData("xlsx", "xlsx")]
    [InlineData("excel", "xlsx")]
    [InlineData("json", "json")]
    public void CopilotTools_TryParseSlashCommand_ExportSupportsPdfAndXlsx(string rawFormat, string expectedFormat)
    {
        var result = CopilotTools.TryParseSlashCommand(
            $"/export dataset=\"patients\" format=\"{rawFormat}\"",
            UserRoles.Admin,
            writeAccessEnabled: true,
            memoryEnabled: true);

        Assert.NotNull(result);
        Assert.NotNull(result!.ProposedAction);
        Assert.Equal(CopilotActionCatalog.ExportBulk, result.ProposedAction!.ActionType);
        Assert.Equal(expectedFormat, result.ProposedAction.Parameters["format"]);
    }

    [Fact]
    public void CopilotTools_TryConvertFunctionCallToProposal_PreservesPdfFormat()
    {
        using var doc = JsonDocument.Parse("""{"dataset":"hrms_payroll","format":"pdf"}""");
        var proposal = CopilotTools.TryConvertFunctionCallToProposal(
            "export_bulk",
            doc.RootElement,
            UserRoles.Admin);

        Assert.NotNull(proposal);
        Assert.Equal("hrms_payroll", proposal!.Parameters["dataset"]);
        Assert.Equal("pdf", proposal.Parameters["format"]);
    }
}

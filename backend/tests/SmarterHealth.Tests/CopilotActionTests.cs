using System.Text.Json;
using SmarterHealth.Api.Services;
using SmarterHealth.Api.Services.Copilot;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class CopilotActionTests
{
    private sealed class FakeHrmsEmployeeRepository : IHrmsEmployeeRepository
    {
        public Dictionary<string, HrmsEmployeeDto> ByCode { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<(string FullName, string Dept, string Role, string Shift, decimal Gross)> CreateCalls { get; } = [];
        public List<IReadOnlyList<HrmsEmployeeWriteItem>> BulkCreateCalls { get; } = [];
        public List<(int Id, string FullName, string Dept, string Role, string Shift, decimal Gross)> UpdateCalls { get; } = [];

        public Task<IReadOnlyList<HrmsEmployeeDto>> GetActiveEmployeesAsync(CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<HrmsEmployeeDto>>(ByCode.Values.ToList());

        public Task<HrmsEmployeeDto?> GetEmployeeByIdAsync(int employeeId, CancellationToken ct = default) =>
            Task.FromResult(ByCode.Values.FirstOrDefault(e => e.EmployeeId == employeeId));

        public Task<HrmsEmployeeDto?> GetEmployeeByCodeAsync(string employeeCode, CancellationToken ct = default) =>
            Task.FromResult(ByCode.GetValueOrDefault(employeeCode));

        public Task<IReadOnlyList<HrmsEmployeeDto>> GetEmployeesByCodesAsync(IEnumerable<string> employeeCodes, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<HrmsEmployeeDto>>(
                employeeCodes.Where(c => ByCode.ContainsKey(c)).Select(c => ByCode[c]).ToList());

        public Task<HrmsEmployeeDto> CreateEmployeeAsync(
            string fullName, string deptName, string roleTitle, string shiftType, decimal monthlyGross,
            Guid? userId = null, CancellationToken ct = default)
        {
            CreateCalls.Add((fullName, deptName, roleTitle, shiftType, monthlyGross));
            var dto = new HrmsEmployeeDto(
                EmployeeId: 100 + CreateCalls.Count,
                EmployeeCode: $"E{100 + CreateCalls.Count}",
                FullName: fullName,
                DepartmentId: 1,
                DepartmentName: deptName,
                RoleTitle: roleTitle,
                ShiftType: shiftType,
                MonthlyGross: monthlyGross,
                UserId: userId,
                IsActive: true,
                CreatedAt: DateTime.UtcNow);
            ByCode[dto.EmployeeCode] = dto;
            return Task.FromResult(dto);
        }

        public Task<IReadOnlyList<HrmsEmployeeDto>> BulkCreateEmployeesAsync(
            IReadOnlyList<HrmsEmployeeWriteItem> items, CancellationToken ct = default)
        {
            BulkCreateCalls.Add(items);
            var created = items.Select((item, idx) => new HrmsEmployeeDto(
                EmployeeId: 200 + idx,
                EmployeeCode: $"E{200 + idx}",
                FullName: item.FullName,
                DepartmentId: 1,
                DepartmentName: item.DeptName,
                RoleTitle: item.RoleTitle,
                ShiftType: item.ShiftType,
                MonthlyGross: item.MonthlyGross,
                UserId: item.UserId,
                IsActive: true,
                CreatedAt: DateTime.UtcNow)).ToList();
            return Task.FromResult<IReadOnlyList<HrmsEmployeeDto>>(created);
        }

        public Task<HrmsEmployeeDto?> UpdateEmployeeAsync(
            int employeeId, string fullName, string deptName, string roleTitle, string shiftType, decimal monthlyGross,
            CancellationToken ct = default)
        {
            UpdateCalls.Add((employeeId, fullName, deptName, roleTitle, shiftType, monthlyGross));
            var existing = ByCode.Values.FirstOrDefault(e => e.EmployeeId == employeeId);
            if (existing is null) return Task.FromResult<HrmsEmployeeDto?>(null);
            var updated = existing with
            {
                FullName = fullName,
                DepartmentName = deptName,
                RoleTitle = roleTitle,
                ShiftType = shiftType,
                MonthlyGross = monthlyGross
            };
            ByCode[existing.EmployeeCode] = updated;
            return Task.FromResult<HrmsEmployeeDto?>(updated);
        }

        public Task SyncMissingStaffUsersAsync(CancellationToken ct = default) => Task.CompletedTask;

        public Task EnsureStaffEmployeeForUserAsync(Guid userId, string fullName, string roleName, string? department, CancellationToken ct = default) =>
            Task.CompletedTask;
    }

    private static CopilotActionExecutor CreateExecutor(FakeHrmsEmployeeRepository employees) =>
        new(
            sender: null!,
            readDb: null!,
            writeDb: null!,
            currentUser: null!,
            hrmsEmployees: employees,
            hrmsLeaves: null!,
            hrmsAttendance: null!,
            hrmsPayroll: null!);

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

    [Theory]
    [InlineData("$12,500", "12500", 12500)]
    [InlineData("USD 85,500.50", "85500.50", 85500.50)]
    [InlineData("usd 65000", "65000", 65000)]
    [InlineData("  $  200,000  ", "200000", 200000)]
    [InlineData("12,500.75", "12500.75", 12500.75)]
    public void CurrencyHelpers_StripDecoratorsAndParseUsdFormats(string raw, string expectedStripped, double expectedAmount)
    {
        Assert.Equal(expectedStripped, CopilotActionExecutor.StripCurrencyDecorators(raw));
        Assert.Equal((decimal)expectedAmount, CopilotActionExecutor.ParseCurrencyAmount(raw));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("100cars")]
    [InlineData("abc")]
    [InlineData("₹1,50,000")]
    [InlineData("INR 85,500")]
    [InlineData("Rs. 65,000")]
    [InlineData("Rs 65000")]
    public void ParseCurrencyAmount_RejectsBlankMalformedAndNonUsdStrings(string? raw)
    {
        Assert.Null(CopilotActionExecutor.ParseCurrencyAmount(raw));
    }

    [Fact]
    public async Task ExecuteCreateEmployee_EnforcesMaxAllowedMonthlyGrossUsdCapAndRejectsNonUsd()
    {
        Assert.Equal(250_000m, CopilotActionExecutor.MaxAllowedMonthlyGrossUsd);

        var repo = new FakeHrmsEmployeeRepository();
        var executor = CreateExecutor(repo);

        var allowed = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeCreate, new Dictionary<string, string>
            {
                ["fullName"] = "Dr. Claire Bennett",
                ["departmentName"] = "Cardiology",
                ["roleTitle"] = "Senior Surgeon",
                ["shiftType"] = "Day",
                ["monthlyGross"] = "$185,000"
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.True(allowed.Success);
        Assert.Single(repo.CreateCalls);
        Assert.Equal(185_000m, repo.CreateCalls[0].Gross);

        var nonUsd = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeCreate, new Dictionary<string, string>
            {
                ["fullName"] = "Wrong Currency",
                ["departmentName"] = "Admin",
                ["roleTitle"] = "Staff",
                ["shiftType"] = "Day",
                ["monthlyGross"] = "₹1,50,000"
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.False(nonUsd.Success);
        Assert.Single(repo.CreateCalls);

        var overCap = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeCreate, new Dictionary<string, string>
            {
                ["fullName"] = "Director X",
                ["departmentName"] = "Executive",
                ["roleTitle"] = "Director",
                ["shiftType"] = "Day",
                ["monthlyGross"] = "USD 300,000"
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.False(overCap.Success);
        Assert.Contains("$", overCap.Message);
        Assert.Contains($"{250_000m:N0}", overCap.Message);
        Assert.Single(repo.CreateCalls);

        var overCeiling = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeCreate, new Dictionary<string, string>
            {
                ["fullName"] = "Over Ceiling",
                ["departmentName"] = "Admin",
                ["roleTitle"] = "Staff",
                ["shiftType"] = "Day",
                ["monthlyGross"] = "$12,000,000"
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.False(overCeiling.Success);
        Assert.Contains("$", overCeiling.Message);
        Assert.Contains($"{10_000_000m:N0}", overCeiling.Message);
        Assert.Single(repo.CreateCalls);
    }

    [Fact]
    public async Task ExecuteBulkCreateEmployees_ParsesUsdAndBlocksRowsAboveCapOrNonUsd()
    {
        var repo = new FakeHrmsEmployeeRepository();
        var executor = CreateExecutor(repo);

        var blockedCapJson = """
            [
              {"fullName":"Valid Nurse","departmentName":"ICU","roleTitle":"Nurse","shiftType":"Day","monthlyGross":"$12,000"},
              {"fullName":"Too Expensive","departmentName":"Admin","roleTitle":"Exec","shiftType":"Day","monthlyGross":"USD 300,000"}
            ]
            """;
        var blockedCap = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeBulkCreate, new Dictionary<string, string>
            {
                ["itemsJson"] = blockedCapJson
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.False(blockedCap.Success);
        Assert.Contains("$", blockedCap.Message);
        Assert.Contains($"{250_000m:N0}", blockedCap.Message);
        Assert.Empty(repo.BulkCreateCalls);

        var blockedNonUsdJson = """
            [
              {"fullName":"Wrong Currency","departmentName":"ICU","roleTitle":"Nurse","shiftType":"Day","monthlyGross":"₹1,20,000"}
            ]
            """;
        var blockedNonUsd = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeBulkCreate, new Dictionary<string, string>
            {
                ["itemsJson"] = blockedNonUsdJson
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.False(blockedNonUsd.Success);
        Assert.Empty(repo.BulkCreateCalls);

        var validJson = """
            [
              {"fullName":"Valid Nurse","departmentName":"ICU","roleTitle":"Nurse","shiftType":"Day","monthlyGross":"$12,000"},
              {"fullName":"Lab Tech","departmentName":"Pathology","roleTitle":"Technician","shiftType":"Night","monthlyGross":"USD 9,500"}
            ]
            """;
        var ok = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeBulkCreate, new Dictionary<string, string>
            {
                ["itemsJson"] = validJson
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.True(ok.Success);
        Assert.Single(repo.BulkCreateCalls);
        Assert.Equal(new[] { 12_000m, 9_500m }, repo.BulkCreateCalls[0].Select(i => i.MonthlyGross));
    }

    [Theory]
    [InlineData("$120,000", 120_000)]
    [InlineData("$75,000", 75_000)]
    [InlineData("USD 1", 1)]
    public async Task ExecuteUpdateEmployee_BlocksBothSalaryIncreasesAndDecreases(string newSalary, int expectedNewAmount)
    {
        var repo = new FakeHrmsEmployeeRepository();
        repo.ByCode["E101"] = new HrmsEmployeeDto(
            EmployeeId: 1,
            EmployeeCode: "E101",
            FullName: "Priya Nair",
            DepartmentId: 2,
            DepartmentName: "Nursing",
            RoleTitle: "Charge Nurse",
            ShiftType: "Day",
            MonthlyGross: 100_000m,
            UserId: null,
            IsActive: true,
            CreatedAt: DateTime.UtcNow);

        var executor = CreateExecutor(repo);

        var outcome = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeUpdate, new Dictionary<string, string>
            {
                ["employeeCode"] = "E101",
                ["monthlyGross"] = newSalary
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.False(outcome.Success);
        Assert.Contains("Salary safety blocked this change", outcome.Message);
        Assert.Contains($"${100_000m:N0}", outcome.Message);
        Assert.Contains($"${expectedNewAmount:N0}", outcome.Message);
        Assert.Empty(repo.UpdateCalls);
    }

    [Fact]
    public async Task ExecuteUpdateEmployee_AllowsNonSalaryUpdatesWhenGrossIsOmittedOrUnchanged()
    {
        var repo = new FakeHrmsEmployeeRepository();
        repo.ByCode["E101"] = new HrmsEmployeeDto(
            EmployeeId: 1,
            EmployeeCode: "E101",
            FullName: "Priya Nair",
            DepartmentId: 2,
            DepartmentName: "Nursing",
            RoleTitle: "Charge Nurse",
            ShiftType: "Day",
            MonthlyGross: 100_000m,
            UserId: null,
            IsActive: true,
            CreatedAt: DateTime.UtcNow);

        var executor = CreateExecutor(repo);

        var omittedGross = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeUpdate, new Dictionary<string, string>
            {
                ["employeeCode"] = "E101",
                ["shiftType"] = "Night",
                ["departmentName"] = "ICU"
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.True(omittedGross.Success);
        Assert.Single(repo.UpdateCalls);
        Assert.Equal("ICU", repo.UpdateCalls[0].Dept);
        Assert.Equal("Night", repo.UpdateCalls[0].Shift);
        Assert.Equal(100_000m, repo.UpdateCalls[0].Gross);

        var unchangedGross = await executor.DispatchActionAsync(
            MakeProposal(CopilotActionCatalog.HrmsEmployeeUpdate, new Dictionary<string, string>
            {
                ["employeeCode"] = "E101",
                ["roleTitle"] = "ICU Lead Nurse",
                ["monthlyGross"] = "$100,000.00"
            }),
            UserRoles.Admin,
            UserRoles.Admin,
            clientIp: null,
            CancellationToken.None);

        Assert.True(unchangedGross.Success);
        Assert.Equal(2, repo.UpdateCalls.Count);
        Assert.Equal("ICU Lead Nurse", repo.UpdateCalls[1].Role);
        Assert.Equal(100_000m, repo.UpdateCalls[1].Gross);
    }

    [Theory]
    [InlineData("$8,500/mo", "8500")]
    [InlineData("USD 12,500/mo", "12500")]
    [InlineData("6500", "6500")]
    public void CopilotTools_TryParseSlashCommand_AddEmployeeStripsUsdDecorators(string rawGross, string expectedGross)
    {
        var result = CopilotTools.TryParseSlashCommand(
            $"/add-employee name=\"Claire\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=\"{rawGross}\"",
            UserRoles.Admin,
            writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.False(result!.IsError);
        Assert.Equal(expectedGross, result.ProposedAction!.Parameters["monthlyGross"]);
    }

    [Theory]
    [InlineData("₹65,000/mo")]
    [InlineData("INR 80,000")]
    [InlineData("Rs. 1,25,000/mo")]
    public void CopilotTools_TryParseSlashCommand_AddEmployeeRejectsNonUsdCurrencies(string rawGross)
    {
        var result = CopilotTools.TryParseSlashCommand(
            $"/add-employee name=\"Claire\" dept=\"ICU\" role=\"Nurse\" shift=\"Day\" gross=\"{rawGross}\"",
            UserRoles.Admin,
            writeAccessEnabled: true);

        Assert.NotNull(result);
        Assert.True(result!.IsError);
        Assert.Null(result.ProposedAction);
    }
}

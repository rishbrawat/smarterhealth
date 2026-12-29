using System.Linq.Expressions;
using Microsoft.EntityFrameworkCore.Query;
using SmarterHealth.Api.Services;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class CopilotRagServiceTests
{
    private sealed class TestAsyncEnumerator<T>(IEnumerator<T> inner) : IAsyncEnumerator<T>
    {
        public T Current => inner.Current;
        public ValueTask<bool> MoveNextAsync() => new(inner.MoveNext());
        public ValueTask DisposeAsync()
        {
            inner.Dispose();
            return ValueTask.CompletedTask;
        }
    }

    private sealed class TestAsyncQueryProvider<TEntity>(IQueryProvider inner) : IAsyncQueryProvider
    {
        public IQueryable CreateQuery(Expression expression) => new TestAsyncEnumerable<TEntity>(expression);
        public IQueryable<TElement> CreateQuery<TElement>(Expression expression) => new TestAsyncEnumerable<TElement>(expression);
        public object? Execute(Expression expression) => inner.Execute(expression);
        public TResult Execute<TResult>(Expression expression) => inner.Execute<TResult>(expression);

        public TResult ExecuteAsync<TResult>(Expression expression, CancellationToken cancellationToken = default)
        {
            var expectedResultType = typeof(TResult).GetGenericArguments()[0];
            var result = typeof(IQueryProvider)
                .GetMethods()
                .Single(m => m.Name == nameof(IQueryProvider.Execute) && m.IsGenericMethod && m.GetParameters().Length == 1)
                .MakeGenericMethod(expectedResultType)
                .Invoke(this, [expression]);

            return (TResult)typeof(Task)
                .GetMethod(nameof(Task.FromResult))!
                .MakeGenericMethod(expectedResultType)
                .Invoke(null, [result])!;
        }
    }

    private sealed class TestAsyncEnumerable<T> : EnumerableQuery<T>, IAsyncEnumerable<T>, IQueryable<T>
    {
        public TestAsyncEnumerable(IEnumerable<T> enumerable) : base(enumerable) { }
        public TestAsyncEnumerable(Expression expression) : base(expression) { }
        public IAsyncEnumerator<T> GetAsyncEnumerator(CancellationToken cancellationToken = default) =>
            new TestAsyncEnumerator<T>(this.AsEnumerable().GetEnumerator());
        IQueryProvider IQueryable.Provider => new TestAsyncQueryProvider<T>(this);
    }

    private sealed class StubReadDbContext : IApplicationReadDbContext
    {
        public IQueryable<Role> Roles { get; init; } = new TestAsyncEnumerable<Role>([]);
        public IQueryable<User> Users { get; init; } = new TestAsyncEnumerable<User>([]);
        public IQueryable<Patient> Patients { get; init; } = new TestAsyncEnumerable<Patient>([]);
        public IQueryable<PreAuthorization> PreAuthorizations { get; init; } = new TestAsyncEnumerable<PreAuthorization>([]);
        public IQueryable<AuditLog> AuditLogs { get; init; } = new TestAsyncEnumerable<AuditLog>([]);
        public IQueryable<RefreshToken> RefreshTokens { get; init; } = new TestAsyncEnumerable<RefreshToken>([]);
        public IQueryable<CopilotConversation> CopilotConversations { get; init; } = new TestAsyncEnumerable<CopilotConversation>([]);
        public IQueryable<CopilotMessage> CopilotMessages { get; init; } = new TestAsyncEnumerable<CopilotMessage>([]);
        public IQueryable<CopilotActionAudit> CopilotActionAudits { get; init; } = new TestAsyncEnumerable<CopilotActionAudit>([]);
        public IQueryable<CopilotMemory> CopilotMemories { get; init; } = new TestAsyncEnumerable<CopilotMemory>([]);
    }

    private sealed class StubHrmsEmployeeRepo(IReadOnlyList<HrmsEmployeeDto> employees) : IHrmsEmployeeRepository
    {
        public Task<IReadOnlyList<HrmsEmployeeDto>> GetActiveEmployeesAsync(CancellationToken ct = default) => Task.FromResult(employees);
        public Task<HrmsEmployeeDto?> GetEmployeeByIdAsync(int employeeId, CancellationToken ct = default) => Task.FromResult(employees.FirstOrDefault(e => e.EmployeeId == employeeId));
        public Task<HrmsEmployeeDto?> GetEmployeeByCodeAsync(string employeeCode, CancellationToken ct = default) => Task.FromResult(employees.FirstOrDefault(e => e.EmployeeCode == employeeCode));
        public Task<IReadOnlyList<HrmsEmployeeDto>> GetEmployeesByCodesAsync(IEnumerable<string> employeeCodes, CancellationToken ct = default) => Task.FromResult<IReadOnlyList<HrmsEmployeeDto>>([]);
        public Task<HrmsEmployeeDto> CreateEmployeeAsync(string fullName, string deptName, string roleTitle, string shiftType, decimal monthlyGross, Guid? userId = null, CancellationToken ct = default) => throw new NotImplementedException();
        public Task<IReadOnlyList<HrmsEmployeeDto>> BulkCreateEmployeesAsync(IReadOnlyList<HrmsEmployeeWriteItem> items, CancellationToken ct = default) => throw new NotImplementedException();
        public Task<HrmsEmployeeDto?> UpdateEmployeeAsync(int employeeId, string fullName, string deptName, string roleTitle, string shiftType, decimal monthlyGross, CancellationToken ct = default) => throw new NotImplementedException();
        public Task SyncMissingStaffUsersAsync(CancellationToken ct = default) => Task.CompletedTask;
        public Task EnsureStaffEmployeeForUserAsync(Guid userId, string fullName, string roleName, string? department, CancellationToken ct = default) => Task.CompletedTask;
    }

    private sealed class StubHrmsLeaveRepo : IHrmsLeaveRepository
    {
        public Task<IReadOnlyList<HrmsLeaveDto>> GetLeavesAsync(int? top = null, CancellationToken ct = default) => Task.FromResult<IReadOnlyList<HrmsLeaveDto>>([]);
        public Task<HrmsLeaveDto> CreateLeaveAsync(int employeeId, string employeeCode, string employeeName, string leaveType, DateOnly fromDate, DateOnly toDate, string reason, CancellationToken ct = default) => throw new NotImplementedException();
        public Task<HrmsLeaveDto?> DecideLeaveAsync(int leaveRequestId, bool approved, CancellationToken ct = default) => throw new NotImplementedException();
    }

    private sealed class StubHrmsAttendanceRepo : IHrmsAttendanceRepository
    {
        public Task<IReadOnlyList<HrmsAttendanceDto>> GetAttendanceAsync(DateOnly? startDate, DateOnly? endDate, CancellationToken ct = default) => Task.FromResult<IReadOnlyList<HrmsAttendanceDto>>([]);
        public Task<HrmsAttendanceDto> UpsertAttendanceAsync(HrmsAttendanceWriteItem item, CancellationToken ct = default) => throw new NotImplementedException();
        public Task<IReadOnlyList<HrmsAttendanceDto>> BulkUpsertAttendanceAsync(IReadOnlyList<HrmsAttendanceWriteItem> items, CancellationToken ct = default) => throw new NotImplementedException();
    }

    private sealed class StubHrmsPayrollRepo : IHrmsPayrollRepository
    {
        public Task<Dictionary<string, string>> GetPayrollStatusesAsync(CancellationToken ct = default) => Task.FromResult(new Dictionary<string, string>());
        public Task<IReadOnlyList<HrmsPayrollRunDto>> GetRecentPayrollRunsAsync(int top = 6, CancellationToken ct = default) => Task.FromResult<IReadOnlyList<HrmsPayrollRunDto>>([]);
        public Task<bool> IsPayrollLockedAsync(string payMonth, CancellationToken ct = default) => Task.FromResult(false);
        public Task<bool> AnyPayrollLockedAsync(IEnumerable<string> payMonths, CancellationToken ct = default) => Task.FromResult(false);
        public Task<HrmsPayrollRunDto> UpsertPayrollStatusAsync(string payMonth, string status, CancellationToken ct = default) => throw new NotImplementedException();
    }

    private static CopilotRagService CreateService() =>
        new(
            readDb: null!,
            writeDb: null!,
            hrmsEmployees: null!,
            hrmsLeaves: null!,
            hrmsAttendance: null!,
            hrmsPayroll: null!,
            currentUser: null!);

    [Theory]
    [InlineData("hi")]
    [InlineData("Hello!")]
    [InlineData("hey")]
    [InlineData("good morning")]
    [InlineData("thanks!")]
    [InlineData("thank you")]
    [InlineData("who are you?")]
    [InlineData("what can you do")]
    [InlineData("help")]
    [InlineData("hi there team")]
    [InlineData("hello friendly bot")]
    [InlineData("ping")]
    public void ClassifyQuery_CasualGreetings_SkipSqlRagScan(string prompt)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.True(plan.IsCasual);
        Assert.Equal("casual", plan.PrimaryIntent);
        Assert.False(plan.AsksData);
        Assert.False(plan.NeedsPatients);
        Assert.False(plan.NeedsPreAuth);
        Assert.False(plan.NeedsHrms);
        Assert.False(plan.NeedsAttendance);
        Assert.False(plan.WantsAction);
    }

    [Theory]
    [InlineData("hi can you show patient SH-1001")]
    [InlineData("hello, list pending preauths")]
    [InlineData("Amit Rawat")]
    [InlineData("hi there I wanted to check in on the overall clinic dashboard metrics and active volume for today please")]
    public void ClassifyQuery_DataQueriesAndNonCasualText_EnableRagScan(string prompt)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.False(plan.IsCasual);
        Assert.True(plan.AsksData);
        Assert.NotEqual("casual", plan.PrimaryIntent);
    }

    [Fact]
    public void ClassifyQuery_BarePersonName_EnablesAllCoreDomainsForLookup()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("Amit Rawat");

        Assert.False(plan.IsCasual);
        Assert.True(plan.NeedsPatients);
        Assert.True(plan.NeedsPreAuth);
        Assert.True(plan.NeedsHrms);
        Assert.Contains("Amit", plan.SearchTerms);
        Assert.Contains("Rawat", plan.SearchTerms);
    }

    [Fact]
    public void ClassifyQuery_EmptyOrWhitespacePrompt_DoesNotThrowAndIsNotCasual()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("   ");

        Assert.False(plan.IsCasual);
        Assert.False(plan.AsksData);
        Assert.Empty(plan.Mrns);
        Assert.Empty(plan.PreAuthRefs);
        Assert.Empty(plan.EmployeeCodes);
        Assert.Empty(plan.LeaveIds);
        Assert.Empty(plan.SearchTerms);
    }

    [Fact]
    public void ClassifyQuery_ExtractsExactIdentifiers_UppercasedDistinctAndCapped()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(
            "Check sh-1001, SH-1001, SH-20045, pa-9001, PA-9001, PA-123456, emp-101, EMP102, e205, E205, #42, #42, leave id 15, leave no. 9, leave number 123, leave #88, leave 0");

        Assert.Equal(new[] { "SH-1001", "SH-20045" }, plan.Mrns);
        Assert.Equal(new[] { "PA-9001", "PA-123456" }, plan.PreAuthRefs);
        Assert.Equal(new[] { "EMP-101", "EMP102", "E205" }, plan.EmployeeCodes);
        Assert.Equal(new[] { 42, 15, 9, 123, 88 }, plan.LeaveIds);
        Assert.True(plan.NeedsPatients);
        Assert.True(plan.NeedsPreAuth);
        Assert.True(plan.NeedsHrms);
    }

    [Fact]
    public void ClassifyQuery_CapsExtractedIdentifiersAtTen()
    {
        var sut = CreateService();
        var mrns = string.Join(", ", Enumerable.Range(100, 14).Select(i => $"SH-{i}"));
        var refs = string.Join(", ", Enumerable.Range(200, 14).Select(i => $"PA-{i}"));
        var emps = string.Join(", ", Enumerable.Range(100, 14).Select(i => $"E{i}"));
        var leaves = string.Join(", ", Enumerable.Range(1, 14).Select(i => $"#{i}"));

        var plan = sut.ClassifyQuery($"{mrns} {refs} {emps} {leaves}");

        Assert.Equal(10, plan.Mrns.Count);
        Assert.Equal(10, plan.PreAuthRefs.Count);
        Assert.Equal(10, plan.EmployeeCodes.Count);
        Assert.Equal(10, plan.LeaveIds.Count);
        Assert.Equal(10, plan.SearchTerms.Count);
    }

    [Theory]
    [InlineData("export all patients")]
    [InlineData("export entire database")]
    [InlineData("download my records")]
    [InlineData("give me a full csv of patients")]
    [InlineData("full json export please")]
    [InlineData("full pdf report")]
    [InlineData("full xlsx dump")]
    [InlineData("full excel export")]
    [InlineData("bulk export preauths")]
    [InlineData("in a pdf format please")]
    [InlineData("send patients in pdf")]
    [InlineData("patients in xlsx format")]
    [InlineData("attendance in excel format")]
    [InlineData("export payroll")]
    [InlineData("export staff")]
    [InlineData("as pdf")]
    [InlineData("to xlsx")]
    [InlineData("dump users")]
    public void ClassifyQuery_BulkExportPhrases_SetWantsActionAndActionIntent(string prompt)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.False(plan.IsCasual);
        Assert.True(plan.WantsAction);
        Assert.Equal("action", plan.PrimaryIntent);
    }

    [Fact]
    public void ClassifyQuery_InAPdfFormatPlease_SetsTableActionAndNonCasualFlags()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("in a pdf format please");

        Assert.False(plan.IsCasual);
        Assert.True(plan.WantsTable);
        Assert.True(plan.WantsAction);
        Assert.Equal("action", plan.PrimaryIntent);
        Assert.True(plan.AsksData);
    }

    [Fact]
    public void ClassifyQuery_ReadOnlyPrefixWithPdfExportPhrase_StillTriggersBulkExportAction()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("Show me all patients in a pdf format please");

        Assert.True(plan.WantsAction);
        Assert.True(plan.WantsTable);
        Assert.True(plan.NeedsPatients);
        Assert.Equal("action", plan.PrimaryIntent);
    }

    [Theory]
    [InlineData("bulk register these patients")]
    [InlineData("bulk create employees from json")]
    [InlineData("batch update attendance records")]
    [InlineData("register a patient and then open a preauth")]
    [InlineData("create an employee and also mark attendance")]
    [InlineData("register user jane@clinic.local")]
    [InlineData("onboard user with Doctor role")]
    [InlineData("create new patient and submit preauth")]
    public void ClassifyQuery_MultiStepChainAndBulkPhrases_SetWantsAction(string prompt)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.False(plan.IsCasual);
        Assert.True(plan.WantsAction);
        Assert.Equal("action", plan.PrimaryIntent);
    }

    [Theory]
    [InlineData("show me a bar chart of preauth statuses", true, false, false)]
    [InlineData("visualize payroll distribution and trend", true, false, false)]
    [InlineData("analytics donut graph of patients", true, false, false)]
    [InlineData("give me a patient directory table", false, true, false)]
    [InlineData("compare departments in an excel spreadsheet", false, true, false)]
    [InlineData("export the staff roster to csv", false, true, false)]
    [InlineData("build a pptx slide deck for leadership", false, false, true)]
    [InlineData("create a powerpoint presentation summary", false, false, true)]
    [InlineData("make slides with a pie chart and comparison table", true, true, true)]
    public void ClassifyQuery_OutputFormatFlags_DetectedAccurately(
        string prompt,
        bool expectedChart,
        bool expectedTable,
        bool expectedSlides)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.False(plan.IsCasual);
        Assert.Equal(expectedChart, plan.WantsChart);
        Assert.Equal(expectedTable, plan.WantsTable);
        Assert.Equal(expectedSlides, plan.WantsSlides);
    }

    [Theory]
    [InlineData("How many patients are registered?", true, true, false, false)]
    [InlineData("List all pending pre-auth requests", true, true, false, false)]
    [InlineData("Show me employee E101 attendance this week", false, false, true, true)]
    [InlineData("What is the status of PA-1002?", true, true, false, false)]
    [InlineData("Summarize payroll for our staff", false, true, true, false)]
    [InlineData("Which patients have penicillin allergies?", true, false, false, false)]
    [InlineData("Find all urgent authorizations", false, true, false, false)]
    [InlineData("Explain our leave request breakdown", false, true, true, false)]
    public void ClassifyQuery_ReadOnlyQuestions_ExcludeWantsActionAndRouteDomains(
        string prompt,
        bool expectedPatients,
        bool expectedPreAuth,
        bool expectedHrms,
        bool expectedAttendance)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.False(plan.IsCasual);
        Assert.False(plan.WantsAction);
        Assert.Equal(expectedPatients, plan.NeedsPatients);
        Assert.Equal(expectedPreAuth, plan.NeedsPreAuth);
        Assert.Equal(expectedHrms, plan.NeedsHrms);
        Assert.Equal(expectedAttendance, plan.NeedsAttendance);
    }

    [Theory]
    [InlineData("Can you approve leave #5?")]
    [InlineData("Show me PA-1002 and approve it")]
    [InlineData("List E101 and update shift to Night")]
    [InlineData("Register patient Jane Doe born 1990-01-15")]
    [InlineData("Update phone number for SH-1001")]
    [InlineData("Deactivate patient SH-1009")]
    public void ClassifyQuery_ExplicitActionRequests_TriggerWantsAction(string prompt)
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery(prompt);

        Assert.False(plan.IsCasual);
        Assert.True(plan.WantsAction);
        Assert.Equal("action", plan.PrimaryIntent);
    }

    [Fact]
    public void ClassifyQuery_BroadOverviewPrompt_EnablesAllThreeDomains()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("Give me a clinic KPI overview dashboard snapshot");

        Assert.False(plan.IsCasual);
        Assert.False(plan.WantsAction);
        Assert.True(plan.NeedsPatients);
        Assert.True(plan.NeedsPreAuth);
        Assert.True(plan.NeedsHrms);
    }

    [Fact]
    public void ClassifyQuery_SearchTerms_FiltersStopWordsAndSingleCharacters()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("Please tell me about a patient with the penicillin allergy!");

        Assert.DoesNotContain("please", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.DoesNotContain("tell", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.DoesNotContain("the", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.DoesNotContain("a", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.Contains("patient", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.Contains("penicillin", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.Contains("allergy", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
    }

    [Fact]
    public void ClassifyQuery_SearchTerms_FiltersTwoCharStopWordsButPreservesAttendanceCodes()
    {
        var sut = CreateService();

        var plan = sut.ClassifyQuery("Who is on WO or HO in an ICU at night?");

        foreach (var stop in new[] { "is", "on", "or", "in", "an", "at" })
        {
            Assert.DoesNotContain(stop, plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        }

        Assert.Contains("WO", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.Contains("HO", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
        Assert.Contains("ICU", plan.SearchTerms, StringComparer.OrdinalIgnoreCase);
    }

    [Fact]
    public void ComputeTokenScore_ExactBeatsWholeWordBeatsSubstring()
    {
        const double baseWeight = 10.0;

        var exactId = CopilotRagService.ComputeTokenScore("SH-1001", "sh-1001", baseWeight, isIdentifier: true);
        var wholeWordId = CopilotRagService.ComputeTokenScore("Ref SH-1001 active", "SH-1001", baseWeight, isIdentifier: true);
        var substringId = CopilotRagService.ComputeTokenScore("XSH-10010", "SH-1001", baseWeight, isIdentifier: true);

        Assert.True(exactId > wholeWordId);
        Assert.True(wholeWordId > substringId);
        Assert.True(substringId > 0.0);

        var exactField = CopilotRagService.ComputeTokenScore("Cardiology", "cardiology", baseWeight, isIdentifier: false);
        var wholeWordField = CopilotRagService.ComputeTokenScore("Senior Cardiology Nurse", "cardiology", baseWeight, isIdentifier: false);
        var substringField = CopilotRagService.ComputeTokenScore("Neurocardiology", "cardiology", baseWeight, isIdentifier: false);

        Assert.True(exactField > wholeWordField);
        Assert.True(wholeWordField > substringField);
        Assert.Equal(20.0, exactField, precision: 6);
        Assert.Equal(15.0, wholeWordField, precision: 6);
        Assert.Equal(10.0, substringField, precision: 6);

        Assert.Equal(0.0, CopilotRagService.ComputeTokenScore("Cardiology", "oncology", baseWeight));
        Assert.Equal(0.0, CopilotRagService.ComputeTokenScore("   ", "cardiology", baseWeight));
        Assert.Equal(30.0, CopilotRagService.ComputeTokenScore("Cardiology", "cardiology", baseWeight, rarityWeight: 1.5), precision: 6);
    }

    [Fact]
    public void ComputeTermRarityWeights_RewardsRareTermsAndKeepsUniversalTermsAtOne()
    {
        var docs = new[]
        {
            "hospital cardiology nurse shift",
            "hospital cardiology doctor shift",
            "hospital radiology tech shift",
            "hospital pediatrics nurse shift",
            "hospital oncology specialist shift"
        };

        var weights = CopilotRagService.ComputeTermRarityWeights(["hospital", "oncology"], docs);

        Assert.Equal(1.0, weights["hospital"], precision: 6);
        Assert.True(weights["oncology"] > weights["hospital"]);
        Assert.InRange(weights["oncology"], 1.01, 1.65);

        Assert.Empty(CopilotRagService.ComputeTermRarityWeights([], docs));
        Assert.Equal(1.0, CopilotRagService.ComputeTermRarityWeights(["solo"], ["only one doc"])["solo"], precision: 6);
    }

    [Fact]
    public async Task BuildRagBundleAsync_AdminHrmsBundle_FormatsPayrollInInr()
    {
        var employees = new[]
        {
            new HrmsEmployeeDto(1, "E101", "Dr. Kavita Rao", 1, "Cardiology", "Consultant", "Day", 250_000m, null, true, DateTime.UtcNow),
            new HrmsEmployeeDto(2, "E102", "Rohan Mehta", 2, "ICU", "Nurse", "Night", 85_000m, null, true, DateTime.UtcNow)
        };

        var sut = new CopilotRagService(
            new StubReadDbContext(),
            writeDb: null!,
            new StubHrmsEmployeeRepo(employees),
            new StubHrmsLeaveRepo(),
            new StubHrmsAttendanceRepo(),
            new StubHrmsPayrollRepo(),
            currentUser: null!);

        var plan = sut.ClassifyQuery("Summarize payroll for our staff");
        var bundle = await sut.BuildRagBundleAsync("Summarize payroll for our staff", UserRoles.Admin, plan, CancellationToken.None);

        Assert.Contains($"TOTAL MONTHLY GROSS: ₹{335_000m:N0}", bundle.ContextText);
        Assert.Contains("DEPARTMENT PAYROLL (INR):", bundle.ContextText);
        Assert.Contains($"Cardiology: 1 staff | ₹{250_000m:N0}/mo", bundle.ContextText);
        Assert.Contains($"ICU: 1 staff | ₹{85_000m:N0}/mo", bundle.ContextText);
        Assert.Contains($"₹{335_000m:N0}/mo gross", bundle.DefaultSummary);
        Assert.DoesNotContain($"${335_000m:N0}", bundle.ContextText);

        var payrollChart = Assert.Single(bundle.DefaultCharts, c => c.Title.Contains("Payroll", StringComparison.OrdinalIgnoreCase));
        Assert.Equal("Monthly Payroll by Department (₹)", payrollChart.Title);
        Assert.Equal("INR", payrollChart.Unit);

        Assert.NotNull(bundle.DefaultTable);
        Assert.Contains("Monthly Gross (INR)", bundle.DefaultTable!.Columns);
        Assert.Contains(bundle.DefaultTable.Rows, r => r[0] == "Cardiology" && r[2] == $"₹{250_000m:N0}");
    }
}

using SmarterHealth.Api.Services;

namespace SmarterHealth.Tests;

public sealed class CopilotRagServiceTests
{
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
}

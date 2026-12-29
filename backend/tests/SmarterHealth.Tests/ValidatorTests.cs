using SmarterHealth.Application.Features.Auth;
using SmarterHealth.Application.Features.Patients;
using SmarterHealth.Application.Features.PreAuthorizations;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class ValidatorTests
{
    private readonly RegisterUserCommandValidator _validator = new();
    private readonly LoginUserCommandValidator _loginValidator = new();
    private readonly RegisterPatientCommandValidator _registerPatientValidator = new();
    private readonly UpdatePatientDemographicsCommandValidator _updatePatientValidator = new();
    private readonly CreatePreAuthorizationCommandValidator _createPreAuthValidator = new();
    private readonly UpdatePreAuthStatusCommandValidator _updatePreAuthStatusValidator = new();

    [Theory]
    [InlineData(UserRoles.Admin)]
    [InlineData(UserRoles.Doctor)]
    [InlineData(UserRoles.Patient)]
    [InlineData(UserRoles.FrontDesk)]
    public void RegisterUserCommandValidator_AllowsAllSupportedRoles(string role)
    {
        var command = new RegisterUserCommand(
            FullName: "Priya Patel",
            Email: "priya.patel@smarterhealth.example",
            Password: "Password123!",
            Role: role,
            Department: "Cardiology");

        var result = _validator.Validate(command);

        Assert.True(result.IsValid);
    }

    [Fact]
    public void RegisterUserCommandValidator_AllowsNullDepartment()
    {
        var command = new RegisterUserCommand(
            FullName: "Amit Kumar",
            Email: "amit@smarterhealth.example",
            Password: "StrongPassword1",
            Role: UserRoles.Patient,
            Department: null);

        var result = _validator.Validate(command);

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void RegisterUserCommandValidator_RejectsEmptyFullName(string fullName)
    {
        var command = new RegisterUserCommand(
            FullName: fullName,
            Email: "valid@smarterhealth.example",
            Password: "Password123!",
            Role: UserRoles.FrontDesk,
            Department: "Intake");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.FullName));
    }

    [Fact]
    public void RegisterUserCommandValidator_RejectsOverlongFullName()
    {
        var command = new RegisterUserCommand(
            FullName: new string('A', 151),
            Email: "valid@smarterhealth.example",
            Password: "Password123!",
            Role: UserRoles.FrontDesk,
            Department: "Intake");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.FullName));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not-an-email")]
    [InlineData("missing-domain@")]
    public void RegisterUserCommandValidator_RejectsInvalidEmail(string email)
    {
        var command = new RegisterUserCommand(
            FullName: "Priya Patel",
            Email: email,
            Password: "Password123!",
            Role: UserRoles.Doctor,
            Department: "Neurology");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.Email));
    }

    [Theory]
    [InlineData("")]
    [InlineData("short")]
    [InlineData("1234567")]
    public void RegisterUserCommandValidator_RejectsShortOrEmptyPassword(string password)
    {
        var command = new RegisterUserCommand(
            FullName: "Priya Patel",
            Email: "priya@smarterhealth.example",
            Password: password,
            Role: UserRoles.Doctor,
            Department: "Neurology");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.Password));
    }

    [Theory]
    [InlineData("")]
    [InlineData("SuperUser")]
    [InlineData("admin")]
    public void RegisterUserCommandValidator_RejectsInvalidRole(string role)
    {
        var command = new RegisterUserCommand(
            FullName: "Priya Patel",
            Email: "priya@smarterhealth.example",
            Password: "Password123!",
            Role: role,
            Department: "Operations");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.Role));
    }

    [Fact]
    public void RegisterUserCommandValidator_RejectsOverlongDepartment()
    {
        var command = new RegisterUserCommand(
            FullName: "Priya Patel",
            Email: "priya@smarterhealth.example",
            Password: "Password123!",
            Role: UserRoles.FrontDesk,
            Department: new string('D', 101));

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.Department));
    }

    [Fact]
    public void RegisterUserCommandValidator_RejectsSingleCharacterFullName()
    {
        var command = new RegisterUserCommand(
            FullName: "A",
            Email: "a@smarterhealth.example",
            Password: "Password123!",
            Role: UserRoles.FrontDesk,
            Department: "Intake");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.FullName));
    }

    [Theory]
    [InlineData("        ")]
    [InlineData("alllowercase1")]
    [InlineData("ALLUPPERCASE1")]
    [InlineData("NoDigitsHere")]
    public void RegisterUserCommandValidator_RejectsWeakOrWhitespacePassword(string password)
    {
        var command = new RegisterUserCommand(
            FullName: "Priya Patel",
            Email: "priya@smarterhealth.example",
            Password: password,
            Role: UserRoles.Doctor,
            Department: "Cardiology");

        var result = _validator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterUserCommand.Password));
    }

    [Fact]
    public void LoginUserCommandValidator_AllowsValidCredentials()
    {
        var command = new LoginUserCommand("priya@smarterhealth.example", "Password123!");

        var result = _loginValidator.Validate(command);

        Assert.True(result.IsValid);
    }

    [Fact]
    public void LoginUserCommandValidator_RejectsOverlongEmailAndPassword()
    {
        var email = $"{new string('a', 245)}@example.com";
        var password = new string('p', 129);
        var command = new LoginUserCommand(email, password);

        var result = _loginValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(LoginUserCommand.Email));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(LoginUserCommand.Password));
    }

    private static RegisterPatientCommand ValidRegisterPatientCommand() => new(
        FirstName: "Asha",
        MiddleName: null,
        LastName: "Sharma",
        DateOfBirth: new DateOnly(1990, 5, 15),
        Gender: PatientGenders.Female,
        MaritalStatus: null,
        PreferredLanguage: null,
        BloodGroup: "O+",
        Phone: "+1 (555) 123-4567",
        AlternatePhone: null,
        Email: "asha@example.com",
        AddressLine1: "100 Main St",
        AddressLine2: null,
        City: "Austin",
        StateProvince: "TX",
        PostalCode: "78701",
        Country: "USA",
        EmergencyContactName: null,
        EmergencyContactPhone: null,
        EmergencyContactRelation: null,
        Allergies: null,
        PrimaryInsuranceProvider: null,
        InsurancePolicyNumber: null,
        InsuranceGroupNumber: null,
        RegistrationSource: RegistrationSources.Manual);

    [Fact]
    public void RegisterPatientCommandValidator_AllowsValidPatient()
    {
        var result = _registerPatientValidator.Validate(ValidRegisterPatientCommand());

        Assert.True(result.IsValid);
    }

    [Fact]
    public void RegisterPatientCommandValidator_RejectsDateOfBirthBefore1900()
    {
        var command = ValidRegisterPatientCommand() with { DateOfBirth = new DateOnly(1899, 12, 31) };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.DateOfBirth));
    }

    [Theory]
    [InlineData("123")]
    [InlineData("abc-defg")]
    public void RegisterPatientCommandValidator_RejectsInvalidPhone(string phone)
    {
        var command = ValidRegisterPatientCommand() with { Phone = phone };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.Phone));
    }

    [Theory]
    [InlineData("12")]
    [InlineData("123!@#")]
    public void RegisterPatientCommandValidator_RejectsInvalidPostalCode(string postalCode)
    {
        var command = ValidRegisterPatientCommand() with { PostalCode = postalCode };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.PostalCode));
    }

    [Fact]
    public void RegisterPatientCommandValidator_RejectsInvalidRegistrationSource()
    {
        var command = ValidRegisterPatientCommand() with { RegistrationSource = "Portal" };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.RegistrationSource));
    }

    [Fact]
    public void RegisterPatientCommandValidator_RequiresEmergencyContactPairAndInsuranceProvider()
    {
        var command = ValidRegisterPatientCommand() with
        {
            EmergencyContactPhone = "555-0199",
            InsurancePolicyNumber = "POL-12345"
        };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.EmergencyContactName));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.PrimaryInsuranceProvider));
    }

    [Fact]
    public void RegisterPatientCommandValidator_RequiresEmergencyContactPhoneWhenNameProvided()
    {
        var command = ValidRegisterPatientCommand() with { EmergencyContactName = "Rohan Sharma" };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.EmergencyContactPhone));
    }

    [Fact]
    public void RegisterPatientCommandValidator_RejectsOverlongOptionalFields()
    {
        var command = ValidRegisterPatientCommand() with
        {
            Allergies = new string('A', 501),
            PrimaryInsuranceProvider = new string('P', 151),
            InsuranceGroupNumber = new string('G', 101)
        };

        var result = _registerPatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.Allergies));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.PrimaryInsuranceProvider));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(RegisterPatientCommand.InsuranceGroupNumber));
    }

    [Fact]
    public void UpdatePatientDemographicsCommandValidator_RejectsInvalidGenderWithClearMessage()
    {
        var command = new UpdatePatientDemographicsCommand(
            PatientId: Guid.NewGuid(),
            FirstName: "Asha",
            MiddleName: null,
            LastName: "Sharma",
            DateOfBirth: new DateOnly(1990, 5, 15),
            Gender: "InvalidGender",
            MaritalStatus: null,
            PreferredLanguage: null,
            BloodGroup: null,
            Phone: "555-123-4567",
            AlternatePhone: null,
            Email: null,
            AddressLine1: "100 Main St",
            AddressLine2: null,
            City: "Austin",
            StateProvince: "TX",
            PostalCode: "78701",
            Country: null,
            EmergencyContactName: null,
            EmergencyContactPhone: null,
            EmergencyContactRelation: null,
            Allergies: null,
            PrimaryInsuranceProvider: null,
            InsurancePolicyNumber: null,
            InsuranceGroupNumber: null);

        var result = _updatePatientValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e =>
            e.PropertyName == nameof(UpdatePatientDemographicsCommand.Gender) &&
            e.ErrorMessage == "Select a valid gender.");
    }

    private static CreatePreAuthorizationCommand ValidCreatePreAuthCommand() => new(
        PatientId: Guid.NewGuid(),
        InsuranceProvider: "Blue Cross",
        PolicyNumber: "BC-998877",
        GroupNumber: "GRP-10",
        RequestingPhysician: "Dr. Priya Patel",
        FacilityName: "City General Hospital",
        DiagnosisCode: "M54.5",
        DiagnosisDescription: "Low back pain",
        ProcedureCode: "72148",
        ProcedureDescription: "MRI lumbar spine without contrast",
        RequestedServiceDate: DateOnly.FromDateTime(DateTime.UtcNow).AddDays(7),
        UrgencyLevel: UrgencyLevels.Routine,
        EstimatedCost: 2500m,
        ClinicalJustification: "Persistent radicular pain unresponsive to 6 weeks of therapy.");

    [Fact]
    public void CreatePreAuthorizationCommandValidator_AllowsValidCommand()
    {
        var result = _createPreAuthValidator.Validate(ValidCreatePreAuthCommand());

        Assert.True(result.IsValid);
    }

    [Theory]
    [InlineData("M5", "72148")]
    [InlineData("M54.5$", "72148")]
    [InlineData("M54.5", "721")]
    [InlineData("M54.5", "72148!")]
    public void CreatePreAuthorizationCommandValidator_RejectsInvalidCodes(string diagnosisCode, string procedureCode)
    {
        var command = ValidCreatePreAuthCommand() with
        {
            DiagnosisCode = diagnosisCode,
            ProcedureCode = procedureCode
        };

        var result = _createPreAuthValidator.Validate(command);

        Assert.False(result.IsValid);
    }

    [Fact]
    public void CreatePreAuthorizationCommandValidator_RejectsOutOfRangeDateCostAndJustification()
    {
        var command = ValidCreatePreAuthCommand() with
        {
            RequestedServiceDate = new DateOnly(1999, 12, 31),
            EstimatedCost = 10_000_001m,
            ClinicalJustification = "Too short",
            GroupNumber = new string('G', 101)
        };

        var result = _createPreAuthValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(CreatePreAuthorizationCommand.RequestedServiceDate));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(CreatePreAuthorizationCommand.EstimatedCost));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(CreatePreAuthorizationCommand.ClinicalJustification));
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(CreatePreAuthorizationCommand.GroupNumber));
    }

    [Fact]
    public void UpdatePreAuthStatusCommandValidator_RequiresAuthCodeWhenApproved()
    {
        var command = new UpdatePreAuthStatusCommand(
            Guid.NewGuid(),
            PreAuthStatuses.Approved,
            PayerAuthorizationCode: "",
            ReviewerNotes: null);

        var result = _updatePreAuthStatusValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(UpdatePreAuthStatusCommand.PayerAuthorizationCode));
    }

    [Theory]
    [InlineData(PreAuthStatuses.Denied)]
    [InlineData(PreAuthStatuses.MoreInfoRequired)]
    public void UpdatePreAuthStatusCommandValidator_RequiresReviewerNotesWhenDeniedOrMoreInfo(string status)
    {
        var command = new UpdatePreAuthStatusCommand(
            Guid.NewGuid(),
            status,
            PayerAuthorizationCode: null,
            ReviewerNotes: "   ");

        var result = _updatePreAuthStatusValidator.Validate(command);

        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, e => e.PropertyName == nameof(UpdatePreAuthStatusCommand.ReviewerNotes));
    }
}

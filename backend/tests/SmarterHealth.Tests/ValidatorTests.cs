using SmarterHealth.Application.Features.Auth;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class ValidatorTests
{
    private readonly RegisterUserCommandValidator _validator = new();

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
}

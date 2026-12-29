using FluentValidation;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Validates <see cref="RegisterPatientCommand"/> fields against clinical schema rules.
/// </summary>
public sealed class RegisterPatientCommandValidator : AbstractValidator<RegisterPatientCommand>
{
    private const string PhonePattern = @"^\+?[\d\s().-]{7,32}$";
    private const string PostalCodePattern = @"^[A-Za-z0-9\s-]{3,24}$";
    private static readonly DateOnly MinDateOfBirth = new(1900, 1, 1);

    /// <summary>Configures validation rules for new patient registration.</summary>
    public RegisterPatientCommandValidator()
    {
        RuleFor(x => x.FirstName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.MiddleName).MaximumLength(100);
        RuleFor(x => x.LastName).NotEmpty().MaximumLength(100);
        RuleFor(x => x.DateOfBirth)
            .GreaterThanOrEqualTo(MinDateOfBirth).WithMessage("Date of birth must be on or after 1900-01-01.")
            .LessThanOrEqualTo(_ => DateOnly.FromDateTime(DateTime.UtcNow));
        RuleFor(x => x.Gender).Must(PatientGenders.All.Contains).WithMessage("Select a valid gender.");
        RuleFor(x => x.MaritalStatus).MaximumLength(32);
        RuleFor(x => x.PreferredLanguage).MaximumLength(64);
        RuleFor(x => x.BloodGroup).MaximumLength(10);
        RuleFor(x => x.Phone)
            .NotEmpty()
            .MinimumLength(7)
            .MaximumLength(32)
            .Matches(PhonePattern).WithMessage("Enter a valid phone number.");
        RuleFor(x => x.AlternatePhone)
            .MaximumLength(32)
            .Matches(PhonePattern).WithMessage("Enter a valid alternate phone number.")
            .When(x => !string.IsNullOrWhiteSpace(x.AlternatePhone));
        RuleFor(x => x.Email)
            .EmailAddress()
            .MaximumLength(256)
            .When(x => !string.IsNullOrWhiteSpace(x.Email));
        RuleFor(x => x.AddressLine1).NotEmpty().MaximumLength(200);
        RuleFor(x => x.AddressLine2).MaximumLength(200);
        RuleFor(x => x.City).NotEmpty().MaximumLength(100);
        RuleFor(x => x.StateProvince).NotEmpty().MaximumLength(100);
        RuleFor(x => x.PostalCode)
            .NotEmpty()
            .MinimumLength(3)
            .MaximumLength(24)
            .Matches(PostalCodePattern).WithMessage("Enter a valid postal code.");
        RuleFor(x => x.Country).MaximumLength(100);
        RuleFor(x => x.EmergencyContactName).MaximumLength(150);
        RuleFor(x => x.EmergencyContactName)
            .NotEmpty()
            .When(x => !string.IsNullOrWhiteSpace(x.EmergencyContactPhone))
            .WithMessage("Emergency contact name is required when an emergency contact phone is provided.");
        RuleFor(x => x.EmergencyContactPhone)
            .MaximumLength(32)
            .Matches(PhonePattern).WithMessage("Enter a valid emergency contact phone number.")
            .When(x => !string.IsNullOrWhiteSpace(x.EmergencyContactPhone));
        RuleFor(x => x.EmergencyContactPhone)
            .NotEmpty()
            .When(x => !string.IsNullOrWhiteSpace(x.EmergencyContactName))
            .WithMessage("Emergency contact phone is required when an emergency contact name is provided.");
        RuleFor(x => x.EmergencyContactRelation).MaximumLength(64);
        RuleFor(x => x.Allergies).MaximumLength(500);
        RuleFor(x => x.PrimaryInsuranceProvider).MaximumLength(150);
        RuleFor(x => x.PrimaryInsuranceProvider)
            .NotEmpty()
            .When(x => !string.IsNullOrWhiteSpace(x.InsurancePolicyNumber))
            .WithMessage("Primary insurance provider is required when an insurance policy number is provided.");
        RuleFor(x => x.InsurancePolicyNumber).MaximumLength(100);
        RuleFor(x => x.InsuranceGroupNumber).MaximumLength(100);
        RuleFor(x => x.RegistrationSource)
            .Must(s => s is RegistrationSources.Manual or RegistrationSources.Ai)
            .WithMessage("Registration source must be Manual or AI.");
    }
}

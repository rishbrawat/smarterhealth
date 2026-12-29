using FluentValidation;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Validates <see cref="CreatePreAuthorizationCommand"/> payloads prior to submission.
/// </summary>
public sealed class CreatePreAuthorizationCommandValidator : AbstractValidator<CreatePreAuthorizationCommand>
{
    private const decimal MaxEstimatedCost = 10_000_000m;
    private static readonly DateOnly MinServiceDate = new(2000, 1, 1);

    /// <summary>Configures validation rules for pre-authorization submission.</summary>
    public CreatePreAuthorizationCommandValidator()
    {
        RuleFor(x => x.PatientId).NotEmpty();
        RuleFor(x => x.InsuranceProvider).NotEmpty().MaximumLength(150);
        RuleFor(x => x.PolicyNumber).NotEmpty().MaximumLength(100);
        RuleFor(x => x.GroupNumber).MaximumLength(100);
        RuleFor(x => x.RequestingPhysician).NotEmpty().MaximumLength(150);
        RuleFor(x => x.FacilityName).NotEmpty().MaximumLength(150);
        RuleFor(x => x.DiagnosisCode)
            .NotEmpty()
            .MaximumLength(32)
            .Matches(@"^[A-Za-z0-9.-]{3,32}$")
            .WithMessage("Diagnosis code must be a valid ICD-10 code (3-32 alphanumeric, dot, or hyphen characters).");
        RuleFor(x => x.DiagnosisDescription).NotEmpty().MaximumLength(300);
        RuleFor(x => x.ProcedureCode)
            .NotEmpty()
            .MaximumLength(32)
            .Matches(@"^[A-Za-z0-9-]{4,32}$")
            .WithMessage("Procedure code must be a valid CPT/HCPCS code (4-32 alphanumeric or hyphen characters).");
        RuleFor(x => x.ProcedureDescription).NotEmpty().MaximumLength(300);
        RuleFor(x => x.RequestedServiceDate)
            .GreaterThanOrEqualTo(MinServiceDate)
            .WithMessage("Requested service date must be on or after 2000-01-01.")
            .LessThanOrEqualTo(_ => DateOnly.FromDateTime(DateTime.UtcNow).AddYears(5))
            .WithMessage("Requested service date cannot be more than 5 years in the future.");
        RuleFor(x => x.UrgencyLevel).Must(UrgencyLevels.All.Contains).WithMessage("Select a valid urgency level.");
        RuleFor(x => x.EstimatedCost)
            .GreaterThanOrEqualTo(0)
            .LessThanOrEqualTo(MaxEstimatedCost)
            .When(x => x.EstimatedCost.HasValue);
        RuleFor(x => x.ClinicalJustification).NotEmpty().MinimumLength(10).MaximumLength(4000);
    }
}

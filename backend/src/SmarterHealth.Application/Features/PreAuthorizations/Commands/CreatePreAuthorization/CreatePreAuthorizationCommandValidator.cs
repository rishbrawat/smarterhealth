using FluentValidation;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Validates <see cref="CreatePreAuthorizationCommand"/> payloads prior to submission.
/// </summary>
public sealed class CreatePreAuthorizationCommandValidator : AbstractValidator<CreatePreAuthorizationCommand>
{
    /// <summary>Configures validation rules for pre-authorization submission.</summary>
    public CreatePreAuthorizationCommandValidator()
    {
        RuleFor(x => x.PatientId).NotEmpty();
        RuleFor(x => x.InsuranceProvider).NotEmpty().MaximumLength(150);
        RuleFor(x => x.PolicyNumber).NotEmpty().MaximumLength(100);
        RuleFor(x => x.RequestingPhysician).NotEmpty().MaximumLength(150);
        RuleFor(x => x.FacilityName).NotEmpty().MaximumLength(150);
        RuleFor(x => x.DiagnosisCode).NotEmpty().MaximumLength(32);
        RuleFor(x => x.DiagnosisDescription).NotEmpty().MaximumLength(300);
        RuleFor(x => x.ProcedureCode).NotEmpty().MaximumLength(32);
        RuleFor(x => x.ProcedureDescription).NotEmpty().MaximumLength(300);
        RuleFor(x => x.UrgencyLevel).Must(UrgencyLevels.All.Contains);
        RuleFor(x => x.EstimatedCost).GreaterThanOrEqualTo(0).When(x => x.EstimatedCost.HasValue);
        RuleFor(x => x.ClinicalJustification).NotEmpty().MaximumLength(4000);
    }
}

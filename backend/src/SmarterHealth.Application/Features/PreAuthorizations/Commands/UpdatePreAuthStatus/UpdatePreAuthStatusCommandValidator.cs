using FluentValidation;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Validates <see cref="UpdatePreAuthStatusCommand"/> inputs.
/// </summary>
public sealed class UpdatePreAuthStatusCommandValidator : AbstractValidator<UpdatePreAuthStatusCommand>
{
    /// <summary>Configures validation rules for pre-authorization status transitions.</summary>
    public UpdatePreAuthStatusCommandValidator()
    {
        RuleFor(x => x.PreAuthId).NotEmpty();
        RuleFor(x => x.Status).Must(PreAuthStatuses.All.Contains).WithMessage("Invalid pre-authorization status.");
        RuleFor(x => x.PayerAuthorizationCode)
            .MaximumLength(100)
            .NotEmpty()
            .When(x => x.Status == PreAuthStatuses.Approved)
            .WithMessage("Payer authorization code is required when approving a pre-authorization.");
        RuleFor(x => x.ReviewerNotes)
            .MaximumLength(1000)
            .NotEmpty()
            .When(x => x.Status is PreAuthStatuses.Denied or PreAuthStatuses.MoreInfoRequired)
            .WithMessage("Reviewer notes are required when denying a pre-authorization or requesting more information.");
    }
}

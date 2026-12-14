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
        RuleFor(x => x.PayerAuthorizationCode).MaximumLength(100);
        RuleFor(x => x.ReviewerNotes).MaximumLength(1000);
    }
}

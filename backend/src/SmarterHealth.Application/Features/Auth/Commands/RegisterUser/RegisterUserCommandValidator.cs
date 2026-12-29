using FluentValidation;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Validates <see cref="RegisterUserCommand"/> payloads prior to handler execution.
/// </summary>
public sealed class RegisterUserCommandValidator : AbstractValidator<RegisterUserCommand>
{
    /// <summary>Configures validation rules for user registration.</summary>
    public RegisterUserCommandValidator()
    {
        RuleFor(x => x.FullName).NotEmpty().MinimumLength(2).MaximumLength(150);
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.Password)
            .NotEmpty()
            .Must(p => !string.IsNullOrWhiteSpace(p)).WithMessage("Password cannot be whitespace.")
            .MinimumLength(8)
            .MaximumLength(128)
            .Matches(@"[A-Z]").WithMessage("Password must contain at least one uppercase letter.")
            .Matches(@"[a-z]").WithMessage("Password must contain at least one lowercase letter.")
            .Matches(@"\d").WithMessage("Password must contain at least one digit.");
        RuleFor(x => x.Role)
            .NotEmpty()
            .Must(UserRoles.All.Contains)
            .WithMessage("Role must be Admin, Doctor, Patient, or FrontDesk.");
        RuleFor(x => x.Department).MaximumLength(100);
    }
}

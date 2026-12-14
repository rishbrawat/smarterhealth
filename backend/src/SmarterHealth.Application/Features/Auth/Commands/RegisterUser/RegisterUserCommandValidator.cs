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
        RuleFor(x => x.FullName).NotEmpty().MaximumLength(150);
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.Password).NotEmpty().MinimumLength(8).MaximumLength(128);
        RuleFor(x => x.Role)
            .NotEmpty()
            .Must(UserRoles.All.Contains)
            .WithMessage("Role must be Admin, Doctor, Patient, or FrontDesk.");
        RuleFor(x => x.Department).MaximumLength(100);
    }
}

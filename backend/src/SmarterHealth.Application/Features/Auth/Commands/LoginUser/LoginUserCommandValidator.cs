using FluentValidation;

namespace SmarterHealth.Application.Features.Auth;

/// <summary>
/// Validates <see cref="LoginUserCommand"/> requests.
/// </summary>
public sealed class LoginUserCommandValidator : AbstractValidator<LoginUserCommand>
{
    /// <summary>Configures validation rules for user sign-in.</summary>
    public LoginUserCommandValidator()
    {
        RuleFor(x => x.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(x => x.Password).NotEmpty().MaximumLength(128);
    }
}

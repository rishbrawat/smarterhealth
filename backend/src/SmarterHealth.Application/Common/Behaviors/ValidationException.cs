namespace SmarterHealth.Application.Common.Behaviors;

/// <summary>
/// Thrown when a MediatR command or query fails FluentValidation rules before handler execution.
/// </summary>
/// <param name="errors">Dictionary mapping property names to distinct validation error messages.</param>
public sealed class ValidationException(IReadOnlyDictionary<string, string[]> errors)
    : Exception("One or more validation errors occurred.")
{
    /// <summary>Gets the grouped validation error messages.</summary>
    public IReadOnlyDictionary<string, string[]> Errors { get; } = errors;
}

namespace SmarterHealth.Domain.ValueObjects;

/// <summary>
/// Immutable patient contact details owned by the <c>Patient</c> aggregate.
/// </summary>
/// <param name="Phone">Primary telephone number.</param>
/// <param name="AlternatePhone">Optional secondary telephone number.</param>
/// <param name="Email">Optional normalized email address used for patient portal linking.</param>
public sealed record ContactInfo(
    string Phone,
    string? AlternatePhone,
    string? Email
);

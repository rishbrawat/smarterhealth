namespace SmarterHealth.Domain.ValueObjects;

/// <summary>
/// Immutable emergency contact record owned by the <c>Patient</c> aggregate.
/// </summary>
/// <param name="Name">Emergency contact full name.</param>
/// <param name="Phone">Emergency contact telephone number.</param>
/// <param name="Relation">Relationship to the patient.</param>
public sealed record EmergencyContact(
    string? Name,
    string? Phone,
    string? Relation
);

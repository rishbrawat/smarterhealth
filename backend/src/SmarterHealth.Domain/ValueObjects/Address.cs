namespace SmarterHealth.Domain.ValueObjects;

/// <summary>
/// Immutable residential mailing address owned by the <c>Patient</c> aggregate.
/// </summary>
/// <param name="AddressLine1">Primary street address line.</param>
/// <param name="AddressLine2">Optional apartment, suite, or unit line.</param>
/// <param name="City">Municipality or city name.</param>
/// <param name="StateProvince">State, province, or region.</param>
/// <param name="PostalCode">ZIP or postal code.</param>
/// <param name="Country">Country name.</param>
public sealed record Address(
    string AddressLine1,
    string? AddressLine2,
    string City,
    string StateProvince,
    string PostalCode,
    string Country
);

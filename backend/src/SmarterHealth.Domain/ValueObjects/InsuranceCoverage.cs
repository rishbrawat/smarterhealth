namespace SmarterHealth.Domain.ValueObjects;

/// <summary>
/// Immutable primary payer coverage information owned by the <c>Patient</c> aggregate.
/// </summary>
/// <param name="PrimaryProvider">Primary health insurance payer name.</param>
/// <param name="PolicyNumber">Member or policy identification number.</param>
/// <param name="GroupNumber">Employer or plan group identifier.</param>
public sealed record InsuranceCoverage(
    string? PrimaryProvider,
    string? PolicyNumber,
    string? GroupNumber
);

namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Structured demographic extraction result returned by the AI patient intake pipeline.
/// </summary>
public sealed record AiExtractPatientResponseDto(
    string? FirstName,
    string? MiddleName,
    string? LastName,
    string? DateOfBirth,
    string? Gender,
    string? MaritalStatus,
    string? PreferredLanguage,
    string? BloodGroup,
    string? Phone,
    string? AlternatePhone,
    string? Email,
    string? AddressLine1,
    string? AddressLine2,
    string? City,
    string? StateProvince,
    string? PostalCode,
    string? Country,
    string? EmergencyContactName,
    string? EmergencyContactPhone,
    string? EmergencyContactRelation,
    string? Allergies,
    string? PrimaryInsuranceProvider,
    string? InsurancePolicyNumber,
    string? InsuranceGroupNumber,
    IReadOnlyList<string> MissingFields,
    string ExtractionNotes
);

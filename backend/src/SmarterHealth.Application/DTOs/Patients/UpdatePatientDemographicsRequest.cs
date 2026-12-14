namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Request body for updating an active patient's demographic, contact, residential, emergency, and insurance details.
/// The target patient identifier is supplied exclusively via the HTTP route parameter.
/// </summary>
public sealed record UpdatePatientDemographicsRequest(
    string FirstName,
    string? MiddleName,
    string LastName,
    DateOnly DateOfBirth,
    string Gender,
    string? MaritalStatus,
    string? PreferredLanguage,
    string? BloodGroup,
    string Phone,
    string? AlternatePhone,
    string? Email,
    string AddressLine1,
    string? AddressLine2,
    string City,
    string StateProvince,
    string PostalCode,
    string? Country,
    string? EmergencyContactName,
    string? EmergencyContactPhone,
    string? EmergencyContactRelation,
    string? Allergies,
    string? PrimaryInsuranceProvider,
    string? InsurancePolicyNumber,
    string? InsuranceGroupNumber
);

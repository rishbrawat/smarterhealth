using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Complete demographic, contact, address, emergency, and insurance projection of a patient record.
/// </summary>
public sealed record PatientDto(
    Guid PatientId,
    string MRN,
    string FirstName,
    string? MiddleName,
    string LastName,
    string DateOfBirth,
    int Age,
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
    string Country,
    string? EmergencyContactName,
    string? EmergencyContactPhone,
    string? EmergencyContactRelation,
    string? Allergies,
    string? PrimaryInsuranceProvider,
    string? InsurancePolicyNumber,
    string? InsuranceGroupNumber,
    string RegistrationSource,
    DateTime CreatedAt,
    DateTime UpdatedAt
)
{
    /// <summary>Maps a domain <see cref="Patient"/> aggregate into a flat <see cref="PatientDto"/>.</summary>
    public static PatientDto FromEntity(Patient p) => new(
        p.PatientId,
        p.MRN,
        p.FirstName,
        p.MiddleName,
        p.LastName,
        p.DateOfBirth.ToString("yyyy-MM-dd"),
        p.CalculateAge(),
        p.Gender,
        p.MaritalStatus,
        p.PreferredLanguage,
        p.BloodGroup,
        p.Contact.Phone,
        p.Contact.AlternatePhone,
        p.Contact.Email,
        p.ResidentialAddress.AddressLine1,
        p.ResidentialAddress.AddressLine2,
        p.ResidentialAddress.City,
        p.ResidentialAddress.StateProvince,
        p.ResidentialAddress.PostalCode,
        p.ResidentialAddress.Country,
        p.EmergencyContact.Name,
        p.EmergencyContact.Phone,
        p.EmergencyContact.Relation,
        p.Allergies,
        p.Insurance.PrimaryProvider,
        p.Insurance.PolicyNumber,
        p.Insurance.GroupNumber,
        p.RegistrationSource,
        p.CreatedAt,
        p.UpdatedAt
    );
}

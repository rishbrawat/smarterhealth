using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Command to register a new patient record manually or via AI-assisted intake verification.
/// </summary>
public sealed record RegisterPatientCommand(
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
    string? InsuranceGroupNumber,
    string RegistrationSource
) : IRequest<Result<PatientDto>>;

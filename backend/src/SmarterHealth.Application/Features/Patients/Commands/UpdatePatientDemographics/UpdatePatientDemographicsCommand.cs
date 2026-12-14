using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Command to update an active patient's demographic, contact, residential, emergency, and insurance details.
/// </summary>
public sealed record UpdatePatientDemographicsCommand(
    Guid PatientId,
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
) : IRequest<Result<PatientDto>>;

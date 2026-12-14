using MediatR;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.ValueObjects;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="RegisterPatientCommand"/> by allocating a sequential MRN and persisting the patient aggregate.
/// </summary>
public sealed class RegisterPatientCommandHandler(
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser)
    : IRequestHandler<RegisterPatientCommand, Result<PatientDto>>
{
    /// <inheritdoc />
    public async Task<Result<PatientDto>> Handle(RegisterPatientCommand request, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Result<PatientDto>.Failure(DomainError.Unauthorized("Auth.Required", "User must be authenticated."));
        }

        var mrn = await writeDb.GenerateNextMrnAsync(ct);

        var patient = Patient.Register(
            mrn,
            request.FirstName,
            request.MiddleName,
            request.LastName,
            request.DateOfBirth,
            request.Gender,
            request.MaritalStatus,
            request.PreferredLanguage,
            request.BloodGroup,
            new ContactInfo(request.Phone.Trim(), request.AlternatePhone?.Trim(), request.Email?.Trim().ToLowerInvariant()),
            new Address(
                request.AddressLine1.Trim(),
                request.AddressLine2?.Trim(),
                request.City.Trim(),
                request.StateProvince.Trim(),
                request.PostalCode.Trim(),
                string.IsNullOrWhiteSpace(request.Country) ? "United States" : request.Country.Trim()),
            new EmergencyContact(request.EmergencyContactName?.Trim(), request.EmergencyContactPhone?.Trim(), request.EmergencyContactRelation?.Trim()),
            request.Allergies,
            new InsuranceCoverage(request.PrimaryInsuranceProvider?.Trim(), request.InsurancePolicyNumber?.Trim(), request.InsuranceGroupNumber?.Trim()),
            request.RegistrationSource,
            currentUser.UserId.Value);

        writeDb.Patients.Add(patient);
        await writeDb.SaveChangesAsync(ct);

        return Result<PatientDto>.Success(PatientDto.FromEntity(patient));
    }
}

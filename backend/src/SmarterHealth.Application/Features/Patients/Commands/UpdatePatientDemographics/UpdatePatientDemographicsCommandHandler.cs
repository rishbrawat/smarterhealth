using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.ValueObjects;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="UpdatePatientDemographicsCommand"/> and commits audited changes.
/// </summary>
public sealed class UpdatePatientDemographicsCommandHandler(
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser)
    : IRequestHandler<UpdatePatientDemographicsCommand, Result<PatientDto>>
{
    /// <inheritdoc />
    public async Task<Result<PatientDto>> Handle(UpdatePatientDemographicsCommand request, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Result<PatientDto>.Failure(DomainError.Unauthorized("Auth.Required", "User must be authenticated."));
        }

        var patient = await writeDb.Patients
            .FirstOrDefaultAsync(p => p.PatientId == request.PatientId && p.IsActive, ct);
        if (patient is null)
        {
            return Result<PatientDto>.Failure(DomainError.NotFound("Patient.NotFound", "Patient record not found."));
        }

        patient.UpdateDemographics(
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
            currentUser.UserId.Value);

        await writeDb.SaveChangesAsync(ct);
        return Result<PatientDto>.Success(PatientDto.FromEntity(patient));
    }
}

using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="GetPatientPortalProfileQuery"/> by matching the authenticated email claim to an active patient chart.
/// </summary>
public sealed class GetPatientPortalProfileQueryHandler(
    IApplicationReadDbContext readDb,
    ICurrentUserService currentUser)
    : IRequestHandler<GetPatientPortalProfileQuery, Result<PatientPortalProfileDto>>
{
    /// <inheritdoc />
    public async Task<Result<PatientPortalProfileDto>> Handle(GetPatientPortalProfileQuery request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(currentUser.Email))
        {
            return Result<PatientPortalProfileDto>.Failure(
                DomainError.Unauthorized("Auth.Required", "User email claim is missing."));
        }

        var email = currentUser.Email.Trim().ToLowerInvariant();
        var patient = await readDb.Patients
            .FirstOrDefaultAsync(p => p.IsActive && p.Contact.Email == email, ct);

        if (patient is null)
        {
            return Result<PatientPortalProfileDto>.Success(new PatientPortalProfileDto(null, []));
        }

        var preAuths = await readDb.PreAuthorizations
            .Where(pa => pa.PatientId == patient.PatientId)
            .OrderByDescending(pa => pa.CreatedAt)
            .ToListAsync(ct);

        var patientName = $"{patient.FirstName} {patient.LastName}";
        return Result<PatientPortalProfileDto>.Success(new PatientPortalProfileDto(
            PatientDto.FromEntity(patient),
            preAuths.Select(pa => PreAuthorizationDto.FromEntity(pa, patient.MRN, patientName)).ToList()));
    }
}

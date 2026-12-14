using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="GetPatientByIdQuery"/> using <c>AsNoTracking</c> lookup.
/// </summary>
public sealed class GetPatientByIdQueryHandler(IApplicationReadDbContext readDb)
    : IRequestHandler<GetPatientByIdQuery, Result<PatientDto>>
{
    /// <inheritdoc />
    public async Task<Result<PatientDto>> Handle(GetPatientByIdQuery request, CancellationToken ct)
    {
        var patient = await readDb.Patients
            .FirstOrDefaultAsync(p => p.PatientId == request.PatientId && p.IsActive, ct);

        return patient is null
            ? Result<PatientDto>.Failure(DomainError.NotFound("Patient.NotFound", "Patient record not found."))
            : Result<PatientDto>.Success(PatientDto.FromEntity(patient));
    }
}

using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="DeactivatePatientCommand"/> and logs the archival action.
/// </summary>
public sealed class DeactivatePatientCommandHandler(
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser)
    : IRequestHandler<DeactivatePatientCommand, Result>
{
    /// <inheritdoc />
    public async Task<Result> Handle(DeactivatePatientCommand request, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Result.Failure(DomainError.Unauthorized("Auth.Required", "User must be authenticated."));
        }

        var patient = await writeDb.Patients
            .FirstOrDefaultAsync(p => p.PatientId == request.PatientId && p.IsActive, ct);
        if (patient is null)
        {
            return Result.Failure(DomainError.NotFound("Patient.NotFound", "Patient record not found."));
        }

        patient.Deactivate();
        writeDb.AuditLogs.Add(AuditLog.Create(
            currentUser.UserId.Value, "PATIENT_DEACTIVATE", "Patients", patient.PatientId.ToString(), $"Archived patient {patient.MRN}"));

        await writeDb.SaveChangesAsync(ct);
        return Result.Success();
    }
}

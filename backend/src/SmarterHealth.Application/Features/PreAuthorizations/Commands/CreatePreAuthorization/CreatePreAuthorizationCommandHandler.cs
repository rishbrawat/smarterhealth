using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Handles <see cref="CreatePreAuthorizationCommand"/> by generating a sequential reference number and committing the request.
/// </summary>
public sealed class CreatePreAuthorizationCommandHandler(
    IApplicationWriteDbContext writeDb,
    ICurrentUserService currentUser)
    : IRequestHandler<CreatePreAuthorizationCommand, Result<PreAuthorizationDto>>
{
    /// <inheritdoc />
    public async Task<Result<PreAuthorizationDto>> Handle(CreatePreAuthorizationCommand request, CancellationToken ct)
    {
        if (currentUser.UserId is null)
        {
            return Result<PreAuthorizationDto>.Failure(DomainError.Unauthorized("Auth.Required", "Authentication required."));
        }

        var patient = await writeDb.Patients
            .FirstOrDefaultAsync(p => p.PatientId == request.PatientId && p.IsActive, ct);
        if (patient is null)
        {
            return Result<PreAuthorizationDto>.Failure(DomainError.NotFound("Patient.NotFound", "Selected patient was not found."));
        }

        var reference = await writeDb.GenerateNextPreAuthReferenceAsync(ct);
        var entity = PreAuthorization.Submit(
            reference,
            patient.PatientId,
            request.InsuranceProvider,
            request.PolicyNumber,
            request.GroupNumber,
            request.RequestingPhysician,
            request.FacilityName,
            request.DiagnosisCode,
            request.DiagnosisDescription,
            request.ProcedureCode,
            request.ProcedureDescription,
            request.RequestedServiceDate,
            request.UrgencyLevel,
            request.EstimatedCost,
            request.ClinicalJustification,
            currentUser.UserId.Value);

        writeDb.PreAuthorizations.Add(entity);
        await writeDb.SaveChangesAsync(ct);

        return Result<PreAuthorizationDto>.Success(
            PreAuthorizationDto.FromEntity(entity, patient.MRN, $"{patient.FirstName} {patient.LastName}"));
    }
}

using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Command to initiate and submit a new insurance pre-authorization request for an active patient.
/// </summary>
public sealed record CreatePreAuthorizationCommand(
    Guid PatientId,
    string InsuranceProvider,
    string PolicyNumber,
    string? GroupNumber,
    string RequestingPhysician,
    string FacilityName,
    string DiagnosisCode,
    string DiagnosisDescription,
    string ProcedureCode,
    string ProcedureDescription,
    DateOnly RequestedServiceDate,
    string UrgencyLevel,
    decimal? EstimatedCost,
    string ClinicalJustification
) : IRequest<Result<PreAuthorizationDto>>;

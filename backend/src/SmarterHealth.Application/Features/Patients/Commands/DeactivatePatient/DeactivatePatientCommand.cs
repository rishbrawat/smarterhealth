using MediatR;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Command to soft-delete (archive) an active patient chart while preserving audit history.
/// </summary>
public sealed record DeactivatePatientCommand(Guid PatientId) : IRequest<Result>;

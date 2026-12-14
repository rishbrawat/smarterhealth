using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Query to retrieve a single active patient demographic record by identifier.
/// </summary>
public sealed record GetPatientByIdQuery(Guid PatientId) : IRequest<Result<PatientDto>>;

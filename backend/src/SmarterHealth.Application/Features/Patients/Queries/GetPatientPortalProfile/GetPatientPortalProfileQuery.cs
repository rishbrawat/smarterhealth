using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Query returning the authenticated patient's linked demographic dossier and pre-authorization history.
/// </summary>
public sealed record GetPatientPortalProfileQuery : IRequest<Result<PatientPortalProfileDto>>;

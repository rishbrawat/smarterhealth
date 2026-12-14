using SmarterHealth.Domain.Common;

namespace SmarterHealth.Domain.Events;

/// <summary>
/// Raised when a new insurance pre-authorization request is submitted for a patient.
/// </summary>
/// <param name="EventId">Unique event identifier.</param>
/// <param name="OccurredAtUtc">UTC timestamp when submission occurred.</param>
/// <param name="PreAuthId">Created pre-authorization identifier.</param>
/// <param name="ReferenceNumber">Sequential pre-authorization reference number.</param>
/// <param name="PatientId">Linked patient identifier.</param>
/// <param name="ProcedureCode">Requested CPT or HCPCS procedure code.</param>
/// <param name="SubmittedByUserId">Identifier of the staff member who submitted the request.</param>
public sealed record PreAuthorizationSubmittedDomainEvent(
    Guid EventId,
    DateTime OccurredAtUtc,
    Guid PreAuthId,
    string ReferenceNumber,
    Guid PatientId,
    string ProcedureCode,
    Guid SubmittedByUserId
) : IDomainEvent;

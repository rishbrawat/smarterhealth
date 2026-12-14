using SmarterHealth.Domain.Common;

namespace SmarterHealth.Domain.Events;

/// <summary>
/// Raised when an existing patient's demographic, contact, or coverage information is modified.
/// </summary>
/// <param name="EventId">Unique event identifier.</param>
/// <param name="OccurredAtUtc">UTC timestamp when the update occurred.</param>
/// <param name="PatientId">Updated patient identifier.</param>
/// <param name="Mrn">Patient Medical Record Number.</param>
/// <param name="UpdatedByUserId">Identifier of the staff member who performed the update.</param>
public sealed record PatientDemographicsUpdatedDomainEvent(
    Guid EventId,
    DateTime OccurredAtUtc,
    Guid PatientId,
    string Mrn,
    Guid UpdatedByUserId
) : IDomainEvent;

using SmarterHealth.Domain.Common;

namespace SmarterHealth.Domain.Events;

/// <summary>
/// Raised when a new patient demographic record is registered and assigned an MRN.
/// </summary>
/// <param name="EventId">Unique event identifier.</param>
/// <param name="OccurredAtUtc">UTC timestamp when registration occurred.</param>
/// <param name="PatientId">Registered patient identifier.</param>
/// <param name="Mrn">Sequential Medical Record Number assigned to the patient.</param>
/// <param name="RegistrationSource">Channel used to create the record (<c>Manual</c> or <c>AI</c>).</param>
/// <param name="RegisteredByUserId">Identifier of the staff member who completed registration.</param>
public sealed record PatientRegisteredDomainEvent(
    Guid EventId,
    DateTime OccurredAtUtc,
    Guid PatientId,
    string Mrn,
    string RegistrationSource,
    Guid RegisteredByUserId
) : IDomainEvent;

using SmarterHealth.Domain.Common;

namespace SmarterHealth.Domain.Events;

/// <summary>
/// Raised when a pre-authorization request's payer determination status changes.
/// </summary>
/// <param name="EventId">Unique event identifier.</param>
/// <param name="OccurredAtUtc">UTC timestamp when the status changed.</param>
/// <param name="PreAuthId">Pre-authorization identifier.</param>
/// <param name="ReferenceNumber">Pre-authorization reference number.</param>
/// <param name="NewStatus">Updated determination status.</param>
/// <param name="UpdatedByUserId">Identifier of the reviewer or staff member who recorded the change.</param>
public sealed record PreAuthorizationStatusChangedDomainEvent(
    Guid EventId,
    DateTime OccurredAtUtc,
    Guid PreAuthId,
    string ReferenceNumber,
    string NewStatus,
    Guid UpdatedByUserId
) : IDomainEvent;

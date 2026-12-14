namespace SmarterHealth.Domain.Common;

/// <summary>
/// Marker contract for immutable domain events raised by aggregate roots.
/// </summary>
public interface IDomainEvent
{
    /// <summary>Gets the unique identifier for this domain event occurrence.</summary>
    Guid EventId { get; }

    /// <summary>Gets the UTC timestamp when the domain event occurred.</summary>
    DateTime OccurredAtUtc { get; }
}

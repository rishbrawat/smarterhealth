namespace SmarterHealth.Domain.Common;

/// <summary>
/// Base class for domain aggregate roots that collect domain events for transactional auditing.
/// </summary>
public abstract class AggregateRoot
{
    private readonly List<IDomainEvent> _domainEvents = [];

    /// <summary>Gets the pending domain events raised during the current unit of work.</summary>
    public IReadOnlyCollection<IDomainEvent> DomainEvents => _domainEvents.AsReadOnly();

    /// <summary>Appends a domain event to be dispatched or audited when persistence commits.</summary>
    protected void RaiseDomainEvent(IDomainEvent domainEvent) => _domainEvents.Add(domainEvent);

    /// <summary>Clears all queued domain events after persistence processing.</summary>
    public void ClearDomainEvents() => _domainEvents.Clear();
}

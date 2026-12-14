namespace SmarterHealth.Domain.Enums;

/// <summary>
/// Lifecycle determination states for insurance pre-authorization requests.
/// </summary>
public static class PreAuthStatuses
{
    /// <summary>Request initially submitted to the payer.</summary>
    public const string Submitted = "Submitted";

    /// <summary>Request is currently under payer clinical review.</summary>
    public const string UnderReview = "Under Review";

    /// <summary>Payer approved the requested service.</summary>
    public const string Approved = "Approved";

    /// <summary>Payer denied the requested service.</summary>
    public const string Denied = "Denied";

    /// <summary>Payer requested additional clinical documentation.</summary>
    public const string MoreInfoRequired = "More Info Required";

    /// <summary>Read-only lookup set containing all valid pre-authorization statuses.</summary>
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        Submitted, UnderReview, Approved, Denied, MoreInfoRequired
    };
}

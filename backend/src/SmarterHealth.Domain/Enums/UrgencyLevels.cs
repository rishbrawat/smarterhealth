namespace SmarterHealth.Domain.Enums;

/// <summary>
/// Clinical urgency classifications for requested procedures and diagnostic services.
/// </summary>
public static class UrgencyLevels
{
    /// <summary>Standard scheduled care.</summary>
    public const string Routine = "Routine";

    /// <summary>Time-sensitive care requiring expedited payer review.</summary>
    public const string Urgent = "Urgent";

    /// <summary>Immediate critical care.</summary>
    public const string Emergent = "Emergent";

    /// <summary>Read-only lookup set containing all supported urgency levels.</summary>
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        Routine, Urgent, Emergent
    };
}

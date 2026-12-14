namespace SmarterHealth.Domain.Enums;

/// <summary>
/// Channels through which a patient demographic record can be created.
/// </summary>
public static class RegistrationSources
{
    /// <summary>Direct keyboard registration by Front Desk staff.</summary>
    public const string Manual = "Manual";

    /// <summary>AI-assisted intake extraction verified by Front Desk staff.</summary>
    public const string Ai = "AI";
}

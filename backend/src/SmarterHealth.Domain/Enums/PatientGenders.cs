namespace SmarterHealth.Domain.Enums;

/// <summary>
/// Validated patient gender identity values aligned with SQL Server check constraints.
/// </summary>
public static class PatientGenders
{
    /// <summary>Female gender value.</summary>
    public const string Female = "Female";

    /// <summary>Male gender value.</summary>
    public const string Male = "Male";

    /// <summary>Non-binary gender value.</summary>
    public const string NonBinary = "Non-Binary";

    /// <summary>Other gender value.</summary>
    public const string Other = "Other";

    /// <summary>Patient declined to disclose gender.</summary>
    public const string PreferNotToSay = "Prefer Not to Say";

    /// <summary>Read-only lookup set containing all supported gender values.</summary>
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        Female, Male, NonBinary, Other, PreferNotToSay
    };
}

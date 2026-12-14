namespace SmarterHealth.Domain.Enums;

/// <summary>
/// Canonical role identifiers enforced across authentication claims and RBAC policies.
/// </summary>
public static class UserRoles
{
    /// <summary>Organization administrator role with full oversight access.</summary>
    public const string Admin = "Admin";

    /// <summary>Licensed physician role with clinical demographics and pre-authorization review access.</summary>
    public const string Doctor = "Doctor";

    /// <summary>Self-service patient portal role.</summary>
    public const string Patient = "Patient";

    /// <summary>Front desk registrar role managing intake, demographics, and pre-authorization.</summary>
    public const string FrontDesk = "FrontDesk";

    /// <summary>Read-only lookup set containing all supported system roles.</summary>
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        Admin, Doctor, Patient, FrontDesk
    };
}

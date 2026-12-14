namespace SmarterHealth.Domain.Common;

/// <summary>
/// Categorizes domain and application operation failures for consistent HTTP mapping.
/// </summary>
public enum ErrorType
{
    /// <summary>Input or domain invariant validation failure.</summary>
    Validation = 0,

    /// <summary>Requested clinical or user resource does not exist.</summary>
    NotFound = 1,

    /// <summary>State conflict such as a duplicate unique identifier or email.</summary>
    Conflict = 2,

    /// <summary>Caller is unauthenticated or provided invalid credentials.</summary>
    Unauthorized = 3,

    /// <summary>Authenticated caller lacks required role permissions.</summary>
    Forbidden = 4,

    /// <summary>Unexpected internal or downstream dependency failure.</summary>
    Failure = 5
}

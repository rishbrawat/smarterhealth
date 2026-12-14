namespace SmarterHealth.Domain.Common;

/// <summary>
/// Represents a typed, structured error returned by domain operations and CQRS handlers.
/// </summary>
/// <param name="Code">Machine-readable dot-delimited error identifier.</param>
/// <param name="Message">Human-readable description safe to present to callers.</param>
/// <param name="Type">Semantic error classification.</param>
public sealed record DomainError(string Code, string Message, ErrorType Type)
{
    /// <summary>Creates a validation error.</summary>
    public static DomainError Validation(string code, string message) => new(code, message, ErrorType.Validation);

    /// <summary>Creates a resource-not-found error.</summary>
    public static DomainError NotFound(string code, string message) => new(code, message, ErrorType.NotFound);

    /// <summary>Creates a state-conflict error.</summary>
    public static DomainError Conflict(string code, string message) => new(code, message, ErrorType.Conflict);

    /// <summary>Creates an authentication failure error.</summary>
    public static DomainError Unauthorized(string code, string message) => new(code, message, ErrorType.Unauthorized);

    /// <summary>Creates an authorization failure error.</summary>
    public static DomainError Forbidden(string code, string message) => new(code, message, ErrorType.Forbidden);

    /// <summary>Creates an unexpected operational failure error.</summary>
    public static DomainError Failure(string code, string message) => new(code, message, ErrorType.Failure);
}

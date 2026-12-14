namespace SmarterHealth.Domain.Common;

/// <summary>
/// Encapsulates the success or failure outcome of a command without a payload value.
/// </summary>
public class Result
{
    /// <summary>Initializes a new outcome instance.</summary>
    protected Result(bool isSuccess, DomainError? error)
    {
        IsSuccess = isSuccess;
        Error = error;
    }

    /// <summary>Gets a value indicating whether the operation succeeded.</summary>
    public bool IsSuccess { get; }

    /// <summary>Gets a value indicating whether the operation failed.</summary>
    public bool IsFailure => !IsSuccess;

    /// <summary>Gets the domain error when <see cref="IsFailure"/> is true.</summary>
    public DomainError? Error { get; }

    /// <summary>Creates a successful outcome.</summary>
    public static Result Success() => new(true, null);

    /// <summary>Creates a failed outcome containing the specified <paramref name="error"/>.</summary>
    public static Result Failure(DomainError error) => new(false, error);
}

/// <summary>
/// Encapsulates the success value or failure error of a typed domain or CQRS operation.
/// </summary>
/// <typeparam name="TValue">Type of the returned payload on success.</typeparam>
public sealed class Result<TValue> : Result
{
    private readonly TValue? _value;

    private Result(TValue value) : base(true, null) => _value = value;
    private Result(DomainError error) : base(false, error) => _value = default;

    /// <summary>Gets the successful payload value; throws if accessed on a failed result.</summary>
    public TValue Value => IsSuccess
        ? _value!
        : throw new InvalidOperationException("Cannot access Value on a failed Result.");

    /// <summary>Creates a successful typed result.</summary>
    public static Result<TValue> Success(TValue value) => new(value);

    /// <summary>Creates a failed typed result.</summary>
    public new static Result<TValue> Failure(DomainError error) => new(error);
}

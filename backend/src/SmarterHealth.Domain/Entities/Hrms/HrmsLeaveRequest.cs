namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Represents an employee leave request and approval status.
/// </summary>
public sealed class HrmsLeaveRequest
{
    /// <summary>Gets the identity primary key.</summary>
    public int LeaveRequestId { get; private set; }

    /// <summary>Gets the foreign key referencing <see cref="HrmsEmployee"/>.</summary>
    public int EmployeeId { get; private set; }

    /// <summary>Gets the associated employee.</summary>
    public HrmsEmployee Employee { get; private set; } = null!;

    /// <summary>Gets the leave type ('Sick', 'Casual', 'Earned', 'Unpaid').</summary>
    public string LeaveType { get; private set; } = "Casual";

    /// <summary>Gets the start date.</summary>
    public DateOnly FromDate { get; private set; }

    /// <summary>Gets the end date.</summary>
    public DateOnly ToDate { get; private set; }

    /// <summary>Gets the leave reason.</summary>
    public string Reason { get; private set; } = string.Empty;

    /// <summary>Gets the approval status ('Pending', 'Approved', 'Rejected').</summary>
    public string Status { get; private set; } = "Pending";

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    private HrmsLeaveRequest() { }

    /// <summary>Creates a new pending leave request.</summary>
    public static HrmsLeaveRequest Create(
        int employeeId,
        string leaveType,
        DateOnly fromDate,
        DateOnly toDate,
        string reason) =>
        new()
        {
            EmployeeId = employeeId,
            LeaveType = leaveType.Trim(),
            FromDate = fromDate,
            ToDate = toDate,
            Reason = reason.Trim(),
            Status = "Pending",
            CreatedAt = DateTime.UtcNow
        };

    /// <summary>Approves or rejects the leave request.</summary>
    public void SetDecision(bool approved)
    {
        Status = approved ? "Approved" : "Rejected";
    }
}

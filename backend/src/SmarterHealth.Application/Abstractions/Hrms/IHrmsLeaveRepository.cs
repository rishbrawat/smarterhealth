namespace SmarterHealth.Application.Abstractions.Hrms;

/// <summary>
/// Dapper-backed repository for HRMS leave requests.
/// </summary>
public interface IHrmsLeaveRepository
{
    /// <summary>Returns leave requests ordered by creation timestamp descending.</summary>
    Task<IReadOnlyList<HrmsLeaveDto>> GetLeavesAsync(int? top = null, CancellationToken ct = default);

    /// <summary>Submits a new pending leave request.</summary>
    Task<HrmsLeaveDto> CreateLeaveAsync(
        int employeeId,
        string employeeCode,
        string employeeName,
        string leaveType,
        DateOnly fromDate,
        DateOnly toDate,
        string reason,
        CancellationToken ct = default);

    /// <summary>Approves or rejects a leave request and updates attendance rows when approved.</summary>
    Task<HrmsLeaveDto?> DecideLeaveAsync(
        int leaveRequestId,
        bool approved,
        CancellationToken ct = default);
}

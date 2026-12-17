namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Represents a single employee attendance record for a given calendar date.
/// </summary>
public sealed class HrmsAttendanceRecord
{
    /// <summary>Gets the identity primary key.</summary>
    public int AttendanceId { get; private set; }

    /// <summary>Gets the foreign key referencing <see cref="HrmsEmployee"/>.</summary>
    public int EmployeeId { get; private set; }

    /// <summary>Gets the associated employee.</summary>
    public HrmsEmployee Employee { get; private set; } = null!;

    /// <summary>Gets the calendar date of attendance.</summary>
    public DateOnly AttendanceDate { get; private set; }

    /// <summary>Gets the status code ('P', 'A', 'H', 'L', 'WO', 'HO').</summary>
    public string Status { get; private set; } = "P";

    /// <summary>Gets the optional check-in time.</summary>
    public TimeOnly? CheckInTime { get; private set; }

    /// <summary>Gets the optional check-out time.</summary>
    public TimeOnly? CheckOutTime { get; private set; }

    /// <summary>Gets total hours worked.</summary>
    public decimal HoursWorked { get; private set; }

    /// <summary>Gets whether arrival was marked late.</summary>
    public bool IsLate { get; private set; }

    /// <summary>Gets whether the entry was manually regularized.</summary>
    public bool IsManual { get; private set; }

    private HrmsAttendanceRecord() { }

    /// <summary>Creates a new attendance record.</summary>
    public static HrmsAttendanceRecord Create(
        int employeeId,
        DateOnly attendanceDate,
        string status,
        TimeOnly? checkInTime = null,
        TimeOnly? checkOutTime = null,
        decimal hoursWorked = 0,
        bool isLate = false,
        bool isManual = true) =>
        new()
        {
            EmployeeId = employeeId,
            AttendanceDate = attendanceDate,
            Status = status.Trim(),
            CheckInTime = checkInTime,
            CheckOutTime = checkOutTime,
            HoursWorked = hoursWorked,
            IsLate = isLate,
            IsManual = isManual
        };

    /// <summary>Updates the attendance status and punch details.</summary>
    public void UpdateStatus(string status, TimeOnly? checkInTime = null, TimeOnly? checkOutTime = null, decimal? hoursWorked = null)
    {
        Status = status.Trim();
        CheckInTime = checkInTime;
        CheckOutTime = checkOutTime;
        HoursWorked = hoursWorked ?? (Status == "P" ? 9m : Status == "H" ? 4.5m : 0m);
        IsManual = true;
    }
}

namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Represents a hospital staff member in HRMS, optionally linked to an application login account.
/// </summary>
public sealed class HrmsEmployee
{
    /// <summary>Gets the identity primary key.</summary>
    public int EmployeeId { get; private set; }

    /// <summary>Gets the optional linked <see cref="User"/> login ID for staff with portal access.</summary>
    public Guid? UserId { get; private set; }

    /// <summary>Gets the optional linked login account.</summary>
    public User? User { get; private set; }

    /// <summary>Gets the unique employee code (e.g. E101).</summary>
    public string EmployeeCode { get; private set; } = string.Empty;

    /// <summary>Gets the employee's full name.</summary>
    public string FullName { get; private set; } = string.Empty;

    /// <summary>Gets the foreign key referencing <see cref="HrmsDepartment"/>.</summary>
    public int DepartmentId { get; private set; }

    /// <summary>Gets the assigned department.</summary>
    public HrmsDepartment Department { get; private set; } = null!;

    /// <summary>Gets the job designation or clinical role title.</summary>
    public string RoleTitle { get; private set; } = string.Empty;

    /// <summary>Gets the shift type ('Day' or 'Night').</summary>
    public string ShiftType { get; private set; } = "Day";

    /// <summary>Gets the monthly gross salary.</summary>
    public decimal MonthlyGross { get; private set; }

    /// <summary>Gets whether the employee is currently active.</summary>
    public bool IsActive { get; private set; } = true;

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    private HrmsEmployee() { }

    /// <summary>Creates a new HRMS employee profile.</summary>
    public static HrmsEmployee Create(
        string employeeCode,
        string fullName,
        int departmentId,
        string roleTitle,
        string shiftType,
        decimal monthlyGross,
        Guid? userId = null) =>
        new()
        {
            UserId = userId,
            EmployeeCode = employeeCode.Trim(),
            FullName = fullName.Trim(),
            DepartmentId = departmentId,
            RoleTitle = string.IsNullOrWhiteSpace(roleTitle) ? "Staff" : roleTitle.Trim(),
            ShiftType = shiftType == "Night" ? "Night" : "Day",
            MonthlyGross = monthlyGross,
            IsActive = true,
            CreatedAt = DateTime.UtcNow
        };

    /// <summary>Updates mutable employee profile fields.</summary>
    public void Update(string fullName, int departmentId, string roleTitle, string shiftType, decimal monthlyGross)
    {
        FullName = fullName.Trim();
        DepartmentId = departmentId;
        RoleTitle = string.IsNullOrWhiteSpace(roleTitle) ? "Staff" : roleTitle.Trim();
        ShiftType = shiftType == "Night" ? "Night" : "Day";
        MonthlyGross = monthlyGross;
    }
}

namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Represents a hospital department in the HRMS directory.
/// </summary>
public sealed class HrmsDepartment
{
    /// <summary>Gets the identity primary key.</summary>
    public int DepartmentId { get; private set; }

    /// <summary>Gets the unique department name.</summary>
    public string DepartmentName { get; private set; } = string.Empty;

    private HrmsDepartment() { }

    /// <summary>Creates a new department record.</summary>
    public static HrmsDepartment Create(string departmentName) =>
        new() { DepartmentName = departmentName.Trim() };
}

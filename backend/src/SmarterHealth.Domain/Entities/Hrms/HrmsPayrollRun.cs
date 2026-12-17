namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Tracks monthly payroll workflow state ('draft', 'locked', 'approved', 'paid').
/// </summary>
public sealed class HrmsPayrollRun
{
    /// <summary>Gets the identity primary key.</summary>
    public int PayrollRunId { get; private set; }

    /// <summary>Gets the YYYY-MM payroll month key.</summary>
    public string PayMonth { get; private set; } = string.Empty;

    /// <summary>Gets the workflow status.</summary>
    public string Status { get; private set; } = "draft";

    /// <summary>Gets the UTC timestamp of the last status update.</summary>
    public DateTime UpdatedAt { get; private set; }

    private HrmsPayrollRun() { }

    /// <summary>Creates a new payroll run state for a month.</summary>
    public static HrmsPayrollRun Create(string payMonth, string status = "draft") =>
        new()
        {
            PayMonth = payMonth.Trim(),
            Status = status.Trim(),
            UpdatedAt = DateTime.UtcNow
        };

    /// <summary>Updates the payroll run workflow status.</summary>
    public void SetStatus(string status)
    {
        Status = status.Trim();
        UpdatedAt = DateTime.UtcNow;
    }
}

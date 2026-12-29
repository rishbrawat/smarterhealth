using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Tests;

public sealed class HrmsDomainTests
{
    [Fact]
    public void HrmsEmployee_Create_TrimsFieldsAndNormalizesDefaults()
    {
        var userId = Guid.NewGuid();

        var employee = HrmsEmployee.Create(
            employeeCode: "  E101  ",
            fullName: "  Asha Sharma  ",
            departmentId: 3,
            roleTitle: "   ",
            shiftType: "Evening",
            monthlyGross: 65000m,
            userId: userId);

        Assert.Equal("E101", employee.EmployeeCode);
        Assert.Equal("Asha Sharma", employee.FullName);
        Assert.Equal(3, employee.DepartmentId);
        Assert.Equal("Staff", employee.RoleTitle);
        Assert.Equal("Day", employee.ShiftType);
        Assert.Equal(65000m, employee.MonthlyGross);
        Assert.Equal(userId, employee.UserId);
        Assert.True(employee.IsActive);
        Assert.NotEqual(default, employee.CreatedAt);
    }

    [Fact]
    public void HrmsEmployee_Create_PreservesNightShiftAndRoleTitle()
    {
        var employee = HrmsEmployee.Create("E202", "Rohan Verma", 2, "  Senior Nurse  ", "Night", 58000m);

        Assert.Equal("Senior Nurse", employee.RoleTitle);
        Assert.Equal("Night", employee.ShiftType);
        Assert.Null(employee.UserId);
    }

    [Fact]
    public void HrmsEmployee_Update_UpdatesMutableFieldsWithNormalization()
    {
        var employee = HrmsEmployee.Create("E103", "Meera Nair", 1, "Technician", "Day", 40000m);

        employee.Update("  Meera Krishnan  ", 4, "", "Night", 45000m);

        Assert.Equal("E103", employee.EmployeeCode);
        Assert.Equal("Meera Krishnan", employee.FullName);
        Assert.Equal(4, employee.DepartmentId);
        Assert.Equal("Staff", employee.RoleTitle);
        Assert.Equal("Night", employee.ShiftType);
        Assert.Equal(45000m, employee.MonthlyGross);
    }

    [Fact]
    public void HrmsAttendanceRecord_Create_SetsExpectedFields()
    {
        var date = new DateOnly(2026, 4, 15);
        var checkIn = new TimeOnly(9, 5);
        var checkOut = new TimeOnly(18, 10);

        var record = HrmsAttendanceRecord.Create(
            employeeId: 12,
            attendanceDate: date,
            status: " P ",
            checkInTime: checkIn,
            checkOutTime: checkOut,
            hoursWorked: 9.08m,
            isLate: true,
            isManual: false);

        Assert.Equal(12, record.EmployeeId);
        Assert.Equal(date, record.AttendanceDate);
        Assert.Equal("P", record.Status);
        Assert.Equal(checkIn, record.CheckInTime);
        Assert.Equal(checkOut, record.CheckOutTime);
        Assert.Equal(9.08m, record.HoursWorked);
        Assert.True(record.IsLate);
        Assert.False(record.IsManual);
    }

    [Theory]
    [InlineData("P", 9)]
    [InlineData("H", 4.5)]
    [InlineData("A", 0)]
    [InlineData("L", 0)]
    public void HrmsAttendanceRecord_UpdateStatus_UsesDefaultHoursWhenOmitted(string status, decimal expectedHours)
    {
        var record = HrmsAttendanceRecord.Create(7, new DateOnly(2026, 4, 16), "A", isManual: false);

        record.UpdateStatus($" {status} ");

        Assert.Equal(status, record.Status);
        Assert.Equal(expectedHours, record.HoursWorked);
        Assert.True(record.IsManual);
    }

    [Fact]
    public void HrmsAttendanceRecord_UpdateStatus_PreservesExplicitHoursAndTimes()
    {
        var record = HrmsAttendanceRecord.Create(7, new DateOnly(2026, 4, 16), "A");
        var checkIn = new TimeOnly(9, 0);
        var checkOut = new TimeOnly(16, 30);

        record.UpdateStatus("P", checkIn, checkOut, 7.5m);

        Assert.Equal("P", record.Status);
        Assert.Equal(checkIn, record.CheckInTime);
        Assert.Equal(checkOut, record.CheckOutTime);
        Assert.Equal(7.5m, record.HoursWorked);
        Assert.True(record.IsManual);
    }

    [Fact]
    public void HrmsLeaveRequest_Create_StartsPendingAndTrimsText()
    {
        var from = new DateOnly(2026, 5, 1);
        var to = new DateOnly(2026, 5, 3);

        var request = HrmsLeaveRequest.Create(5, "  Sick  ", from, to, "  Fever recovery  ");

        Assert.Equal(5, request.EmployeeId);
        Assert.Equal("Sick", request.LeaveType);
        Assert.Equal(from, request.FromDate);
        Assert.Equal(to, request.ToDate);
        Assert.Equal("Fever recovery", request.Reason);
        Assert.Equal("Pending", request.Status);
        Assert.NotEqual(default, request.CreatedAt);
    }

    [Theory]
    [InlineData(true, "Approved")]
    [InlineData(false, "Rejected")]
    public void HrmsLeaveRequest_SetDecision_UpdatesStatus(bool approved, string expectedStatus)
    {
        var request = HrmsLeaveRequest.Create(5, "Casual", new DateOnly(2026, 5, 10), new DateOnly(2026, 5, 11), "Family event");

        request.SetDecision(approved);

        Assert.Equal(expectedStatus, request.Status);
    }

    [Fact]
    public void HrmsPayrollRun_Create_DefaultsToDraftAndTrimsMonth()
    {
        var run = HrmsPayrollRun.Create("  2026-04  ");

        Assert.Equal("2026-04", run.PayMonth);
        Assert.Equal("draft", run.Status);
        Assert.NotEqual(default, run.UpdatedAt);
    }

    [Fact]
    public void HrmsPayrollRun_SetStatus_TrimsStatusAndUpdatesTimestamp()
    {
        var run = HrmsPayrollRun.Create("2026-04");
        var previousUpdatedAt = run.UpdatedAt;

        run.SetStatus("  locked  ");

        Assert.Equal("locked", run.Status);
        Assert.True(run.UpdatedAt >= previousUpdatedAt);
    }
}

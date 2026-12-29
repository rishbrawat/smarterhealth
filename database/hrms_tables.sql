-- SmarterHealth HRMS tables, seed departments, and helper SQL objects
-- Production rollout order: 1) schema.sql -> 2) hrms_tables.sql -> 3) copilot_tables.sql
-- Keep table definitions, CHECK constraints, and FK delete behaviors in sync with DevelopmentDatabaseInitializer.cs.

use SmarterHealthDB;
go

if object_id('dbo.HrmsDepartments', 'U') is null
begin
    create table dbo.HrmsDepartments (
        DepartmentId int identity(1,1) primary key,
        DepartmentName nvarchar(80) not null unique
    );
end
go

if object_id('dbo.HrmsEmployees', 'U') is null
begin
    create table dbo.HrmsEmployees (
        EmployeeId int identity(1,1) primary key,
        UserId uniqueidentifier null,
        EmployeeCode nvarchar(16) not null unique,
        FullName nvarchar(150) not null,
        DepartmentId int not null,
        RoleTitle nvarchar(100) not null,
        ShiftType nvarchar(16) not null default 'Day'
            constraint CK_HrmsEmployees_ShiftType check (ShiftType in ('Day', 'Night')),
        MonthlyGross decimal(12, 2) not null
            constraint CK_HrmsEmployees_MonthlyGross check (MonthlyGross > 0),
        IsActive bit not null default 1,
        CreatedAt datetime2 not null default getutcdate(),
        foreign key (UserId) references dbo.Users(UserId) on delete set null,
        foreign key (DepartmentId) references dbo.HrmsDepartments(DepartmentId)
    );
end
go

if object_id('dbo.HrmsAttendanceRecords', 'U') is null
begin
    create table dbo.HrmsAttendanceRecords (
        AttendanceId int identity(1,1) primary key,
        EmployeeId int not null,
        AttendanceDate date not null,
        Status nvarchar(2) not null
            constraint CK_HrmsAttendanceRecords_Status check (Status in ('P', 'A', 'H', 'L', 'WO', 'HO')),
        CheckInTime time null,
        CheckOutTime time null,
        HoursWorked decimal(4, 2) not null default 0,
        IsLate bit not null default 0,
        IsManual bit not null default 0,
        foreign key (EmployeeId) references dbo.HrmsEmployees(EmployeeId) on delete cascade,
        constraint UQ_HrmsAttendance_Employee_Date unique (EmployeeId, AttendanceDate)
    );
end
go

if object_id('dbo.HrmsLeaveRequests', 'U') is null
begin
    create table dbo.HrmsLeaveRequests (
        LeaveRequestId int identity(1,1) primary key,
        EmployeeId int not null,
        LeaveType nvarchar(16) not null
            constraint CK_HrmsLeaveRequests_LeaveType check (LeaveType in ('Sick', 'Casual', 'Earned', 'Unpaid')),
        FromDate date not null,
        ToDate date not null,
        Reason nvarchar(300) not null,
        Status nvarchar(16) not null default 'Pending'
            constraint CK_HrmsLeaveRequests_Status check (Status in ('Pending', 'Approved', 'Rejected')),
        CreatedAt datetime2 not null default getutcdate(),
        foreign key (EmployeeId) references dbo.HrmsEmployees(EmployeeId) on delete cascade
    );
end
go

if object_id('dbo.HrmsPayrollRuns', 'U') is null
begin
    create table dbo.HrmsPayrollRuns (
        PayrollRunId int identity(1,1) primary key,
        PayMonth nvarchar(7) not null unique,
        Status nvarchar(16) not null default 'draft'
            constraint CK_HrmsPayrollRuns_Status check (Status in ('draft', 'locked', 'approved', 'paid')),
        UpdatedAt datetime2 not null default getutcdate()
    );
end
go

insert into dbo.HrmsDepartments (DepartmentName)
select v.DepartmentName
from (values
    ('Medical'),
    ('Nursing'),
    ('Pharmacy'),
    ('Laboratory'),
    ('Radiology'),
    ('Admin'),
    ('Support')
) as v(DepartmentName)
where not exists (
    select 1 from dbo.HrmsDepartments d where d.DepartmentName = v.DepartmentName
);
go

create or alter function dbo.fn_CalculateLopDays (
    @AbsentDays int,
    @HalfDays int
)
returns decimal(5, 2)
as
begin
    return cast(@AbsentDays as decimal(5, 2)) + (cast(@HalfDays as decimal(5, 2)) * 0.5);
end;
go

create or alter procedure dbo.sp_GetHrmsMonthlySummary
    @PayMonth nvarchar(7)
as
begin
    select
        e.EmployeeCode,
        e.FullName,
        d.DepartmentName,
        sum(case when a.Status = 'P' then 1 else 0 end) as PresentDays,
        sum(case when a.Status = 'L' then 1 else 0 end) as PaidLeaveDays,
        sum(case when a.Status = 'A' then 1 else 0 end) as AbsentDays,
        sum(case when a.Status = 'H' then 1 else 0 end) as HalfDays,
        dbo.fn_CalculateLopDays(
            sum(case when a.Status = 'A' then 1 else 0 end),
            sum(case when a.Status = 'H' then 1 else 0 end)
        ) as LopDays
    from dbo.HrmsEmployees e
    inner join dbo.HrmsDepartments d on e.DepartmentId = d.DepartmentId
    left join dbo.HrmsAttendanceRecords a
        on e.EmployeeId = a.EmployeeId
        and convert(char(7), a.AttendanceDate, 120) = @PayMonth
    where e.IsActive = 1
    group by e.EmployeeCode, e.FullName, d.DepartmentName
    order by e.EmployeeCode;
end;
go

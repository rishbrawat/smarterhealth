use SmarterHealthDB;
go

create table HrmsDepartments (
    DepartmentId int identity(1,1) primary key,
    DepartmentName nvarchar(80) not null unique
);
go

create table HrmsEmployees (
    EmployeeId int identity(1,1) primary key,
    UserId uniqueidentifier null,
    EmployeeCode nvarchar(16) not null unique,
    FullName nvarchar(150) not null,
    DepartmentId int not null,
    RoleTitle nvarchar(100) not null,
    ShiftType nvarchar(16) not null default 'Day' check (ShiftType in ('Day', 'Night')),
    MonthlyGross decimal(12, 2) not null check (MonthlyGross > 0),
    IsActive bit not null default 1,
    CreatedAt datetime2 not null default getutcdate(),
    foreign key (UserId) references Users(UserId),
    foreign key (DepartmentId) references HrmsDepartments(DepartmentId)
);
go

create table HrmsAttendanceRecords (
    AttendanceId int identity(1,1) primary key,
    EmployeeId int not null,
    AttendanceDate date not null,
    Status char(2) not null check (Status in ('P', 'A', 'H', 'L', 'WO', 'HO')),
    CheckInTime time,
    CheckOutTime time,
    HoursWorked decimal(4, 2) not null default 0,
    IsLate bit not null default 0,
    IsManual bit not null default 0,
    foreign key (EmployeeId) references HrmsEmployees(EmployeeId),
    unique (EmployeeId, AttendanceDate)
);
go

create table HrmsLeaveRequests (
    LeaveRequestId int identity(1,1) primary key,
    EmployeeId int not null,
    LeaveType nvarchar(16) not null check (LeaveType in ('Sick', 'Casual', 'Earned', 'Unpaid')),
    FromDate date not null,
    ToDate date not null,
    Reason nvarchar(300) not null,
    Status nvarchar(16) not null default 'Pending' check (Status in ('Pending', 'Approved', 'Rejected')),
    CreatedAt datetime2 not null default getutcdate(),
    foreign key (EmployeeId) references HrmsEmployees(EmployeeId)
);
go

create table HrmsPayrollRuns (
    PayrollRunId int identity(1,1) primary key,
    PayMonth char(7) not null unique,
    Status nvarchar(16) not null default 'draft' check (Status in ('draft', 'locked', 'approved', 'paid')),
    UpdatedAt datetime2 not null default getutcdate()
);
go

insert into HrmsDepartments (DepartmentName) values
('Medical'),
('Nursing'),
('Pharmacy'),
('Laboratory'),
('Radiology'),
('Admin'),
('Support');
go

create function fn_CalculateLopDays (
    @AbsentDays int,
    @HalfDays int
)
returns decimal(5, 2)
as
begin
    return cast(@AbsentDays as decimal(5, 2)) + (cast(@HalfDays as decimal(5, 2)) * 0.5);
end;
go

create procedure sp_GetHrmsMonthlySummary
    @PayMonth char(7)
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
    from HrmsEmployees e
    inner join HrmsDepartments d on e.DepartmentId = d.DepartmentId
    left join HrmsAttendanceRecords a
        on e.EmployeeId = a.EmployeeId
        and convert(char(7), a.AttendanceDate, 120) = @PayMonth
    where e.IsActive = 1
    group by e.EmployeeCode, e.FullName, d.DepartmentName
    order by e.EmployeeCode;
end;
go

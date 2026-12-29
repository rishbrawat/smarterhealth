using Microsoft.EntityFrameworkCore;

namespace SmarterHealth.Infrastructure.Persistence;

/// <summary>
/// Idempotently creates core, HRMS, and Scopilot database tables in Development environments.
/// </summary>
public static class DevelopmentDatabaseInitializer
{
    private const string CreateTablesSql = """
        IF OBJECT_ID('dbo.HrmsDepartments', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsDepartments (
                DepartmentId INT IDENTITY(1,1) PRIMARY KEY,
                DepartmentName NVARCHAR(80) NOT NULL UNIQUE
            );
            INSERT INTO dbo.HrmsDepartments (DepartmentName) VALUES
            ('Medical'), ('Nursing'), ('Pharmacy'), ('Laboratory'), ('Radiology'), ('Admin'), ('Support');
        END

        IF OBJECT_ID('dbo.HrmsEmployees', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsEmployees (
                EmployeeId INT IDENTITY(1,1) PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NULL REFERENCES dbo.Users(UserId) ON DELETE SET NULL,
                EmployeeCode NVARCHAR(16) NOT NULL UNIQUE,
                FullName NVARCHAR(150) NOT NULL,
                DepartmentId INT NOT NULL REFERENCES dbo.HrmsDepartments(DepartmentId),
                RoleTitle NVARCHAR(100) NOT NULL,
                ShiftType NVARCHAR(16) NOT NULL DEFAULT 'Day'
                    CONSTRAINT CK_HrmsEmployees_ShiftType CHECK (ShiftType IN ('Day', 'Night')),
                MonthlyGross DECIMAL(12, 2) NOT NULL
                    CONSTRAINT CK_HrmsEmployees_MonthlyGross CHECK (MonthlyGross > 0),
                IsActive BIT NOT NULL DEFAULT 1,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        END

        IF OBJECT_ID('dbo.HrmsAttendanceRecords', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsAttendanceRecords (
                AttendanceId INT IDENTITY(1,1) PRIMARY KEY,
                EmployeeId INT NOT NULL REFERENCES dbo.HrmsEmployees(EmployeeId) ON DELETE CASCADE,
                AttendanceDate DATE NOT NULL,
                Status NVARCHAR(2) NOT NULL
                    CONSTRAINT CK_HrmsAttendanceRecords_Status CHECK (Status IN ('P', 'A', 'H', 'L', 'WO', 'HO')),
                CheckInTime TIME NULL,
                CheckOutTime TIME NULL,
                HoursWorked DECIMAL(4, 2) NOT NULL DEFAULT 0,
                IsLate BIT NOT NULL DEFAULT 0,
                IsManual BIT NOT NULL DEFAULT 0,
                CONSTRAINT UQ_HrmsAttendance_Employee_Date UNIQUE (EmployeeId, AttendanceDate)
            );
        END

        IF OBJECT_ID('dbo.HrmsLeaveRequests', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsLeaveRequests (
                LeaveRequestId INT IDENTITY(1,1) PRIMARY KEY,
                EmployeeId INT NOT NULL REFERENCES dbo.HrmsEmployees(EmployeeId) ON DELETE CASCADE,
                LeaveType NVARCHAR(16) NOT NULL
                    CONSTRAINT CK_HrmsLeaveRequests_LeaveType CHECK (LeaveType IN ('Sick', 'Casual', 'Earned', 'Unpaid')),
                FromDate DATE NOT NULL,
                ToDate DATE NOT NULL,
                Reason NVARCHAR(300) NOT NULL,
                Status NVARCHAR(16) NOT NULL DEFAULT 'Pending'
                    CONSTRAINT CK_HrmsLeaveRequests_Status CHECK (Status IN ('Pending', 'Approved', 'Rejected')),
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        END

        IF OBJECT_ID('dbo.HrmsPayrollRuns', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.HrmsPayrollRuns (
                PayrollRunId INT IDENTITY(1,1) PRIMARY KEY,
                PayMonth NVARCHAR(7) NOT NULL UNIQUE,
                Status NVARCHAR(16) NOT NULL DEFAULT 'draft'
                    CONSTRAINT CK_HrmsPayrollRuns_Status CHECK (Status IN ('draft', 'locked', 'approved', 'paid')),
                UpdatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        END

        IF OBJECT_ID('dbo.CopilotConversations', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotConversations (
                ConversationId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
                UserRole NVARCHAR(50) NOT NULL,
                Title NVARCHAR(120) NOT NULL,
                ActiveSection NVARCHAR(64) NULL,
                IsArchived BIT NOT NULL DEFAULT 0,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                UpdatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_CopilotConversations_User_Role_UpdatedAt
                ON dbo.CopilotConversations (UserId, UserRole, UpdatedAt DESC);
        END

        IF OBJECT_ID('dbo.CopilotMessages', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotMessages (
                MessageId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                ConversationId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.CopilotConversations(ConversationId) ON DELETE CASCADE,
                SenderRole NVARCHAR(16) NOT NULL
                    CONSTRAINT CK_CopilotMessages_SenderRole CHECK (SenderRole IN ('user', 'assistant')),
                Content NVARCHAR(MAX) NOT NULL,
                AttachmentName NVARCHAR(255) NULL,
                PayloadJson NVARCHAR(MAX) NULL,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_CopilotMessages_Conversation_CreatedAt
                ON dbo.CopilotMessages (ConversationId, CreatedAt ASC);
        END

        IF OBJECT_ID('dbo.CopilotActionAudits', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotActionAudits (
                AuditId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Users(UserId),
                UserRole NVARCHAR(50) NOT NULL,
                EffectiveRole NVARCHAR(50) NOT NULL,
                ConversationId UNIQUEIDENTIFIER NULL,
                MessageId UNIQUEIDENTIFIER NULL,
                ActionType NVARCHAR(80) NOT NULL,
                TargetId NVARCHAR(120) NULL,
                Summary NVARCHAR(400) NOT NULL,
                PayloadJson NVARCHAR(MAX) NOT NULL,
                Status NVARCHAR(24) NOT NULL
                    CONSTRAINT CK_CopilotActionAudits_Status CHECK (Status IN ('Proposed', 'Executed', 'Cancelled', 'Failed')),
                ResultJson NVARCHAR(MAX) NULL,
                ErrorMessage NVARCHAR(1000) NULL,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                ResolvedAt DATETIME2 NULL
            );
            CREATE INDEX IX_CopilotActionAudits_User_CreatedAt
                ON dbo.CopilotActionAudits (UserId, CreatedAt DESC);
        END

        IF OBJECT_ID('dbo.CopilotMemories', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.CopilotMemories (
                MemoryId UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
                UserId UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
                UserRole NVARCHAR(50) NOT NULL,
                Category NVARCHAR(32) NOT NULL
                    CONSTRAINT CK_CopilotMemories_Category CHECK (Category IN ('preference', 'fact', 'workflow', 'note')),
                Content NVARCHAR(1000) NOT NULL,
                SourceConversationId UNIQUEIDENTIFIER NULL,
                IsActive BIT NOT NULL DEFAULT 1,
                CreatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                UpdatedAt DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
            CREATE INDEX IX_CopilotMemories_User_Role_IsActive
                ON dbo.CopilotMemories (UserId, UserRole, IsActive);
        END
        """;

    // Runs separately after table creation so EF EnsureCreatedAsync-created Copilot tables
    // and pre-existing dev databases receive missing CHECK constraints only when existing rows comply.
    private const string EnsureCheckConstraintsSql = """
        IF OBJECT_ID('dbo.HrmsEmployees', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.HrmsEmployees')
                 AND (cc.name = 'CK_HrmsEmployees_ShiftType'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.HrmsEmployees'), 'ShiftType', 'ColumnId')
                      OR cc.definition LIKE '%ShiftType%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.HrmsEmployees WHERE ShiftType NOT IN ('Day', 'Night'))
        BEGIN
            ALTER TABLE dbo.HrmsEmployees
                ADD CONSTRAINT CK_HrmsEmployees_ShiftType CHECK (ShiftType IN ('Day', 'Night'));
        END

        IF OBJECT_ID('dbo.HrmsEmployees', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.HrmsEmployees')
                 AND (cc.name = 'CK_HrmsEmployees_MonthlyGross'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.HrmsEmployees'), 'MonthlyGross', 'ColumnId')
                      OR cc.definition LIKE '%MonthlyGross%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.HrmsEmployees WHERE MonthlyGross <= 0)
        BEGIN
            ALTER TABLE dbo.HrmsEmployees
                ADD CONSTRAINT CK_HrmsEmployees_MonthlyGross CHECK (MonthlyGross > 0);
        END

        IF OBJECT_ID('dbo.HrmsAttendanceRecords', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.HrmsAttendanceRecords')
                 AND (cc.name = 'CK_HrmsAttendanceRecords_Status'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.HrmsAttendanceRecords'), 'Status', 'ColumnId')
                      OR cc.definition LIKE '%Status%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.HrmsAttendanceRecords WHERE Status NOT IN ('P', 'A', 'H', 'L', 'WO', 'HO'))
        BEGIN
            ALTER TABLE dbo.HrmsAttendanceRecords
                ADD CONSTRAINT CK_HrmsAttendanceRecords_Status CHECK (Status IN ('P', 'A', 'H', 'L', 'WO', 'HO'));
        END

        IF OBJECT_ID('dbo.HrmsLeaveRequests', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.HrmsLeaveRequests')
                 AND (cc.name = 'CK_HrmsLeaveRequests_LeaveType'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.HrmsLeaveRequests'), 'LeaveType', 'ColumnId')
                      OR cc.definition LIKE '%LeaveType%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.HrmsLeaveRequests WHERE LeaveType NOT IN ('Sick', 'Casual', 'Earned', 'Unpaid'))
        BEGIN
            ALTER TABLE dbo.HrmsLeaveRequests
                ADD CONSTRAINT CK_HrmsLeaveRequests_LeaveType CHECK (LeaveType IN ('Sick', 'Casual', 'Earned', 'Unpaid'));
        END

        IF OBJECT_ID('dbo.HrmsLeaveRequests', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.HrmsLeaveRequests')
                 AND (cc.name = 'CK_HrmsLeaveRequests_Status'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.HrmsLeaveRequests'), 'Status', 'ColumnId')
                      OR cc.definition LIKE '%Status%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.HrmsLeaveRequests WHERE Status NOT IN ('Pending', 'Approved', 'Rejected'))
        BEGIN
            ALTER TABLE dbo.HrmsLeaveRequests
                ADD CONSTRAINT CK_HrmsLeaveRequests_Status CHECK (Status IN ('Pending', 'Approved', 'Rejected'));
        END

        IF OBJECT_ID('dbo.HrmsPayrollRuns', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.HrmsPayrollRuns')
                 AND (cc.name = 'CK_HrmsPayrollRuns_Status'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.HrmsPayrollRuns'), 'Status', 'ColumnId')
                      OR cc.definition LIKE '%Status%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.HrmsPayrollRuns WHERE Status NOT IN ('draft', 'locked', 'approved', 'paid'))
        BEGIN
            ALTER TABLE dbo.HrmsPayrollRuns
                ADD CONSTRAINT CK_HrmsPayrollRuns_Status CHECK (Status IN ('draft', 'locked', 'approved', 'paid'));
        END

        IF OBJECT_ID('dbo.CopilotMessages', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.CopilotMessages')
                 AND (cc.name = 'CK_CopilotMessages_SenderRole'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.CopilotMessages'), 'SenderRole', 'ColumnId')
                      OR cc.definition LIKE '%SenderRole%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.CopilotMessages WHERE SenderRole NOT IN ('user', 'assistant'))
        BEGIN
            ALTER TABLE dbo.CopilotMessages
                ADD CONSTRAINT CK_CopilotMessages_SenderRole CHECK (SenderRole IN ('user', 'assistant'));
        END

        IF OBJECT_ID('dbo.CopilotActionAudits', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.CopilotActionAudits')
                 AND (cc.name = 'CK_CopilotActionAudits_Status'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.CopilotActionAudits'), 'Status', 'ColumnId')
                      OR cc.definition LIKE '%Status%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.CopilotActionAudits WHERE Status NOT IN ('Proposed', 'Executed', 'Cancelled', 'Failed'))
        BEGIN
            ALTER TABLE dbo.CopilotActionAudits
                ADD CONSTRAINT CK_CopilotActionAudits_Status CHECK (Status IN ('Proposed', 'Executed', 'Cancelled', 'Failed'));
        END

        IF OBJECT_ID('dbo.CopilotMemories', 'U') IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM sys.check_constraints cc
               WHERE cc.parent_object_id = OBJECT_ID('dbo.CopilotMemories')
                 AND (cc.name = 'CK_CopilotMemories_Category'
                      OR cc.parent_column_id = COLUMNPROPERTY(OBJECT_ID('dbo.CopilotMemories'), 'Category', 'ColumnId')
                      OR cc.definition LIKE '%Category%')
           )
           AND NOT EXISTS (SELECT 1 FROM dbo.CopilotMemories WHERE Category NOT IN ('preference', 'fact', 'workflow', 'note'))
        BEGIN
            ALTER TABLE dbo.CopilotMemories
                ADD CONSTRAINT CK_CopilotMemories_Category CHECK (Category IN ('preference', 'fact', 'workflow', 'note'));
        END
        """;

    /// <summary>
    /// Ensures core EF Core tables exist and idempotently creates HRMS and Scopilot tables,
    /// indexes, and CHECK constraints aligned with <c>database/hrms_tables.sql</c> and
    /// <c>database/copilot_tables.sql</c>.
    /// </summary>
    /// <param name="db">The application write DbContext.</param>
    /// <param name="ct">A cancellation token for the asynchronous operation.</param>
    public static async Task InitializeAsync(SmarterHealthDbContext db, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(db);

        await db.Database.EnsureCreatedAsync(ct);
        await db.Database.ExecuteSqlRawAsync(CreateTablesSql, ct);
        await db.Database.ExecuteSqlRawAsync(EnsureCheckConstraintsSql, ct);
    }
}

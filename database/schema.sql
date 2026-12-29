-- SmarterHealth core database schema (SQL Server, matches EF Core model in SmarterHealthDbContext)
-- Production rollout order: 1) schema.sql -> 2) hrms_tables.sql -> 3) copilot_tables.sql
-- Note: dbo.Roles seed data (IDs 1-4) is managed by EF Core RoleConfiguration.HasData (or manual seed into dbo.Roles).

set ansi_nulls on;
go
set quoted_identifier on;
go

if db_id('SmarterHealthDB') is null
begin
    create database SmarterHealthDB;
end
go

use SmarterHealthDB;
go

if object_id('dbo.SEQ_PatientMRN', 'SO') is null
begin
    create sequence dbo.SEQ_PatientMRN
        as int start with 100001 increment by 1;
end
go

if object_id('dbo.SEQ_PreAuthRef', 'SO') is null
begin
    create sequence dbo.SEQ_PreAuthRef
        as int start with 500001 increment by 1;
end
go

if object_id('dbo.Roles', 'U') is null
begin
    create table dbo.Roles (
        RoleId int not null primary key,
        RoleName nvarchar(50) not null,
        Description nvarchar(250) not null,
        CreatedAt datetime2 not null default getutcdate()
    );

    create unique index IX_Roles_RoleName on dbo.Roles (RoleName);
end
go

if object_id('dbo.Users', 'U') is null
begin
    create table dbo.Users (
        UserId uniqueidentifier not null primary key default newid(),
        FullName nvarchar(150) not null,
        Email nvarchar(256) not null,
        PasswordHash nvarchar(512) not null,
        RoleId int not null,
        Department nvarchar(100) null,
        IsActive bit not null default 1,
        CreatedAt datetime2 not null default getutcdate(),
        UpdatedAt datetime2 not null default getutcdate(),
        foreign key (RoleId) references dbo.Roles(RoleId)
    );

    create unique index IX_Users_Email on dbo.Users (Email);
end
go

if object_id('dbo.Patients', 'U') is null
begin
    create table dbo.Patients (
        PatientId uniqueidentifier not null primary key default newid(),
        MRN nvarchar(32) not null,
        FirstName nvarchar(100) not null,
        MiddleName nvarchar(100) null,
        LastName nvarchar(100) not null,
        DateOfBirth date not null,
        Gender nvarchar(32) not null constraint CK_Patients_Gender check (Gender in ('Female', 'Male', 'Non-Binary', 'Other', 'Prefer Not to Say')),
        MaritalStatus nvarchar(32) null,
        PreferredLanguage nvarchar(64) null,
        BloodGroup nvarchar(10) null,
        Phone nvarchar(32) not null,
        AlternatePhone nvarchar(32) null,
        Email nvarchar(256) null,
        AddressLine1 nvarchar(200) not null,
        AddressLine2 nvarchar(200) null,
        City nvarchar(100) not null,
        StateProvince nvarchar(100) not null,
        PostalCode nvarchar(24) not null,
        Country nvarchar(100) not null,
        EmergencyContactName nvarchar(150) null,
        EmergencyContactPhone nvarchar(32) null,
        EmergencyContactRelation nvarchar(64) null,
        Allergies nvarchar(500) null,
        PrimaryInsuranceProvider nvarchar(150) null,
        InsurancePolicyNumber nvarchar(100) null,
        InsuranceGroupNumber nvarchar(100) null,
        RegistrationSource nvarchar(24) not null default 'Manual' constraint CK_Patients_RegistrationSource check (RegistrationSource in ('Manual', 'AI')),
        IsActive bit not null default 1,
        RegisteredByUserId uniqueidentifier not null,
        CreatedAt datetime2 not null default getutcdate(),
        UpdatedAt datetime2 not null default getutcdate(),
        foreign key (RegisteredByUserId) references dbo.Users(UserId)
    );

    create unique index IX_Patients_MRN on dbo.Patients (MRN);
    create index IX_Patients_LastName_FirstName on dbo.Patients (LastName, FirstName) where IsActive = 1;
    create index IX_Patients_IsActive_Gender_RegistrationSource_CreatedAt
        on dbo.Patients (IsActive, Gender, RegistrationSource, CreatedAt desc) where IsActive = 1;
    create index IX_Patients_CreatedAt on dbo.Patients (CreatedAt desc);
end
go

-- Keep FKs without cascade delete to avoid multiple cascade paths from dbo.Users
if object_id('dbo.PreAuthorizations', 'U') is null
begin
    create table dbo.PreAuthorizations (
        PreAuthId uniqueidentifier not null primary key default newid(),
        ReferenceNumber nvarchar(32) not null,
        PatientId uniqueidentifier not null,
        InsuranceProvider nvarchar(150) not null,
        PolicyNumber nvarchar(100) not null,
        GroupNumber nvarchar(100) null,
        RequestingPhysician nvarchar(150) not null,
        FacilityName nvarchar(150) not null,
        DiagnosisCode nvarchar(32) not null,
        DiagnosisDescription nvarchar(300) not null,
        ProcedureCode nvarchar(32) not null,
        ProcedureDescription nvarchar(300) not null,
        RequestedServiceDate date not null,
        UrgencyLevel nvarchar(24) not null default 'Routine' constraint CK_PreAuthorizations_UrgencyLevel check (UrgencyLevel in ('Routine', 'Urgent', 'Emergent')),
        EstimatedCost decimal(12, 2) null,
        ClinicalJustification nvarchar(max) not null,
        Status nvarchar(32) not null default 'Submitted' constraint CK_PreAuthorizations_Status check (Status in ('Submitted', 'Under Review', 'Approved', 'Denied', 'More Info Required')),
        PayerAuthorizationCode nvarchar(100) null,
        ReviewerNotes nvarchar(1000) null,
        SubmittedByUserId uniqueidentifier not null,
        CreatedAt datetime2 not null default getutcdate(),
        UpdatedAt datetime2 not null default getutcdate(),
        foreign key (PatientId) references dbo.Patients(PatientId),
        foreign key (SubmittedByUserId) references dbo.Users(UserId)
    );

    create unique index IX_PreAuthorizations_ReferenceNumber on dbo.PreAuthorizations (ReferenceNumber);
    create index IX_PreAuthorizations_Status_CreatedAt on dbo.PreAuthorizations (Status, CreatedAt);
    create index IX_PreAuthorizations_Status_RequestedServiceDate_UrgencyLevel
        on dbo.PreAuthorizations (Status, RequestedServiceDate desc, UrgencyLevel);
end
go

if object_id('dbo.AuditLogs', 'U') is null
begin
    create table dbo.AuditLogs (
        AuditLogId bigint identity(1,1) not null primary key,
        UserId uniqueidentifier not null,
        ActionType nvarchar(64) not null,
        EntityName nvarchar(64) not null,
        EntityId nvarchar(64) not null,
        Summary nvarchar(500) null,
        CreatedAt datetime2 not null default getutcdate(),
        foreign key (UserId) references dbo.Users(UserId)
    );

    create index IX_AuditLogs_CreatedAt on dbo.AuditLogs (CreatedAt desc);
end
go

if object_id('dbo.RefreshTokens', 'U') is null
begin
    create table dbo.RefreshTokens (
        TokenId uniqueidentifier not null primary key default newid(),
        UserId uniqueidentifier not null,
        TokenHash nvarchar(128) not null,
        FamilyId uniqueidentifier not null,
        ExpiresAtUtc datetime2 not null,
        CreatedAtUtc datetime2 not null default getutcdate(),
        CreatedByIp nvarchar(64) null,
        RevokedAtUtc datetime2 null,
        ReplacedByTokenHash nvarchar(128) null,
        RevokedReason nvarchar(200) null,
        foreign key (UserId) references dbo.Users(UserId) on delete cascade
    );

    create unique index UQ_RefreshTokens_TokenHash on dbo.RefreshTokens (TokenHash);
    create index IX_RefreshTokens_UserId_FamilyId_RevokedAtUtc
        on dbo.RefreshTokens (UserId, FamilyId, RevokedAtUtc);
end
go

create or alter function dbo.fn_GetPatientFullName (
    @FirstName nvarchar(100),
    @MiddleName nvarchar(100),
    @LastName nvarchar(100)
)
returns nvarchar(305)
as
begin
    return ltrim(rtrim(concat(@FirstName, ' ', isnull(@MiddleName + ' ', ''), @LastName)));
end;
go

create or alter procedure dbo.sp_GetActivePatients
as
begin
    select
        PatientId,
        MRN,
        FirstName,
        LastName,
        DateOfBirth,
        Gender,
        Phone,
        CreatedAt
    from dbo.Patients
    where IsActive = 1
    order by CreatedAt desc;
end;
go

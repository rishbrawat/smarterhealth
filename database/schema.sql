if db_id('rishabh_smarterhealth') is null
    create database rishabh_smarterhealth;
go

use rishabh_smarterhealth;
go

if schema_id('rishabh_smarterhealth') is null
    exec('create schema rishabh_smarterhealth');
go

-- sequences for MRN and pre-auth reference numbers
create sequence rishabh_smarterhealth.SEQ_PatientMRN
    as int start with 100001 increment by 1;
go

create sequence rishabh_smarterhealth.SEQ_PreAuthRef
    as int start with 500001 increment by 1;
go

create table rishabh_smarterhealth.Roles (
    RoleId int primary key,
    RoleName nvarchar(50) not null unique,
    Description nvarchar(250) not null,
    CreatedAt datetime2 not null default getutcdate()
);
go

create table rishabh_smarterhealth.Users (
    UserId uniqueidentifier primary key default newid(),
    FullName nvarchar(150) not null,
    Email nvarchar(256) not null unique,
    PasswordHash nvarchar(512) not null,
    RoleId int not null references rishabh_smarterhealth.Roles(RoleId),
    Department nvarchar(100),
    IsActive bit not null default 1,
    CreatedAt datetime2 not null default getutcdate(),
    UpdatedAt datetime2 not null default getutcdate()
);
go

create table rishabh_smarterhealth.Patients (
    PatientId uniqueidentifier primary key default newid(),
    MRN nvarchar(32) not null unique,
    FirstName nvarchar(100) not null,
    MiddleName nvarchar(100),
    LastName nvarchar(100) not null,
    DateOfBirth date not null,
    Gender nvarchar(32) not null check (Gender in ('Female', 'Male', 'Non-Binary', 'Other', 'Prefer Not to Say')),
    MaritalStatus nvarchar(32),
    PreferredLanguage nvarchar(64),
    BloodGroup nvarchar(10),
    Phone nvarchar(32) not null,
    AlternatePhone nvarchar(32),
    Email nvarchar(256),
    AddressLine1 nvarchar(200) not null,
    AddressLine2 nvarchar(200),
    City nvarchar(100) not null,
    StateProvince nvarchar(100) not null,
    PostalCode nvarchar(24) not null,
    Country nvarchar(100) not null,
    EmergencyContactName nvarchar(150),
    EmergencyContactPhone nvarchar(32),
    EmergencyContactRelation nvarchar(64),
    Allergies nvarchar(500),
    PrimaryInsuranceProvider nvarchar(150),
    InsurancePolicyNumber nvarchar(100),
    InsuranceGroupNumber nvarchar(100),
    RegistrationSource nvarchar(24) not null default 'Manual' check (RegistrationSource in ('Manual', 'AI')),
    IsActive bit not null default 1,
    RegisteredByUserId uniqueidentifier not null references rishabh_smarterhealth.Users(UserId),
    CreatedAt datetime2 not null default getutcdate(),
    UpdatedAt datetime2 not null default getutcdate()
);
go

create index IX_Patients_Active_Name on rishabh_smarterhealth.Patients (LastName, FirstName) where IsActive = 1;
create index IX_Patients_Active_Demographics on rishabh_smarterhealth.Patients (IsActive, Gender, RegistrationSource, CreatedAt desc) where IsActive = 1;
create index IX_Patients_CreatedAt on rishabh_smarterhealth.Patients (CreatedAt desc);
go

-- keep FKs here without cascade delete to avoid multiple cascade paths from Users
create table rishabh_smarterhealth.PreAuthorizations (
    PreAuthId uniqueidentifier primary key default newid(),
    ReferenceNumber nvarchar(32) not null unique,
    PatientId uniqueidentifier not null references rishabh_smarterhealth.Patients(PatientId),
    InsuranceProvider nvarchar(150) not null,
    PolicyNumber nvarchar(100) not null,
    GroupNumber nvarchar(100),
    RequestingPhysician nvarchar(150) not null,
    FacilityName nvarchar(150) not null,
    DiagnosisCode nvarchar(32) not null,
    DiagnosisDescription nvarchar(300) not null,
    ProcedureCode nvarchar(32) not null,
    ProcedureDescription nvarchar(300) not null,
    RequestedServiceDate date not null,
    UrgencyLevel nvarchar(24) not null default 'Routine' check (UrgencyLevel in ('Routine', 'Urgent', 'Emergent')),
    EstimatedCost decimal(12, 2),
    ClinicalJustification nvarchar(max) not null,
    Status nvarchar(32) not null default 'Submitted' check (Status in ('Submitted', 'Under Review', 'Approved', 'Denied', 'More Info Required')),
    PayerAuthorizationCode nvarchar(100),
    ReviewerNotes nvarchar(1000),
    SubmittedByUserId uniqueidentifier not null references rishabh_smarterhealth.Users(UserId),
    CreatedAt datetime2 not null default getutcdate(),
    UpdatedAt datetime2 not null default getutcdate()
);
go

create index IX_PreAuthorizations_Status_CreatedAt on rishabh_smarterhealth.PreAuthorizations (Status, CreatedAt);
create index IX_PreAuthorizations_Queue on rishabh_smarterhealth.PreAuthorizations (Status, RequestedServiceDate desc, UrgencyLevel);
go

create table rishabh_smarterhealth.AuditLogs (
    AuditLogId bigint identity(1,1) primary key,
    UserId uniqueidentifier not null references rishabh_smarterhealth.Users(UserId),
    ActionType nvarchar(64) not null,
    EntityName nvarchar(64) not null,
    EntityId nvarchar(64) not null,
    Summary nvarchar(500),
    CreatedAt datetime2 not null default getutcdate()
);
go

create index IX_AuditLogs_CreatedAt on rishabh_smarterhealth.AuditLogs (CreatedAt desc);
go

create table rishabh_smarterhealth.RefreshTokens (
    TokenId uniqueidentifier primary key default newid(),
    UserId uniqueidentifier not null references rishabh_smarterhealth.Users(UserId) on delete cascade,
    TokenHash nvarchar(128) not null unique,
    FamilyId uniqueidentifier not null,
    ExpiresAtUtc datetime2 not null,
    CreatedAtUtc datetime2 not null default getutcdate(),
    CreatedByIp nvarchar(64),
    RevokedAtUtc datetime2,
    ReplacedByTokenHash nvarchar(128),
    RevokedReason nvarchar(200)
);
go

create index IX_RefreshTokens_UserId_FamilyId_RevokedAtUtc on rishabh_smarterhealth.RefreshTokens (UserId, FamilyId, RevokedAtUtc);
go

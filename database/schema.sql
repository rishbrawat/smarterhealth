create database rishabh_smarterhealth;
go

use rishabh_smarterhealth;
go

create table rishabh_smarterhealth_Roles (
    RoleId int primary key,
    RoleName nvarchar(50) not null unique,
    Description nvarchar(250) not null,
    CreatedAt datetime2 not null default getutcdate()
);
go

create table rishabh_smarterhealth_Users (
    UserId int identity(1,1) primary key,
    FullName nvarchar(150) not null,
    Email nvarchar(256) not null unique,
    PasswordHash nvarchar(512) not null,
    RoleId int not null,
    Department nvarchar(100),
    IsActive bit not null default 1,
    CreatedAt datetime2 not null default getutcdate(),
    UpdatedAt datetime2 not null default getutcdate(),
    foreign key (RoleId) references rishabh_smarterhealth_Roles(RoleId)
);
go

create table rishabh_smarterhealth_Patients (
    PatientId int identity(1,1) primary key,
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
    RegisteredByUserId int not null,
    CreatedAt datetime2 not null default getutcdate(),
    UpdatedAt datetime2 not null default getutcdate(),
    foreign key (RegisteredByUserId) references rishabh_smarterhealth_Users(UserId)
);
go

create index IX_Patients_Name on rishabh_smarterhealth_Patients (LastName, FirstName);
create index IX_Patients_CreatedAt on rishabh_smarterhealth_Patients (CreatedAt desc);
go

create table rishabh_smarterhealth_PreAuthorizations (
    PreAuthId int identity(1,1) primary key,
    ReferenceNumber nvarchar(32) not null unique,
    PatientId int not null,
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
    SubmittedByUserId int not null,
    CreatedAt datetime2 not null default getutcdate(),
    UpdatedAt datetime2 not null default getutcdate(),
    foreign key (PatientId) references rishabh_smarterhealth_Patients(PatientId),
    foreign key (SubmittedByUserId) references rishabh_smarterhealth_Users(UserId)
);
go

create index IX_PreAuthorizations_Status_CreatedAt on rishabh_smarterhealth_PreAuthorizations (Status, CreatedAt);
go

create table rishabh_smarterhealth_AuditLogs (
    AuditLogId int identity(1,1) primary key,
    UserId int not null,
    ActionType nvarchar(64) not null,
    EntityName nvarchar(64) not null,
    EntityId nvarchar(64) not null,
    Summary nvarchar(500),
    CreatedAt datetime2 not null default getutcdate(),
    foreign key (UserId) references rishabh_smarterhealth_Users(UserId)
);
go

create index IX_AuditLogs_CreatedAt on rishabh_smarterhealth_AuditLogs (CreatedAt desc);
go

create table rishabh_smarterhealth_RefreshTokens (
    TokenId int identity(1,1) primary key,
    UserId int not null,
    TokenHash nvarchar(128) not null unique,
    ExpiresAtUtc datetime2 not null,
    CreatedAtUtc datetime2 not null default getutcdate(),
    CreatedByIp nvarchar(64),
    RevokedAtUtc datetime2,
    ReplacedByTokenHash nvarchar(128),
    RevokedReason nvarchar(200),
    foreign key (UserId) references rishabh_smarterhealth_Users(UserId) on delete cascade
);
go

create function rishabh_smarterhealth_fn_GetPatientFullName (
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

create procedure rishabh_smarterhealth_sp_GetActivePatients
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
    from rishabh_smarterhealth_Patients
    where IsActive = 1
    order by CreatedAt desc;
end;
go

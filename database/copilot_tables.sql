-- SmarterHealth Scopilot tables, CHECK constraints, and indexes
-- Production rollout order: 1) schema.sql -> 2) hrms_tables.sql -> 3) copilot_tables.sql
-- Keep table definitions, CHECK constraints, and indexes in sync with DevelopmentDatabaseInitializer.cs.

use SmarterHealthDB;
go

if object_id('dbo.CopilotConversations', 'U') is null
begin
    create table dbo.CopilotConversations (
        ConversationId uniqueidentifier not null primary key,
        UserId uniqueidentifier not null,
        UserRole nvarchar(50) not null,
        Title nvarchar(120) not null,
        ActiveSection nvarchar(64) null,
        IsArchived bit not null default 0,
        CreatedAt datetime2 not null default getutcdate(),
        UpdatedAt datetime2 not null default getutcdate(),
        foreign key (UserId) references dbo.Users(UserId) on delete cascade
    );

    create index IX_CopilotConversations_User_Role_UpdatedAt
        on dbo.CopilotConversations (UserId, UserRole, UpdatedAt desc);
end
go

if object_id('dbo.CopilotMessages', 'U') is null
begin
    create table dbo.CopilotMessages (
        MessageId uniqueidentifier not null primary key,
        ConversationId uniqueidentifier not null,
        SenderRole nvarchar(16) not null
            constraint CK_CopilotMessages_SenderRole check (SenderRole in ('user', 'assistant')),
        Content nvarchar(max) not null,
        AttachmentName nvarchar(255) null,
        PayloadJson nvarchar(max) null,
        CreatedAt datetime2 not null default getutcdate(),
        foreign key (ConversationId) references dbo.CopilotConversations(ConversationId) on delete cascade
    );

    create index IX_CopilotMessages_Conversation_CreatedAt
        on dbo.CopilotMessages (ConversationId, CreatedAt asc);
end
go

if object_id('dbo.CopilotActionAudits', 'U') is null
begin
    create table dbo.CopilotActionAudits (
        AuditId uniqueidentifier not null primary key,
        UserId uniqueidentifier not null,
        UserRole nvarchar(50) not null,
        EffectiveRole nvarchar(50) not null,
        ConversationId uniqueidentifier null,
        MessageId uniqueidentifier null,
        ActionType nvarchar(80) not null,
        TargetId nvarchar(120) null,
        Summary nvarchar(400) not null,
        PayloadJson nvarchar(max) not null,
        Status nvarchar(24) not null
            constraint CK_CopilotActionAudits_Status check (Status in ('Proposed', 'Executed', 'Cancelled', 'Failed')),
        ResultJson nvarchar(max) null,
        ErrorMessage nvarchar(1000) null,
        CreatedAt datetime2 not null default getutcdate(),
        ResolvedAt datetime2 null,
        foreign key (UserId) references dbo.Users(UserId)
    );

    create index IX_CopilotActionAudits_User_CreatedAt
        on dbo.CopilotActionAudits (UserId, CreatedAt desc);
end
go

if object_id('dbo.CopilotMemories', 'U') is null
begin
    create table dbo.CopilotMemories (
        MemoryId uniqueidentifier not null primary key,
        UserId uniqueidentifier not null,
        UserRole nvarchar(50) not null,
        Category nvarchar(32) not null
            constraint CK_CopilotMemories_Category check (Category in ('preference', 'fact', 'workflow', 'note')),
        Content nvarchar(1000) not null,
        SourceConversationId uniqueidentifier null,
        IsActive bit not null default 1,
        CreatedAt datetime2 not null default getutcdate(),
        UpdatedAt datetime2 not null default getutcdate(),
        foreign key (UserId) references dbo.Users(UserId) on delete cascade
    );

    create index IX_CopilotMemories_User_Role_IsActive
        on dbo.CopilotMemories (UserId, UserRole, IsActive);
end
go

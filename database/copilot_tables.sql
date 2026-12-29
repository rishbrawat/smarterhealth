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
        SenderRole nvarchar(16) not null check (SenderRole in ('user', 'assistant')),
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

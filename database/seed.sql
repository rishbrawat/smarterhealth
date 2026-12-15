use rishabh_smarterhealth;
go

if not exists (select 1 from rishabh_smarterhealth.Roles)
begin
    insert into rishabh_smarterhealth.Roles (RoleId, RoleName, Description, CreatedAt) values
    (1, 'Admin', 'System administrator with full organization and user access', '2024-01-01'),
    (2, 'Doctor', 'Licensed physician with clinical patient and care access', '2024-01-01'),
    (3, 'Patient', 'Registered patient with self-service profile and authorization view', '2024-01-01'),
    (4, 'FrontDesk', 'Front desk staff managing dashboard, patient registration, demographics, and pre-authorization', '2024-01-01');
end
go

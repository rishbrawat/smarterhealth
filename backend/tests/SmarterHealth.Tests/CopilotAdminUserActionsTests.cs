using SmarterHealth.Api.Services;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Tests;

public sealed class CopilotAdminUserActionsTests
{
    [Fact]
    public void UpdateRoleAndSetStatus_AreAdminOnly()
    {
        var admin = CopilotActionCatalog.GetAllowedActionsForRole(UserRoles.Admin);
        var doctor = CopilotActionCatalog.GetAllowedActionsForRole(UserRoles.Doctor);
        var frontDesk = CopilotActionCatalog.GetAllowedActionsForRole(UserRoles.FrontDesk);
        var patient = CopilotActionCatalog.GetAllowedActionsForRole(UserRoles.Patient);

        Assert.Contains(CopilotActionCatalog.AdminUserUpdateRole, admin);
        Assert.Contains(CopilotActionCatalog.AdminUserSetStatus, admin);

        foreach (var restricted in new[] { doctor, frontDesk, patient })
        {
            Assert.DoesNotContain(CopilotActionCatalog.AdminUserUpdateRole, restricted);
            Assert.DoesNotContain(CopilotActionCatalog.AdminUserSetStatus, restricted);
        }
    }

    [Fact]
    public void SanitizeProposal_NormalizesRoleAndActiveStatus()
    {
        var roleProposal = CopilotActionCatalog.SanitizeProposal(
            new CopilotActionProposalDto(
                ActionId: "a1",
                ActionType: CopilotActionCatalog.AdminUserUpdateRole,
                Title: "Update role",
                Summary: "Change role",
                RiskLevel: "low", // Server must elevate to high
                TargetId: null,
                RequiredScope: "User Administration",
                Fields: [],
                Parameters: new Dictionary<string, string>
                {
                    ["email"] = "doc@clinic.org",
                    ["newRole"] = "physician",
                    ["dept"] = "Cardiology"
                }),
            UserRoles.Admin);

        Assert.NotNull(roleProposal);
        Assert.Equal("high", roleProposal!.RiskLevel);
        Assert.Equal(UserRoles.Doctor, roleProposal.Parameters["role"]);
        Assert.Equal("Cardiology", roleProposal.Parameters["department"]);

        var statusProposal = CopilotActionCatalog.SanitizeProposal(
            new CopilotActionProposalDto(
                ActionId: "a2",
                ActionType: CopilotActionCatalog.AdminUserSetStatus,
                Title: "Deactivate",
                Summary: "Disable user",
                RiskLevel: "low",
                TargetId: null,
                RequiredScope: "User Administration",
                Fields: [],
                Parameters: new Dictionary<string, string>
                {
                    ["email"] = "old@clinic.org",
                    ["status"] = "deactivate"
                }),
            UserRoles.Admin);

        Assert.NotNull(statusProposal);
        Assert.Equal("high", statusProposal!.RiskLevel);
        Assert.Equal("false", statusProposal.Parameters["isActive"]);
    }

    [Fact]
    public void UserDomainMethods_ChangeRoleAndToggleStatus()
    {
        var user = User.Create("Jane Doe", "Jane@Clinic.Org", "hash", roleId: 2, department: "ER");
        Assert.True(user.IsActive);
        Assert.Equal(2, user.RoleId);
        Assert.Equal("ER", user.Department);

        user.ChangeRole(3, "Cardiology", updateDepartment: true);
        Assert.Equal(3, user.RoleId);
        Assert.Equal("Cardiology", user.Department);

        user.SetActive(false);
        Assert.False(user.IsActive);
    }
}

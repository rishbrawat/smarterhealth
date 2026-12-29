using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using MediatR;
using Microsoft.EntityFrameworkCore;
using SmarterHealth.Api.Services;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Abstractions.Hrms;
using SmarterHealth.Application.Common.Behaviors;
using SmarterHealth.Application.Features.Auth;
using SmarterHealth.Application.Features.Patients;
using SmarterHealth.Application.Features.PreAuthorizations;
using SmarterHealth.Domain.Entities;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services.Copilot;

/// <summary>
/// Dispatches validated Scopilot write-action proposals to existing CQRS commands and Dapper repositories.
/// Instantiated directly inside <c>CopilotActionsController</c> without extra DI registration.
/// </summary>
internal sealed partial class CopilotActionExecutor(
    ISender sender,
    IApplicationReadDbContext readDb,
    IHrmsEmployeeRepository hrmsEmployees,
    IHrmsLeaveRepository hrmsLeaves,
    IHrmsAttendanceRepository hrmsAttendance,
    IHrmsPayrollRepository hrmsPayroll)
{
    private const int MaxBulkPatients = 50;
    private const int MaxBulkEmployees = 50;
    private const int MaxBulkAttendance = 200;
    private const decimal MaxAllowedMonthlyGrossUsd = 250_000m;
    private const decimal MaxEmployeeGross = 10_000_000m;
    private const decimal MaxPreAuthEstimatedCost = 10_000_000m;
    private const int MinEmployeeNameLength = 2;
    private const int MaxEmployeeNameLength = 150;
    private const int MaxDepartmentLength = 80;
    private const int MaxRoleTitleLength = 80;
    private const int MaxLeaveDurationDays = 365;
    private const int MaxLeaveReasonLength = 300;

    /// <summary>Outcome produced by executing a single Scopilot action proposal.</summary>
    internal sealed record ExecutionOutcome(
        bool Success,
        string Message,
        object? ResultData = null,
        string? ResolvedTargetId = null,
        Dictionary<string, string>? Outputs = null);

    /// <summary>Routes a sanitized proposal to its corresponding domain command or repository handler.</summary>
    public Task<ExecutionOutcome> DispatchActionAsync(
        CopilotActionProposalDto proposal,
        string actualRole,
        string effectiveRole,
        string? clientIp,
        CancellationToken ct) =>
        proposal.ActionType switch
        {
            CopilotActionCatalog.PreAuthCreate => ExecuteCreatePreAuthAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PreAuthUpdateStatus => ExecuteUpdatePreAuthStatusAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientRegister => ExecuteRegisterPatientAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientBulkRegister => ExecuteBulkRegisterPatientsAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientUpdate => ExecuteUpdatePatientAsync(proposal.Parameters, ct),
            CopilotActionCatalog.PatientDeactivate => ExecuteDeactivatePatientAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsEmployeeCreate => ExecuteCreateEmployeeAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsEmployeeBulkCreate => ExecuteBulkCreateEmployeesAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsEmployeeUpdate => ExecuteUpdateEmployeeAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsLeaveCreate => ExecuteCreateLeaveAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsLeaveDecide => ExecuteDecideLeaveAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsAttendanceUpsert => ExecuteUpsertAttendanceAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsAttendanceBulkUpsert => ExecuteBulkUpsertAttendanceAsync(proposal.Parameters, ct),
            CopilotActionCatalog.HrmsPayrollUpdateStatus => ExecuteUpdatePayrollStatusAsync(proposal.Parameters, ct),
            CopilotActionCatalog.AdminUserRegister => ExecuteRegisterUserAsync(proposal.Parameters, actualRole, clientIp, ct),
            CopilotActionCatalog.ExportBulk => ExecutePrepareBulkExportAsync(proposal.Parameters, actualRole, effectiveRole),
            _ => Task.FromResult(new ExecutionOutcome(false, $"Unsupported action type '{proposal.ActionType}'."))
        };

    private async Task<ExecutionOutcome> ExecuteCreatePreAuthAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawPatientId = GetParam(p, "patientId");
        var rawMrn = GetParam(p, "mrn");
        if (!string.IsNullOrWhiteSpace(rawPatientId) && !Guid.TryParse(rawPatientId, out _) && string.IsNullOrWhiteSpace(rawMrn))
        {
            return new ExecutionOutcome(false, "patientId must be a valid GUID.");
        }

        var patient = await FindPatientAsync(rawPatientId, rawMrn, ct);
        if (patient is null)
        {
            return new ExecutionOutcome(false, "Patient not found. Provide a valid patientId or active MRN.");
        }

        var procedureCode = GetParam(p, "procedureCode");
        var procedureDescription = GetParam(p, "procedureDescription");
        var diagnosisCode = GetParam(p, "diagnosisCode");
        var diagnosisDescription = GetParam(p, "diagnosisDescription");

        if (string.IsNullOrWhiteSpace(procedureCode) || string.IsNullOrWhiteSpace(procedureDescription) ||
            string.IsNullOrWhiteSpace(diagnosisCode) || string.IsNullOrWhiteSpace(diagnosisDescription))
        {
            return new ExecutionOutcome(false,
                "procedureCode, procedureDescription, diagnosisCode, and diagnosisDescription are required.");
        }

        if (procedureCode.Length > 32 || diagnosisCode.Length > 32)
        {
            return new ExecutionOutcome(false, "procedureCode and diagnosisCode must be at most 32 characters.");
        }

        var urgency = CopilotActionCatalog.NormalizeUrgency(GetParam(p, "urgencyLevel")) ?? UrgencyLevels.Routine;
        var serviceDate = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(7));
        var rawDate = GetParam(p, "requestedServiceDate");
        if (!string.IsNullOrWhiteSpace(rawDate) && !TryParseDate(rawDate, out serviceDate))
        {
            return new ExecutionOutcome(false, "requestedServiceDate must be a valid calendar date in yyyy-MM-dd format.");
        }

        decimal? estimatedCost = null;
        var rawCost = GetParam(p, "estimatedCost");
        if (!string.IsNullOrWhiteSpace(rawCost))
        {
            var cleanedCost = rawCost.Replace("$", string.Empty).Replace(",", string.Empty).Trim();
            if (!decimal.TryParse(cleanedCost, NumberStyles.Number, CultureInfo.InvariantCulture, out var parsedCost) || parsedCost < 0)
            {
                return new ExecutionOutcome(false, "estimatedCost must be a non-negative number.");
            }
            if (parsedCost > MaxPreAuthEstimatedCost)
            {
                return new ExecutionOutcome(false, $"estimatedCost cannot exceed ${MaxPreAuthEstimatedCost:N0}.");
            }
            estimatedCost = parsedCost;
        }

        var insuranceProvider = GetParam(p, "insuranceProvider")
                                ?? patient.Insurance.PrimaryProvider
                                ?? "Self-Pay";
        var policyNumber = GetParam(p, "policyNumber")
                           ?? patient.Insurance.PolicyNumber
                           ?? "PENDING";
        var groupNumber = GetParam(p, "groupNumber") ?? patient.Insurance.GroupNumber;
        if (groupNumber is not null && groupNumber.Length > 100)
        {
            return new ExecutionOutcome(false, "groupNumber must be at most 100 characters.");
        }

        var requestingPhysician = GetParam(p, "requestingPhysician") ?? "Attending Physician";
        var facilityName = GetParam(p, "facilityName") ?? "SmarterHealth Clinic";
        var clinicalJustification = GetParam(p, "clinicalNotes")
                                    ?? $"{procedureDescription} ({procedureCode}) for {diagnosisDescription} ({diagnosisCode}).";
        if (clinicalJustification.Length > 4000)
        {
            return new ExecutionOutcome(false, "clinicalNotes must be at most 4,000 characters.");
        }

        var result = await sender.Send(new CreatePreAuthorizationCommand(
            patient.PatientId,
            insuranceProvider,
            policyNumber,
            groupNumber,
            requestingPhysician,
            facilityName,
            diagnosisCode,
            diagnosisDescription,
            procedureCode,
            procedureDescription,
            serviceDate,
            urgency,
            estimatedCost,
            clinicalJustification), ct);

        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to create pre-authorization.");
        }

        var created = result.Value;
        return new ExecutionOutcome(
            true,
            $"Pre-authorization {created.ReferenceNumber} created for {created.PatientName} ({created.PatientMRN}).",
            created,
            created.ReferenceNumber,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["preAuthId"] = created.PreAuthId.ToString(),
                ["referenceNumber"] = created.ReferenceNumber,
                ["patientId"] = created.PatientId.ToString(),
                ["mrn"] = created.PatientMRN
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdatePreAuthStatusAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawPreAuthId = GetParam(p, "preAuthId");
        var rawRef = GetParam(p, "referenceNumber");
        if (!string.IsNullOrWhiteSpace(rawPreAuthId) && !Guid.TryParse(rawPreAuthId, out _) && string.IsNullOrWhiteSpace(rawRef))
        {
            return new ExecutionOutcome(false, "preAuthId must be a valid GUID.");
        }

        var preAuth = await FindPreAuthAsync(rawPreAuthId, rawRef, ct);
        if (preAuth is null)
        {
            return new ExecutionOutcome(false, "Pre-authorization not found. Provide a valid preAuthId or referenceNumber.");
        }

        var normalizedStatus = CopilotActionCatalog.NormalizePreAuthStatus(GetParam(p, "status"));
        if (normalizedStatus is null || !PreAuthStatuses.All.Contains(normalizedStatus))
        {
            return new ExecutionOutcome(false,
                "Invalid status. Allowed: Submitted, Under Review, Approved, Denied, More Info Required.");
        }

        var result = await sender.Send(new UpdatePreAuthStatusCommand(
            preAuth.PreAuthId,
            normalizedStatus,
            GetParam(p, "payerAuthorizationCode"),
            GetParam(p, "reviewerNotes")), ct);

        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to update pre-authorization status.");
        }

        var updated = result.Value;
        return new ExecutionOutcome(
            true,
            $"Pre-authorization {updated.ReferenceNumber} updated to {updated.Status}.",
            updated,
            updated.ReferenceNumber,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["preAuthId"] = updated.PreAuthId.ToString(),
                ["referenceNumber"] = updated.ReferenceNumber,
                ["patientId"] = updated.PatientId.ToString(),
                ["mrn"] = updated.PatientMRN
            });
    }

    private async Task<ExecutionOutcome> ExecuteRegisterPatientAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var firstName = GetParam(p, "firstName");
        var lastName = GetParam(p, "lastName");
        var rawDob = GetParam(p, "dateOfBirth");
        var gender = CopilotActionCatalog.NormalizeGender(GetParam(p, "gender"));

        if (string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName))
        {
            return new ExecutionOutcome(false, "firstName and lastName are required.");
        }

        if (!TryParseDate(rawDob, out var dob))
        {
            return new ExecutionOutcome(false, "dateOfBirth must be in yyyy-MM-dd format.");
        }

        if (gender is null || !PatientGenders.All.Contains(gender))
        {
            return new ExecutionOutcome(false,
                "gender must be one of: Male, Female, Non-Binary, Other, Prefer Not to Say.");
        }

        var result = await sender.Send(new RegisterPatientCommand(
            FirstName: firstName,
            MiddleName: GetParam(p, "middleName"),
            LastName: lastName,
            DateOfBirth: dob,
            Gender: gender,
            MaritalStatus: GetParam(p, "maritalStatus"),
            PreferredLanguage: GetParam(p, "preferredLanguage"),
            BloodGroup: GetParam(p, "bloodGroup"),
            Phone: GetParam(p, "phone") ?? "Not provided",
            AlternatePhone: GetParam(p, "alternatePhone"),
            Email: GetParam(p, "email"),
            AddressLine1: GetParam(p, "addressLine1") ?? "Not provided",
            AddressLine2: GetParam(p, "addressLine2"),
            City: GetParam(p, "city") ?? "Not provided",
            StateProvince: GetParam(p, "stateProvince") ?? "Not provided",
            PostalCode: GetParam(p, "postalCode") ?? "00000",
            Country: GetParam(p, "country"),
            EmergencyContactName: GetParam(p, "emergencyContactName"),
            EmergencyContactPhone: GetParam(p, "emergencyContactPhone"),
            EmergencyContactRelation: GetParam(p, "emergencyContactRelation"),
            Allergies: GetParam(p, "allergies"),
            PrimaryInsuranceProvider: GetParam(p, "primaryInsuranceProvider"),
            InsurancePolicyNumber: GetParam(p, "insurancePolicyNumber"),
            InsuranceGroupNumber: GetParam(p, "insuranceGroupNumber"),
            RegistrationSource: RegistrationSources.Manual), ct);

        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to register patient.");
        }

        var created = result.Value;
        return new ExecutionOutcome(
            true,
            $"Registered patient {created.FirstName} {created.LastName} with MRN {created.MRN}.",
            created,
            created.MRN,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["patientId"] = created.PatientId.ToString(),
                ["mrn"] = created.MRN
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdatePatientAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawPatientId = GetParam(p, "patientId");
        var rawMrn = GetParam(p, "mrn");
        if (!string.IsNullOrWhiteSpace(rawPatientId) && !Guid.TryParse(rawPatientId, out _) && string.IsNullOrWhiteSpace(rawMrn))
        {
            return new ExecutionOutcome(false, "patientId must be a valid GUID.");
        }

        var existing = await FindPatientAsync(rawPatientId, rawMrn, ct);
        if (existing is null)
        {
            return new ExecutionOutcome(false, "Patient not found. Provide a valid patientId or active MRN.");
        }

        var dob = existing.DateOfBirth;
        var rawDob = GetParam(p, "dateOfBirth");
        if (!string.IsNullOrWhiteSpace(rawDob) && !TryParseDate(rawDob, out dob))
        {
            return new ExecutionOutcome(false, "dateOfBirth must be in yyyy-MM-dd format.");
        }

        var gender = existing.Gender;
        var rawGender = GetParam(p, "gender");
        if (!string.IsNullOrWhiteSpace(rawGender))
        {
            var normalized = CopilotActionCatalog.NormalizeGender(rawGender);
            if (normalized is null || !PatientGenders.All.Contains(normalized))
            {
                return new ExecutionOutcome(false,
                    "gender must be one of: Male, Female, Non-Binary, Other, Prefer Not to Say.");
            }
            gender = normalized;
        }

        var result = await sender.Send(new UpdatePatientDemographicsCommand(
            PatientId: existing.PatientId,
            FirstName: GetParam(p, "firstName") ?? existing.FirstName,
            MiddleName: GetParam(p, "middleName") ?? existing.MiddleName,
            LastName: GetParam(p, "lastName") ?? existing.LastName,
            DateOfBirth: dob,
            Gender: gender,
            MaritalStatus: GetParam(p, "maritalStatus") ?? existing.MaritalStatus,
            PreferredLanguage: GetParam(p, "preferredLanguage") ?? existing.PreferredLanguage,
            BloodGroup: GetParam(p, "bloodGroup") ?? existing.BloodGroup,
            Phone: GetParam(p, "phone") ?? existing.Contact.Phone,
            AlternatePhone: GetParam(p, "alternatePhone") ?? existing.Contact.AlternatePhone,
            Email: GetParam(p, "email") ?? existing.Contact.Email,
            AddressLine1: GetParam(p, "addressLine1") ?? existing.ResidentialAddress.AddressLine1,
            AddressLine2: GetParam(p, "addressLine2") ?? existing.ResidentialAddress.AddressLine2,
            City: GetParam(p, "city") ?? existing.ResidentialAddress.City,
            StateProvince: GetParam(p, "stateProvince") ?? existing.ResidentialAddress.StateProvince,
            PostalCode: GetParam(p, "postalCode") ?? existing.ResidentialAddress.PostalCode,
            Country: GetParam(p, "country") ?? existing.ResidentialAddress.Country,
            EmergencyContactName: GetParam(p, "emergencyContactName") ?? existing.EmergencyContact.Name,
            EmergencyContactPhone: GetParam(p, "emergencyContactPhone") ?? existing.EmergencyContact.Phone,
            EmergencyContactRelation: GetParam(p, "emergencyContactRelation") ?? existing.EmergencyContact.Relation,
            Allergies: GetParam(p, "allergies") ?? existing.Allergies,
            PrimaryInsuranceProvider: GetParam(p, "primaryInsuranceProvider") ?? existing.Insurance.PrimaryProvider,
            InsurancePolicyNumber: GetParam(p, "insurancePolicyNumber") ?? existing.Insurance.PolicyNumber,
            InsuranceGroupNumber: GetParam(p, "insuranceGroupNumber") ?? existing.Insurance.GroupNumber), ct);

        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to update patient record.");
        }

        var updated = result.Value;
        return new ExecutionOutcome(
            true,
            $"Updated patient record {updated.FirstName} {updated.LastName} ({updated.MRN}).",
            updated,
            updated.MRN,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["patientId"] = updated.PatientId.ToString(),
                ["mrn"] = updated.MRN
            });
    }

    private async Task<ExecutionOutcome> ExecuteDeactivatePatientAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawPatientId = GetParam(p, "patientId");
        var rawMrn = GetParam(p, "mrn");
        if (!string.IsNullOrWhiteSpace(rawPatientId) && !Guid.TryParse(rawPatientId, out _) && string.IsNullOrWhiteSpace(rawMrn))
        {
            return new ExecutionOutcome(false, "patientId must be a valid GUID.");
        }

        var existing = await FindPatientAsync(rawPatientId, rawMrn, ct);
        if (existing is null)
        {
            return new ExecutionOutcome(false, "Patient not found. Provide a valid patientId or active MRN.");
        }

        var result = await sender.Send(new DeactivatePatientCommand(existing.PatientId), ct);
        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to deactivate patient record.");
        }

        return new ExecutionOutcome(
            true,
            $"Deactivated patient chart {existing.FirstName} {existing.LastName} ({existing.MRN}).",
            new { existing.PatientId, existing.MRN, isActive = false },
            existing.MRN,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["patientId"] = existing.PatientId.ToString(),
                ["mrn"] = existing.MRN
            });
    }

    private async Task<ExecutionOutcome> ExecuteCreateEmployeeAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var fullName = GetParam(p, "fullName");
        var departmentName = GetParam(p, "departmentName") ?? "Admin";
        var roleTitle = GetParam(p, "roleTitle") ?? "Staff";
        var rawShift = GetParam(p, "shiftType");
        var rawGross = GetParam(p, "monthlyGross")?.Replace("$", string.Empty).Replace(",", string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(fullName) || fullName.Length < MinEmployeeNameLength || fullName.Length > MaxEmployeeNameLength)
        {
            return new ExecutionOutcome(false, $"fullName is required and must be between {MinEmployeeNameLength} and {MaxEmployeeNameLength} characters.");
        }

        if (string.IsNullOrWhiteSpace(departmentName) || departmentName.Length > MaxDepartmentLength)
        {
            return new ExecutionOutcome(false, $"departmentName is required and must be at most {MaxDepartmentLength} characters.");
        }

        if (roleTitle.Length > MaxRoleTitleLength)
        {
            return new ExecutionOutcome(false, $"roleTitle must be at most {MaxRoleTitleLength} characters.");
        }

        if (!TryNormalizeStrictShift(rawShift, defaultToDay: true, out var shiftType))
        {
            return new ExecutionOutcome(false, "shiftType must be strictly 'Day' or 'Night'.");
        }

        if (!decimal.TryParse(rawGross, NumberStyles.Number, CultureInfo.InvariantCulture, out var monthlyGross) || monthlyGross <= 0)
        {
            return new ExecutionOutcome(false, "monthlyGross must be a positive number.");
        }

        if (monthlyGross > MaxEmployeeGross)
        {
            return new ExecutionOutcome(false, $"monthlyGross cannot exceed ${MaxEmployeeGross:N0}.");
        }

        if (monthlyGross > MaxAllowedMonthlyGrossUsd)
        {
            return new ExecutionOutcome(false, $"Salary safety blocked this action: monthlyGross (${monthlyGross:N0}) exceeds the ${MaxAllowedMonthlyGrossUsd:N0}/month Scopilot limit.");
        }

        var created = await hrmsEmployees.CreateEmployeeAsync(
            fullName,
            departmentName,
            roleTitle,
            shiftType,
            monthlyGross,
            ct: ct);

        return new ExecutionOutcome(
            true,
            $"Created HRMS employee {created.FullName} ({created.EmployeeCode}) in {created.DepartmentName}.",
            created,
            created.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["employeeId"] = created.EmployeeId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = created.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdateEmployeeAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawEmployeeId = GetParam(p, "employeeId");
        var rawEmployeeCode = GetParam(p, "employeeCode");
        if (!string.IsNullOrWhiteSpace(rawEmployeeId) && string.IsNullOrWhiteSpace(rawEmployeeCode) &&
            (!int.TryParse(rawEmployeeId, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsedEmpId) || parsedEmpId <= 0))
        {
            return new ExecutionOutcome(false, "employeeId must be a valid positive integer.");
        }

        var existing = await FindEmployeeAsync(rawEmployeeId, rawEmployeeCode, ct);
        if (existing is null)
        {
            return new ExecutionOutcome(false, "HRMS employee not found. Provide a valid employeeCode or employeeId.");
        }

        var monthlyGross = existing.MonthlyGross;
        var rawGross = GetParam(p, "monthlyGross")?.Replace("$", string.Empty).Replace(",", string.Empty).Trim();
        if (!string.IsNullOrWhiteSpace(rawGross))
        {
            if (!decimal.TryParse(rawGross, NumberStyles.Number, CultureInfo.InvariantCulture, out monthlyGross) || monthlyGross <= 0)
            {
                return new ExecutionOutcome(false, "monthlyGross must be a positive number.");
            }

            if (monthlyGross > MaxEmployeeGross)
            {
                return new ExecutionOutcome(false, $"monthlyGross cannot exceed ${MaxEmployeeGross:N0}.");
            }

            if (monthlyGross > existing.MonthlyGross)
            {
                return new ExecutionOutcome(
                    false,
                    $"Salary safety blocked this change: Scopilot cannot increase {existing.FullName}'s salary from ${existing.MonthlyGross:N0} to ${monthlyGross:N0}. Please apply salary increases directly in HRMS.");
            }
        }

        var fullName = GetParam(p, "fullName") ?? existing.FullName;
        if (fullName.Length < MinEmployeeNameLength || fullName.Length > MaxEmployeeNameLength)
        {
            return new ExecutionOutcome(false, $"fullName must be between {MinEmployeeNameLength} and {MaxEmployeeNameLength} characters.");
        }

        var deptName = GetParam(p, "departmentName") ?? existing.DepartmentName;
        if (string.IsNullOrWhiteSpace(deptName) || deptName.Length > MaxDepartmentLength)
        {
            return new ExecutionOutcome(false, $"departmentName is required and must be at most {MaxDepartmentLength} characters.");
        }

        var roleTitle = GetParam(p, "roleTitle") ?? existing.RoleTitle;
        if (roleTitle.Length > MaxRoleTitleLength)
        {
            return new ExecutionOutcome(false, $"roleTitle must be at most {MaxRoleTitleLength} characters.");
        }

        var rawShift = GetParam(p, "shiftType");
        var shiftType = existing.ShiftType;
        if (!string.IsNullOrWhiteSpace(rawShift))
        {
            if (!TryNormalizeStrictShift(rawShift, defaultToDay: false, out shiftType))
            {
                return new ExecutionOutcome(false, "shiftType must be strictly 'Day' or 'Night'.");
            }
        }

        var updated = await hrmsEmployees.UpdateEmployeeAsync(
            existing.EmployeeId,
            fullName,
            deptName,
            roleTitle,
            shiftType,
            monthlyGross,
            ct);

        if (updated is null)
        {
            return new ExecutionOutcome(false, "HRMS employee could not be updated.");
        }

        return new ExecutionOutcome(
            true,
            $"Updated HRMS employee {updated.FullName} ({updated.EmployeeCode}).",
            updated,
            updated.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["employeeId"] = updated.EmployeeId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = updated.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteCreateLeaveAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var empCode = GetParam(p, "empId") ?? GetParam(p, "employeeCode");
        if (string.IsNullOrWhiteSpace(empCode))
        {
            return new ExecutionOutcome(false, "empId (employee code) is required.");
        }

        var employee = await hrmsEmployees.GetEmployeeByCodeAsync(empCode, ct);
        if (employee is null)
        {
            return new ExecutionOutcome(false, $"Employee '{empCode}' not found.");
        }

        var leaveType = CopilotActionCatalog.NormalizeLeaveType(GetParam(p, "type"));
        if (leaveType is null)
        {
            return new ExecutionOutcome(false, "Leave type must be one of Sick, Casual, Earned, Unpaid.");
        }

        if (!TryParseDate(GetParam(p, "from"), out var fromDate) || !TryParseDate(GetParam(p, "to"), out var toDate))
        {
            return new ExecutionOutcome(false, "from and to dates must be valid calendar dates in yyyy-MM-dd format.");
        }

        if (fromDate > toDate)
        {
            return new ExecutionOutcome(false, "from date cannot be after to date.");
        }

        var totalDays = (toDate.DayNumber - fromDate.DayNumber) + 1;
        if (totalDays > MaxLeaveDurationDays)
        {
            return new ExecutionOutcome(false, $"Leave duration cannot exceed {MaxLeaveDurationDays} days (requested {totalDays} days).");
        }

        var reason = GetParam(p, "reason");
        if (string.IsNullOrWhiteSpace(reason))
        {
            return new ExecutionOutcome(false, "Leave reason is required.");
        }

        if (reason.Length > MaxLeaveReasonLength)
        {
            return new ExecutionOutcome(false, $"Leave reason must be at most {MaxLeaveReasonLength} characters (received {reason.Length}).");
        }

        var affectedMonths = EnumeratePayMonths(fromDate, toDate);
        if (await hrmsPayroll.AnyPayrollLockedAsync(affectedMonths, ct))
        {
            return new ExecutionOutcome(false, $"Cannot submit leave request: payroll is locked for one or more months in {fromDate:yyyy-MM-dd} to {toDate:yyyy-MM-dd}.");
        }

        var existingLeaves = await hrmsLeaves.GetLeavesAsync(top: null, ct);
        var overlapping = existingLeaves.FirstOrDefault(l =>
            l.EmployeeId == employee.EmployeeId &&
            !string.Equals(l.Status, "Rejected", StringComparison.OrdinalIgnoreCase) &&
            fromDate <= l.ToDate &&
            toDate >= l.FromDate);
        if (overlapping is not null)
        {
            return new ExecutionOutcome(
                false,
                $"Overlapping leave request #{overlapping.LeaveRequestId} ({overlapping.Status}) already exists for {employee.FullName} from {overlapping.FromDate:yyyy-MM-dd} to {overlapping.ToDate:yyyy-MM-dd}.");
        }

        var created = await hrmsLeaves.CreateLeaveAsync(
            employee.EmployeeId,
            employee.EmployeeCode,
            employee.FullName,
            leaveType,
            fromDate,
            toDate,
            reason,
            ct);

        return new ExecutionOutcome(
            true,
            $"Created {created.LeaveType} leave request #{created.LeaveRequestId} for {created.EmployeeName} ({created.EmployeeCode}).",
            created,
            created.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["leaveRequestId"] = created.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = created.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteDecideLeaveAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var rawId = GetParam(p, "leaveRequestId")?.TrimStart('#');
        if (!int.TryParse(rawId, NumberStyles.Integer, CultureInfo.InvariantCulture, out var leaveRequestId) || leaveRequestId <= 0)
        {
            return new ExecutionOutcome(false, "leaveRequestId must be a valid positive integer.");
        }

        var rawApproved = GetParam(p, "approved");
        if (!bool.TryParse(rawApproved, out var approved))
        {
            return new ExecutionOutcome(false, "approved must be 'true' or 'false'.");
        }

        var allLeaves = await hrmsLeaves.GetLeavesAsync(top: null, ct);
        var existing = allLeaves.FirstOrDefault(l => l.LeaveRequestId == leaveRequestId);
        if (existing is null)
        {
            return new ExecutionOutcome(false, $"Leave request #{leaveRequestId} not found.");
        }

        if (!string.Equals(existing.Status, "Pending", StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(
                false,
                $"Leave request #{leaveRequestId} has already been {existing.Status.ToLowerInvariant()} and cannot be decided again.");
        }

        var affectedMonths = EnumeratePayMonths(existing.FromDate, existing.ToDate);
        if (await hrmsPayroll.AnyPayrollLockedAsync(affectedMonths, ct))
        {
            return new ExecutionOutcome(
                false,
                $"Cannot decide leave request #{leaveRequestId}: payroll is locked for one or more months in {existing.FromDate:yyyy-MM-dd} to {existing.ToDate:yyyy-MM-dd}.");
        }

        var updated = await hrmsLeaves.DecideLeaveAsync(leaveRequestId, approved, ct);
        if (updated is null)
        {
            return new ExecutionOutcome(false, $"Leave request #{leaveRequestId} not found.");
        }

        return new ExecutionOutcome(
            true,
            $"Leave request #{updated.LeaveRequestId} for {updated.EmployeeName} marked {updated.Status}.",
            updated,
            updated.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["leaveRequestId"] = updated.LeaveRequestId.ToString(CultureInfo.InvariantCulture),
                ["employeeCode"] = updated.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpsertAttendanceAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var empCode = GetParam(p, "employeeCode");
        if (string.IsNullOrWhiteSpace(empCode))
        {
            return new ExecutionOutcome(false, "employeeCode is required.");
        }

        if (!TryParseDate(GetParam(p, "date"), out var date))
        {
            return new ExecutionOutcome(false, "date must be a valid calendar date in yyyy-MM-dd format.");
        }

        var todayUtc = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > todayUtc)
        {
            return new ExecutionOutcome(false, $"Cannot record attendance for a future date ({date:yyyy-MM-dd}).");
        }

        if (date.DayOfWeek == DayOfWeek.Sunday)
        {
            return new ExecutionOutcome(false, $"Cannot record attendance on a Sunday ({date:yyyy-MM-dd}).");
        }

        var status = CopilotActionCatalog.NormalizeAttendanceStatus(GetParam(p, "st"));
        if (status is null)
        {
            return new ExecutionOutcome(false, "Attendance status (st) must be one of P, A, H, L, WO, HO.");
        }

        var employee = await hrmsEmployees.GetEmployeeByCodeAsync(empCode, ct);
        if (employee is null)
        {
            return new ExecutionOutcome(false, $"Employee '{empCode}' not found.");
        }

        var payMonth = date.ToString("yyyy-MM", CultureInfo.InvariantCulture);
        if (await hrmsPayroll.IsPayrollLockedAsync(payMonth, ct))
        {
            return new ExecutionOutcome(false, $"Attendance for {payMonth} is locked — unlock payroll first.");
        }

        if (!TryValidateAttendanceTimes(GetParam(p, "inT"), GetParam(p, "out"), out var inTime, out var outTime, out var timeError))
        {
            return new ExecutionOutcome(false, timeError!);
        }

        if (!TryValidateAttendanceHours(GetParam(p, "hrs"), status, out var hoursWorked, out var hrsError))
        {
            return new ExecutionOutcome(false, hrsError!);
        }

        var rawLate = GetParam(p, "late");
        var isLate = false;
        if (!string.IsNullOrWhiteSpace(rawLate) && !bool.TryParse(rawLate, out isLate))
        {
            return new ExecutionOutcome(false, "late must be 'true' or 'false'.");
        }

        var saved = await hrmsAttendance.UpsertAttendanceAsync(
            new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                inTime,
                outTime,
                hoursWorked,
                isLate,
                IsManual: true),
            ct);

        return new ExecutionOutcome(
            true,
            $"Recorded attendance '{saved.Status}' for {saved.EmployeeCode} on {saved.AttendanceDate:yyyy-MM-dd}.",
            saved,
            saved.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["employeeCode"] = saved.EmployeeCode
            });
    }

    private async Task<ExecutionOutcome> ExecuteUpdatePayrollStatusAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var payMonth = GetParam(p, "payMonth");
        if (string.IsNullOrWhiteSpace(payMonth) || !PayMonthRegex().IsMatch(payMonth))
        {
            return new ExecutionOutcome(false, "payMonth must be in YYYY-MM format.");
        }

        var status = CopilotActionCatalog.NormalizePayrollStatus(GetParam(p, "status"));
        if (status is null)
        {
            return new ExecutionOutcome(false, "status must be one of draft, locked, approved, paid.");
        }

        var statuses = await hrmsPayroll.GetPayrollStatusesAsync(ct);
        var currentStatus = statuses.TryGetValue(payMonth, out var existingStatus) && !string.IsNullOrWhiteSpace(existingStatus)
            ? existingStatus.Trim().ToLowerInvariant()
            : "draft";

        if (!IsPayrollTransitionValid(currentStatus, status))
        {
            return new ExecutionOutcome(
                false,
                $"Invalid payroll transition for {payMonth}: cannot move from '{currentStatus}' to '{status}'. Allowed order is draft -> locked -> approved -> paid (unlock only from locked/approved to draft).");
        }

        var currentUtcMonth = DateTime.UtcNow.ToString("yyyy-MM", CultureInfo.InvariantCulture);
        if (string.Equals(status, "locked", StringComparison.Ordinal) &&
            string.CompareOrdinal(payMonth, currentUtcMonth) >= 0)
        {
            return new ExecutionOutcome(
                false,
                $"Cannot lock payroll for {payMonth}: current and future open months (on or after {currentUtcMonth}) cannot be locked yet.");
        }

        var updated = await hrmsPayroll.UpsertPayrollStatusAsync(payMonth, status, ct);
        return new ExecutionOutcome(
            true,
            $"Payroll for {updated.PayMonth} updated to '{updated.Status}'.",
            updated,
            updated.PayMonth);
    }

    private async Task<ExecutionOutcome> ExecuteBulkRegisterPatientsAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var itemsJson = GetParam(p, "itemsJson");
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return new ExecutionOutcome(false, "itemsJson is required (JSON array of patient objects).");
        }

        List<Dictionary<string, JsonElement>>? rawItems;
        try
        {
            rawItems = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(itemsJson);
        }
        catch (Exception)
        {
            return new ExecutionOutcome(false, "itemsJson must be a valid JSON array.");
        }

        if (rawItems is null || rawItems.Count == 0)
        {
            return new ExecutionOutcome(false, "itemsJson must contain at least one patient.");
        }

        if (rawItems.Count > MaxBulkPatients)
        {
            return new ExecutionOutcome(false, $"Bulk registration is limited to {MaxBulkPatients} patients per request.");
        }

        var created = new List<object>();
        var errors = new List<string>();
        string? firstPatientId = null;
        string? firstMrn = null;

        for (var i = 0; i < rawItems.Count; i++)
        {
            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var kvp in rawItems[i])
            {
                var strVal = kvp.Value.ValueKind == JsonValueKind.String
                    ? kvp.Value.GetString()
                    : kvp.Value.ToString();
                if (!string.IsNullOrWhiteSpace(strVal))
                {
                    dict[kvp.Key.Trim()] = strVal.Trim();
                }
            }

            try
            {
                var res = await ExecuteRegisterPatientAsync(dict, ct);
                if (res.Success)
                {
                    created.Add(new
                    {
                        index = i + 1,
                        mrn = res.ResolvedTargetId,
                        patientId = res.Outputs?.GetValueOrDefault("patientId"),
                        message = res.Message
                    });
                    firstPatientId ??= res.Outputs?.GetValueOrDefault("patientId");
                    firstMrn ??= res.ResolvedTargetId;
                }
                else
                {
                    errors.Add($"Row {i + 1}: {res.Message}");
                }
            }
            catch (ValidationException vex)
            {
                errors.Add($"Row {i + 1}: {string.Join("; ", vex.Errors.SelectMany(e => e.Value).Distinct())}");
            }
        }

        if (created.Count == 0)
        {
            return new ExecutionOutcome(false, $"No patients registered. {string.Join(" | ", errors.Take(5))}");
        }

        var outputs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["createdCount"] = created.Count.ToString(CultureInfo.InvariantCulture)
        };
        if (!string.IsNullOrWhiteSpace(firstPatientId)) outputs["patientId"] = firstPatientId;
        if (!string.IsNullOrWhiteSpace(firstMrn)) outputs["mrn"] = firstMrn;

        var msg = errors.Count == 0
            ? $"Registered {created.Count} patient(s)."
            : $"Registered {created.Count} of {rawItems.Count} patient(s); {errors.Count} failed ({string.Join(" | ", errors.Take(3))}).";

        return new ExecutionOutcome(true, msg, new { createdCount = created.Count, failedCount = errors.Count, created, errors }, firstMrn, outputs);
    }

    private async Task<ExecutionOutcome> ExecuteBulkCreateEmployeesAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var itemsJson = GetParam(p, "itemsJson");
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return new ExecutionOutcome(false, "itemsJson is required (JSON array of employee objects).");
        }

        List<Dictionary<string, JsonElement>>? rawItems;
        try
        {
            rawItems = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(itemsJson);
        }
        catch (Exception)
        {
            return new ExecutionOutcome(false, "itemsJson must be a valid JSON array.");
        }

        if (rawItems is null || rawItems.Count == 0)
        {
            return new ExecutionOutcome(false, "itemsJson must contain at least one employee.");
        }

        if (rawItems.Count > MaxBulkEmployees)
        {
            return new ExecutionOutcome(false, $"Bulk employee creation is limited to {MaxBulkEmployees} staff per request.");
        }

        var writeItems = new List<HrmsEmployeeWriteItem>(rawItems.Count);
        var errors = new List<string>();
        for (var i = 0; i < rawItems.Count; i++)
        {
            var row = rawItems[i];
            var fullName = ReadJsonString(row, "fullName") ?? ReadJsonString(row, "name");
            var dept = ReadJsonString(row, "departmentName") ?? ReadJsonString(row, "dept") ?? "Admin";
            var roleTitle = ReadJsonString(row, "roleTitle") ?? ReadJsonString(row, "role") ?? "Staff";
            var rawShift = ReadJsonString(row, "shiftType") ?? ReadJsonString(row, "shift");
            var rawGross = (ReadJsonString(row, "monthlyGross") ?? ReadJsonString(row, "gross"))
                ?.Replace("$", string.Empty).Replace(",", string.Empty).Trim();

            if (string.IsNullOrWhiteSpace(fullName) || fullName.Length < MinEmployeeNameLength || fullName.Length > MaxEmployeeNameLength)
            {
                errors.Add($"Row {i + 1}: fullName must be {MinEmployeeNameLength}..{MaxEmployeeNameLength} characters.");
                continue;
            }

            if (string.IsNullOrWhiteSpace(dept) || dept.Length > MaxDepartmentLength)
            {
                errors.Add($"Row {i + 1}: departmentName must be non-empty and at most {MaxDepartmentLength} characters.");
                continue;
            }

            if (roleTitle.Length > MaxRoleTitleLength)
            {
                errors.Add($"Row {i + 1}: roleTitle must be at most {MaxRoleTitleLength} characters.");
                continue;
            }

            if (!TryNormalizeStrictShift(rawShift, defaultToDay: true, out var shift))
            {
                errors.Add($"Row {i + 1}: shiftType must be strictly 'Day' or 'Night'.");
                continue;
            }

            if (!decimal.TryParse(rawGross, NumberStyles.Number, CultureInfo.InvariantCulture, out var gross) || gross <= 0)
            {
                errors.Add($"Row {i + 1}: monthlyGross must be a positive number.");
                continue;
            }

            if (gross > MaxEmployeeGross)
            {
                errors.Add($"Row {i + 1}: monthlyGross cannot exceed ${MaxEmployeeGross:N0}.");
                continue;
            }

            if (gross > MaxAllowedMonthlyGrossUsd)
            {
                errors.Add($"Row {i + 1}: monthlyGross (${gross:N0}) exceeds the ${MaxAllowedMonthlyGrossUsd:N0}/month Scopilot limit.");
                continue;
            }

            writeItems.Add(new HrmsEmployeeWriteItem(fullName, dept, roleTitle, shift, gross));
        }

        if (errors.Count > 0)
        {
            return new ExecutionOutcome(
                false,
                $"Bulk employee validation failed for {errors.Count} row(s): {string.Join(" | ", errors.Take(5))}");
        }

        if (writeItems.Count == 0)
        {
            return new ExecutionOutcome(false, "No valid employee entries found (fullName and positive monthlyGross required).");
        }

        var created = await hrmsEmployees.BulkCreateEmployeesAsync(writeItems, ct);
        var first = created.FirstOrDefault();
        var outputs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["createdCount"] = created.Count.ToString(CultureInfo.InvariantCulture)
        };
        if (first is not null)
        {
            outputs["employeeId"] = first.EmployeeId.ToString(CultureInfo.InvariantCulture);
            outputs["employeeCode"] = first.EmployeeCode;
        }

        return new ExecutionOutcome(
            true,
            $"Created {created.Count} HRMS employee(s).",
            created,
            first?.EmployeeCode,
            outputs);
    }

    private async Task<ExecutionOutcome> ExecuteBulkUpsertAttendanceAsync(
        IReadOnlyDictionary<string, string> p,
        CancellationToken ct)
    {
        var itemsJson = GetParam(p, "itemsJson");
        if (string.IsNullOrWhiteSpace(itemsJson))
        {
            return new ExecutionOutcome(false, "itemsJson is required (JSON array of attendance objects).");
        }

        List<Dictionary<string, JsonElement>>? rawItems;
        try
        {
            rawItems = JsonSerializer.Deserialize<List<Dictionary<string, JsonElement>>>(itemsJson);
        }
        catch (Exception)
        {
            return new ExecutionOutcome(false, "itemsJson must be a valid JSON array.");
        }

        if (rawItems is null || rawItems.Count == 0)
        {
            return new ExecutionOutcome(false, "itemsJson must contain at least one attendance entry.");
        }

        if (rawItems.Count > MaxBulkAttendance)
        {
            return new ExecutionOutcome(false, $"Bulk attendance is limited to {MaxBulkAttendance} rows per request.");
        }

        var requestedCodes = rawItems
            .Select(r => ReadJsonString(r, "employeeCode"))
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c!.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var empList = await hrmsEmployees.GetEmployeesByCodesAsync(requestedCodes, ct);
        var empByCode = empList.ToDictionary(e => e.EmployeeCode, StringComparer.OrdinalIgnoreCase);

        var validated = new List<HrmsAttendanceWriteItem>(rawItems.Count);
        var errors = new List<string>();
        var todayUtc = DateOnly.FromDateTime(DateTime.UtcNow);

        for (var i = 0; i < rawItems.Count; i++)
        {
            var row = rawItems[i];
            var empCode = ReadJsonString(row, "employeeCode");
            var rawDate = ReadJsonString(row, "date");
            var rawSt = ReadJsonString(row, "st") ?? ReadJsonString(row, "status");
            var status = CopilotActionCatalog.NormalizeAttendanceStatus(rawSt);

            if (string.IsNullOrWhiteSpace(empCode) || !empByCode.TryGetValue(empCode.Trim(), out var employee))
            {
                errors.Add($"Row {i + 1}: employee '{empCode ?? "missing"}' not found.");
                continue;
            }

            if (!TryParseDate(rawDate, out var date))
            {
                errors.Add($"Row {i + 1}: date must be a valid calendar date in yyyy-MM-dd format.");
                continue;
            }

            if (date > todayUtc)
            {
                errors.Add($"Row {i + 1}: future date ({date:yyyy-MM-dd}) is not allowed.");
                continue;
            }

            if (date.DayOfWeek == DayOfWeek.Sunday)
            {
                errors.Add($"Row {i + 1}: Sunday ({date:yyyy-MM-dd}) attendance is not allowed.");
                continue;
            }

            if (status is null)
            {
                errors.Add($"Row {i + 1}: status must be one of P, A, H, L, WO, HO.");
                continue;
            }

            if (!TryValidateAttendanceTimes(ReadJsonString(row, "inT"), ReadJsonString(row, "out"), out var inTime, out var outTime, out var timeError))
            {
                errors.Add($"Row {i + 1}: {timeError}");
                continue;
            }

            if (!TryValidateAttendanceHours(ReadJsonString(row, "hrs"), status, out var hoursWorked, out var hrsError))
            {
                errors.Add($"Row {i + 1}: {hrsError}");
                continue;
            }

            var rawLate = ReadJsonString(row, "late");
            var isLate = false;
            if (!string.IsNullOrWhiteSpace(rawLate) && !bool.TryParse(rawLate, out isLate))
            {
                errors.Add($"Row {i + 1}: late must be 'true' or 'false'.");
                continue;
            }

            validated.Add(new HrmsAttendanceWriteItem(
                employee.EmployeeId,
                employee.EmployeeCode,
                date,
                status,
                inTime,
                outTime,
                hoursWorked,
                isLate,
                IsManual: true));
        }

        if (errors.Count > 0)
        {
            return new ExecutionOutcome(
                false,
                $"Bulk attendance validation failed for {errors.Count} row(s): {string.Join(" | ", errors.Take(5))}");
        }

        if (validated.Count == 0)
        {
            return new ExecutionOutcome(false, "No valid attendance rows found (valid employeeCode, date, and st required).");
        }

        var payMonths = validated
            .Select(v => v.AttendanceDate.ToString("yyyy-MM", CultureInfo.InvariantCulture))
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (await hrmsPayroll.AnyPayrollLockedAsync(payMonths, ct))
        {
            return new ExecutionOutcome(false, "Attendance is locked for one or more target months — unlock payroll first.");
        }

        var saved = await hrmsAttendance.BulkUpsertAttendanceAsync(validated, ct);
        return new ExecutionOutcome(
            true,
            $"Updated {saved.Count} attendance record(s).",
            saved,
            saved.FirstOrDefault()?.EmployeeCode,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["updatedCount"] = saved.Count.ToString(CultureInfo.InvariantCulture)
            });
    }

    private async Task<ExecutionOutcome> ExecuteRegisterUserAsync(
        IReadOnlyDictionary<string, string> p,
        string actualRole,
        string? clientIp,
        CancellationToken ct)
    {
        if (!string.Equals(actualRole, UserRoles.Admin, StringComparison.OrdinalIgnoreCase))
        {
            return new ExecutionOutcome(false, "Only Administrators can register new user accounts.");
        }

        var fullName = GetParam(p, "fullName");
        var email = GetParam(p, "email");
        var password = GetParam(p, "password");
        var role = CopilotActionCatalog.NormalizeUserRole(GetParam(p, "role"));
        var department = GetParam(p, "department");

        if (string.IsNullOrWhiteSpace(fullName) || string.IsNullOrWhiteSpace(email))
        {
            return new ExecutionOutcome(false, "fullName and email are required.");
        }

        if (fullName.Length < 2 || fullName.Length > 150)
        {
            return new ExecutionOutcome(false, "fullName must be between 2 and 150 characters.");
        }

        if (email.Length > 256)
        {
            return new ExecutionOutcome(false, "email must be at most 256 characters.");
        }

        if (string.IsNullOrWhiteSpace(password) || password.Length < 8)
        {
            return new ExecutionOutcome(false, "password must be at least 8 characters.");
        }

        if (role is null || !UserRoles.All.Contains(role))
        {
            return new ExecutionOutcome(false, "role must be one of: Admin, Doctor, FrontDesk, Patient.");
        }

        var result = await sender.Send(new RegisterUserCommand(
            FullName: fullName,
            Email: email,
            Password: password,
            Role: role,
            Department: department,
            ClientIp: clientIp), ct);

        if (result.IsFailure)
        {
            return new ExecutionOutcome(false, result.Error?.Message ?? "Failed to register user account.");
        }

        // Security: never expose accessToken, refreshToken, or password in ResultData / Audit!
        var u = result.Value.Response.User;
        var safeUser = new
        {
            userId = u.UserId,
            fullName = u.FullName,
            email = u.Email,
            role = u.Role,
            department = u.Department,
            createdAt = CopilotBulkExportService.AsUtc(u.CreatedAt)
        };

        return new ExecutionOutcome(
            true,
            $"Registered {u.Role} account for {u.FullName} ({u.Email}).",
            safeUser,
            u.Email,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["userId"] = u.UserId.ToString(),
                ["email"] = u.Email
            });
    }

    private Task<ExecutionOutcome> ExecutePrepareBulkExportAsync(
        IReadOnlyDictionary<string, string> p,
        string actualRole,
        string effectiveRole)
    {
        var dataset = GetParam(p, "dataset")?.ToLowerInvariant();
        var format = CopilotBulkExportService.NormalizeBulkExportFormat(GetParam(p, "format"));

        if (!CopilotActionCatalog.IsBulkDatasetAllowed(dataset, actualRole) ||
            !CopilotActionCatalog.IsBulkDatasetAllowed(dataset, effectiveRole))
        {
            return Task.FromResult(new ExecutionOutcome(
                false,
                $"Dataset '{dataset}' is not permitted for role '{actualRole}'."));
        }

        return Task.FromResult(new ExecutionOutcome(
            true,
            $"Ready to download full '{dataset}' dataset as {format.ToUpperInvariant()}.",
            new { dataset, format, downloadUrl = "/api/ai/copilot/export-bulk" },
            dataset,
            new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["dataset"] = dataset!,
                ["format"] = format
            }));
    }

    private async Task<Patient?> FindPatientAsync(string? patientIdRaw, string? mrnRaw, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(patientIdRaw) && Guid.TryParse(patientIdRaw, out var patientId))
        {
            return await readDb.Patients.FirstOrDefaultAsync(p => p.PatientId == patientId && p.IsActive, ct);
        }

        if (!string.IsNullOrWhiteSpace(mrnRaw))
        {
            var mrn = mrnRaw.Trim();
            return await readDb.Patients.FirstOrDefaultAsync(p => p.MRN == mrn && p.IsActive, ct);
        }

        return null;
    }

    private async Task<PreAuthorization?> FindPreAuthAsync(string? preAuthIdRaw, string? refRaw, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(preAuthIdRaw) && Guid.TryParse(preAuthIdRaw, out var preAuthId))
        {
            return await readDb.PreAuthorizations.FirstOrDefaultAsync(pa => pa.PreAuthId == preAuthId, ct);
        }

        if (!string.IsNullOrWhiteSpace(refRaw))
        {
            var reference = refRaw.Trim();
            return await readDb.PreAuthorizations.FirstOrDefaultAsync(pa => pa.ReferenceNumber == reference, ct);
        }

        return null;
    }

    private async Task<HrmsEmployeeDto?> FindEmployeeAsync(string? employeeIdRaw, string? employeeCodeRaw, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(employeeCodeRaw))
        {
            return await hrmsEmployees.GetEmployeeByCodeAsync(employeeCodeRaw.Trim(), ct);
        }

        if (!string.IsNullOrWhiteSpace(employeeIdRaw) && int.TryParse(employeeIdRaw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var employeeId))
        {
            return await hrmsEmployees.GetEmployeeByIdAsync(employeeId, ct);
        }

        return null;
    }

    private static string? ReadJsonString(IReadOnlyDictionary<string, JsonElement> dict, string key)
    {
        foreach (var kvp in dict)
        {
            if (string.Equals(kvp.Key, key, StringComparison.OrdinalIgnoreCase))
            {
                return kvp.Value.ValueKind switch
                {
                    JsonValueKind.String => kvp.Value.GetString()?.Trim(),
                    JsonValueKind.Null or JsonValueKind.Undefined => null,
                    _ => kvp.Value.ToString().Trim()
                };
            }
        }
        return null;
    }

    private static string? GetParam(IReadOnlyDictionary<string, string> p, string key) =>
        p.TryGetValue(key, out var val) && !string.IsNullOrWhiteSpace(val) ? val.Trim() : null;

    private static bool TryParseDate(string? value, out DateOnly date) =>
        DateOnly.TryParseExact(
            value?.Trim(),
            "yyyy-MM-dd",
            CultureInfo.InvariantCulture,
            DateTimeStyles.None,
            out date);

    private static bool TryNormalizeStrictShift(string? raw, bool defaultToDay, out string normalized)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            normalized = "Day";
            return defaultToDay;
        }

        var trimmed = raw.Trim();
        if (string.Equals(trimmed, "Day", StringComparison.OrdinalIgnoreCase))
        {
            normalized = "Day";
            return true;
        }

        if (string.Equals(trimmed, "Night", StringComparison.OrdinalIgnoreCase))
        {
            normalized = "Night";
            return true;
        }

        normalized = string.Empty;
        return false;
    }

    private static bool TryValidateAttendanceTimes(
        string? rawIn,
        string? rawOut,
        out TimeOnly? inTime,
        out TimeOnly? outTime,
        out string? error)
    {
        inTime = null;
        outTime = null;
        error = null;

        if (!string.IsNullOrWhiteSpace(rawIn))
        {
            if (!TryParseStrictHours(rawIn, out var parsedIn))
            {
                error = "inT (clock-in time) must be a number in [0, 24).";
                return false;
            }
            inTime = parsedIn;
        }

        if (!string.IsNullOrWhiteSpace(rawOut))
        {
            if (!TryParseStrictHours(rawOut, out var parsedOut))
            {
                error = "out (clock-out time) must be a number in [0, 24).";
                return false;
            }
            outTime = parsedOut;
        }

        if (inTime.HasValue && outTime.HasValue && outTime.Value < inTime.Value)
        {
            error = "out (clock-out time) cannot be earlier than inT (clock-in time).";
            return false;
        }

        return true;
    }

    private static bool TryValidateAttendanceHours(
        string? rawHrs,
        string status,
        out decimal hoursWorked,
        out string? error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(rawHrs))
        {
            hoursWorked = status switch { "P" => 9m, "H" => 4.5m, _ => 0m };
            return true;
        }

        if (!decimal.TryParse(rawHrs.Trim(), NumberStyles.Number, CultureInfo.InvariantCulture, out var parsedHrs) ||
            parsedHrs < 0m || parsedHrs > 24m)
        {
            hoursWorked = 0m;
            error = "hrs (hours worked) must be a number between 0 and 24.";
            return false;
        }

        hoursWorked = Math.Round(parsedHrs, 2);
        return true;
    }

    private static bool TryParseStrictHours(string raw, out TimeOnly time)
    {
        time = default;
        if (!decimal.TryParse(raw.Trim(), NumberStyles.Number, CultureInfo.InvariantCulture, out var hours) ||
            hours < 0m || hours >= 24m)
        {
            return false;
        }

        var totalMinutes = (int)Math.Round(hours * 60m, MidpointRounding.AwayFromZero);
        if (totalMinutes < 0 || totalMinutes >= 24 * 60)
        {
            return false;
        }

        time = TimeOnly.FromTimeSpan(TimeSpan.FromMinutes(totalMinutes));
        return true;
    }

    private static bool IsPayrollTransitionValid(string currentStatus, string nextStatus)
    {
        if (string.Equals(currentStatus, nextStatus, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return (currentStatus.ToLowerInvariant(), nextStatus.ToLowerInvariant()) switch
        {
            ("draft", "locked") => true,
            ("locked", "approved") => true,
            ("locked", "draft") => true,
            ("approved", "paid") => true,
            ("approved", "draft") => true,
            _ => false
        };
    }

    private static List<string> EnumeratePayMonths(DateOnly fromDate, DateOnly toDate)
    {
        var months = new List<string>();
        var cursor = new DateOnly(fromDate.Year, fromDate.Month, 1);
        var end = new DateOnly(toDate.Year, toDate.Month, 1);
        while (cursor <= end)
        {
            months.Add(cursor.ToString("yyyy-MM", CultureInfo.InvariantCulture));
            cursor = cursor.AddMonths(1);
        }
        return months;
    }

    [GeneratedRegex(@"^\d{4}-(0[1-9]|1[0-2])$")]
    private static partial Regex PayMonthRegex();
}

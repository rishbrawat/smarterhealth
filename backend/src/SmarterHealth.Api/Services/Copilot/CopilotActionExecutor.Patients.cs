using SmarterHealth.Api.Services;
using SmarterHealth.Application.Features.Patients;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services.Copilot;

public sealed partial class CopilotActionExecutor
{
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
}

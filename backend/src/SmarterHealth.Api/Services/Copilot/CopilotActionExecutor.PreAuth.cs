using SmarterHealth.Api.Services;
using SmarterHealth.Application.Features.PreAuthorizations;
using SmarterHealth.Domain.Enums;

namespace SmarterHealth.Api.Services.Copilot;

public sealed partial class CopilotActionExecutor
{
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
            var parsedCost = ParseCurrencyAmount(rawCost);
            if (parsedCost is null || parsedCost.Value < 0)
            {
                return new ExecutionOutcome(false, "estimatedCost must be a non-negative number.");
            }
            if (parsedCost.Value > MaxPreAuthEstimatedCost)
            {
                return new ExecutionOutcome(false, $"estimatedCost cannot exceed ₹{MaxPreAuthEstimatedCost:N0}.");
            }
            estimatedCost = parsedCost.Value;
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
}

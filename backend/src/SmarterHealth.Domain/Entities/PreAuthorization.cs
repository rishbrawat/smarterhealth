using SmarterHealth.Domain.Common;
using SmarterHealth.Domain.Enums;
using SmarterHealth.Domain.Events;

namespace SmarterHealth.Domain.Entities;

/// <summary>
/// Aggregate root representing an insurance pre-authorization request and payer determination record.
/// </summary>
public sealed class PreAuthorization : AggregateRoot
{
    /// <summary>Gets the unique identifier of the pre-authorization request.</summary>
    public Guid PreAuthId { get; private set; }

    /// <summary>Gets the sequential reference number assigned to the request.</summary>
    public string ReferenceNumber { get; private set; } = string.Empty;

    /// <summary>Gets the linked patient identifier.</summary>
    public Guid PatientId { get; private set; }

    /// <summary>Gets the linked patient navigation entity.</summary>
    public Patient Patient { get; private set; } = null!;

    /// <summary>Gets the target insurance payer name.</summary>
    public string InsuranceProvider { get; private set; } = string.Empty;

    /// <summary>Gets the member policy identifier.</summary>
    public string PolicyNumber { get; private set; } = string.Empty;

    /// <summary>Gets the optional insurance group number.</summary>
    public string? GroupNumber { get; private set; }

    /// <summary>Gets the ordering physician's name.</summary>
    public string RequestingPhysician { get; private set; } = string.Empty;

    /// <summary>Gets the intended rendering facility name.</summary>
    public string FacilityName { get; private set; } = string.Empty;

    /// <summary>Gets the uppercase ICD-10 diagnosis code.</summary>
    public string DiagnosisCode { get; private set; } = string.Empty;

    /// <summary>Gets the clinical diagnosis description.</summary>
    public string DiagnosisDescription { get; private set; } = string.Empty;

    /// <summary>Gets the uppercase CPT or HCPCS procedure code.</summary>
    public string ProcedureCode { get; private set; } = string.Empty;

    /// <summary>Gets the requested procedure description.</summary>
    public string ProcedureDescription { get; private set; } = string.Empty;

    /// <summary>Gets the scheduled or requested service date.</summary>
    public DateOnly RequestedServiceDate { get; private set; }

    /// <summary>Gets the clinical urgency classification.</summary>
    public string UrgencyLevel { get; private set; } = UrgencyLevels.Routine;

    /// <summary>Gets the optional estimated service cost in USD.</summary>
    public decimal? EstimatedCost { get; private set; }

    /// <summary>Gets the clinical justification and medical necessity narrative.</summary>
    public string ClinicalJustification { get; private set; } = string.Empty;

    /// <summary>Gets the current payer determination status.</summary>
    public string Status { get; private set; } = PreAuthStatuses.Submitted;

    /// <summary>Gets the payer-issued authorization code when approved.</summary>
    public string? PayerAuthorizationCode { get; private set; }

    /// <summary>Gets optional reviewer or payer determination notes.</summary>
    public string? ReviewerNotes { get; private set; }

    /// <summary>Gets the identifier of the staff member who submitted the request.</summary>
    public Guid SubmittedByUserId { get; private set; }

    /// <summary>Gets the navigation reference to the staff member who submitted the request.</summary>
    public User? SubmittedBy { get; private set; }

    /// <summary>Gets the UTC creation timestamp.</summary>
    public DateTime CreatedAt { get; private set; }

    /// <summary>Gets the UTC last-modified timestamp.</summary>
    public DateTime UpdatedAt { get; private set; }

    private PreAuthorization() { }

    /// <summary>
    /// Creates a newly submitted pre-authorization aggregate and raises <see cref="PreAuthorizationSubmittedDomainEvent"/>.
    /// </summary>
    public static PreAuthorization Submit(
        string referenceNumber,
        Guid patientId,
        string insuranceProvider,
        string policyNumber,
        string? groupNumber,
        string requestingPhysician,
        string facilityName,
        string diagnosisCode,
        string diagnosisDescription,
        string procedureCode,
        string procedureDescription,
        DateOnly requestedServiceDate,
        string urgencyLevel,
        decimal? estimatedCost,
        string clinicalJustification,
        Guid submittedByUserId)
    {
        var now = DateTime.UtcNow;
        var entity = new PreAuthorization
        {
            PreAuthId = Guid.NewGuid(),
            ReferenceNumber = referenceNumber,
            PatientId = patientId,
            InsuranceProvider = insuranceProvider.Trim(),
            PolicyNumber = policyNumber.Trim(),
            GroupNumber = string.IsNullOrWhiteSpace(groupNumber) ? null : groupNumber.Trim(),
            RequestingPhysician = requestingPhysician.Trim(),
            FacilityName = facilityName.Trim(),
            DiagnosisCode = diagnosisCode.Trim().ToUpperInvariant(),
            DiagnosisDescription = diagnosisDescription.Trim(),
            ProcedureCode = procedureCode.Trim().ToUpperInvariant(),
            ProcedureDescription = procedureDescription.Trim(),
            RequestedServiceDate = requestedServiceDate,
            UrgencyLevel = urgencyLevel,
            EstimatedCost = estimatedCost,
            ClinicalJustification = clinicalJustification.Trim(),
            Status = PreAuthStatuses.Submitted,
            SubmittedByUserId = submittedByUserId,
            CreatedAt = now,
            UpdatedAt = now
        };

        entity.RaiseDomainEvent(new PreAuthorizationSubmittedDomainEvent(
            Guid.NewGuid(), now, entity.PreAuthId, entity.ReferenceNumber, entity.PatientId, entity.ProcedureCode, submittedByUserId));

        return entity;
    }

    /// <summary>
    /// Records a payer determination or review update and raises <see cref="PreAuthorizationStatusChangedDomainEvent"/>.
    /// </summary>
    public void UpdateDecision(string status, string? payerAuthorizationCode, string? reviewerNotes, Guid updatedByUserId)
    {
        Status = status;
        PayerAuthorizationCode = string.IsNullOrWhiteSpace(payerAuthorizationCode) ? null : payerAuthorizationCode.Trim();
        ReviewerNotes = string.IsNullOrWhiteSpace(reviewerNotes) ? null : reviewerNotes.Trim();
        UpdatedAt = DateTime.UtcNow;

        RaiseDomainEvent(new PreAuthorizationStatusChangedDomainEvent(
            Guid.NewGuid(), UpdatedAt, PreAuthId, ReferenceNumber, Status, updatedByUserId));
    }
}

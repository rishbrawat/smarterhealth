using SmarterHealth.Domain.Entities;

namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Projection of an insurance pre-authorization request enriched with patient MRN and display name.
/// </summary>
public sealed record PreAuthorizationDto(
    Guid PreAuthId,
    string ReferenceNumber,
    Guid PatientId,
    string PatientMRN,
    string PatientName,
    string InsuranceProvider,
    string PolicyNumber,
    string? GroupNumber,
    string RequestingPhysician,
    string FacilityName,
    string DiagnosisCode,
    string DiagnosisDescription,
    string ProcedureCode,
    string ProcedureDescription,
    string RequestedServiceDate,
    string UrgencyLevel,
    decimal? EstimatedCost,
    string ClinicalJustification,
    string Status,
    string? PayerAuthorizationCode,
    string? ReviewerNotes,
    DateTime CreatedAt,
    DateTime UpdatedAt
)
{
    /// <summary>Maps a domain <see cref="PreAuthorization"/> aggregate into a <see cref="PreAuthorizationDto"/>.</summary>
    public static PreAuthorizationDto FromEntity(PreAuthorization pa, string patientMrn, string patientName) => new(
        pa.PreAuthId,
        pa.ReferenceNumber,
        pa.PatientId,
        patientMrn,
        patientName,
        pa.InsuranceProvider,
        pa.PolicyNumber,
        pa.GroupNumber,
        pa.RequestingPhysician,
        pa.FacilityName,
        pa.DiagnosisCode,
        pa.DiagnosisDescription,
        pa.ProcedureCode,
        pa.ProcedureDescription,
        pa.RequestedServiceDate.ToString("yyyy-MM-dd"),
        pa.UrgencyLevel,
        pa.EstimatedCost,
        pa.ClinicalJustification,
        pa.Status,
        pa.PayerAuthorizationCode,
        pa.ReviewerNotes,
        pa.CreatedAt,
        pa.UpdatedAt
    );
}

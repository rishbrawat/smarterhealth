using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Abstractions;

/// <summary>
/// Extracts structured patient demographic fields from clinical intake notes or uploaded documents via server-side AI.
/// </summary>
public interface IAiPatientIntakeService
{
    /// <summary>Processes intake notes and/or a base64-encoded clinical document into structured demographic fields.</summary>
    Task<AiExtractPatientResponseDto> ExtractAsync(
        string? intakeNotes,
        string? documentBase64,
        string? documentMimeType,
        CancellationToken ct = default);
}

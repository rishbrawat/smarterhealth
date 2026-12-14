using MediatR;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Command to extract patient demographics from unstructured clinical intake notes or an uploaded document using AI.
/// </summary>
public sealed record ExtractPatientAiCommand(
    string? IntakeNotes,
    string? DocumentBase64,
    string? DocumentMimeType
) : IRequest<Result<AiExtractPatientResponseDto>>;

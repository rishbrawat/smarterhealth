using MediatR;
using SmarterHealth.Application.Abstractions;
using SmarterHealth.Application.Common.DTOs;
using SmarterHealth.Domain.Common;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Handles <see cref="ExtractPatientAiCommand"/> by delegating to <see cref="IAiPatientIntakeService"/>.
/// </summary>
public sealed class ExtractPatientAiCommandHandler(IAiPatientIntakeService aiService)
    : IRequestHandler<ExtractPatientAiCommand, Result<AiExtractPatientResponseDto>>
{
    /// <inheritdoc />
    public async Task<Result<AiExtractPatientResponseDto>> Handle(ExtractPatientAiCommand request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.IntakeNotes) && string.IsNullOrWhiteSpace(request.DocumentBase64))
        {
            return Result<AiExtractPatientResponseDto>.Failure(
                DomainError.Validation("AiIntake.EmptyInput", "Provide clinical intake notes or attach an intake document."));
        }

        try
        {
            var extracted = await aiService.ExtractAsync(
                request.IntakeNotes, request.DocumentBase64, request.DocumentMimeType, ct);
            return Result<AiExtractPatientResponseDto>.Success(extracted);
        }
        catch (ArgumentException ex)
        {
            // Caller supplied an unsupported document type or malformed request payload.
            return Result<AiExtractPatientResponseDto>.Failure(
                DomainError.Validation("AiIntake.InvalidRequest", ex.Message));
        }
        catch (InvalidOperationException ex)
        {
            // Provider-side failure (missing API key, blocked or malformed AI response).
            return Result<AiExtractPatientResponseDto>.Failure(
                DomainError.Failure("AiIntake.ProviderError", ex.Message));
        }
        catch (HttpRequestException)
        {
            return Result<AiExtractPatientResponseDto>.Failure(
                DomainError.Failure("AiIntake.Unavailable", "The AI extraction service is currently unavailable. Please try again shortly."));
        }

        catch (TaskCanceledException)
        {
            return Result<AiExtractPatientResponseDto>.Failure(
                DomainError.Failure("AiIntake.Timeout", "The AI extraction request timed out. Please try again shortly."));
        }
    }
}

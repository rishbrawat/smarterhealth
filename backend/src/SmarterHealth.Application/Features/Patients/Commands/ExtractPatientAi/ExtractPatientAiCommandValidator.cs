using FluentValidation;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Validates <see cref="ExtractPatientAiCommand"/> inputs before invoking the AI patient intake extractor.
/// </summary>
public sealed class ExtractPatientAiCommandValidator : AbstractValidator<ExtractPatientAiCommand>
{
    private const int MaxIntakeNotesLength = 20_000;
    private const int MaxDocumentBase64Length = 14_000_000;

    private static readonly HashSet<string> AllowedMimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf"
    };

    /// <summary>Initializes validation rules for AI patient extraction requests.</summary>
    public ExtractPatientAiCommandValidator()
    {
        RuleFor(x => x)
            .Must(x => !string.IsNullOrWhiteSpace(x.IntakeNotes) || !string.IsNullOrWhiteSpace(x.DocumentBase64))
            .WithMessage("Either IntakeNotes or DocumentBase64 must be provided.");

        RuleFor(x => x.IntakeNotes)
            .MaximumLength(MaxIntakeNotesLength)
            .WithMessage($"IntakeNotes must not exceed {MaxIntakeNotesLength:N0} characters.")
            .When(x => x.IntakeNotes is not null);

        RuleFor(x => x.DocumentBase64)
            .MaximumLength(MaxDocumentBase64Length)
            .WithMessage($"DocumentBase64 must not exceed {MaxDocumentBase64Length:N0} characters.")
            .When(x => !string.IsNullOrWhiteSpace(x.DocumentBase64));

        RuleFor(x => x.DocumentMimeType)
            .NotEmpty()
            .WithMessage("DocumentMimeType is required when DocumentBase64 is provided.")
            .Must(mime => mime is not null && AllowedMimeTypes.Contains(mime.Trim()))
            .WithMessage("DocumentMimeType must be one of: image/jpeg, image/png, image/webp, application/pdf.")
            .When(x => !string.IsNullOrWhiteSpace(x.DocumentBase64));
    }
}

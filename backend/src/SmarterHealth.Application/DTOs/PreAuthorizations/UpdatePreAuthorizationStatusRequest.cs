namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Request body for recording a payer determination status, authorization code, and reviewer notes.
/// The target pre-authorization identifier is supplied exclusively via the HTTP route parameter.
/// </summary>
public sealed record UpdatePreAuthorizationStatusRequest(
    string Status,
    string? PayerAuthorizationCode,
    string? ReviewerNotes
);

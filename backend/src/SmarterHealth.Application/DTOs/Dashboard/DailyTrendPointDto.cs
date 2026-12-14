namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Single-day patient registration breakdown across manual and AI-assisted channels.
/// </summary>
public sealed record DailyTrendPointDto(
    string Date,
    int TotalCount,
    int AiCount,
    int ManualCount
);

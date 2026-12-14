using MediatR;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.Patients;

/// <summary>
/// Paginated and sortable query for searching active patient demographic records.
/// </summary>
/// <param name="Search">Optional substring matched against MRN, name, phone, email, or insurer.</param>
/// <param name="Gender">Optional exact gender filter.</param>
/// <param name="RegistrationSource">Optional channel filter (<c>Manual</c> or <c>AI</c>).</param>
/// <param name="SortBy">Whitelisted sort column (<c>mrn</c>, <c>lastName</c>, <c>dateOfBirth</c>, or <c>createdAt</c>).</param>
/// <param name="SortDir">Sort direction (<c>asc</c> or <c>desc</c>).</param>
/// <param name="PageNumber">1-based page number.</param>
/// <param name="PageSize">Page size clamped between 1 and 100.</param>
public sealed record GetPatientsQuery(
    string? Search,
    string? Gender,
    string? RegistrationSource,
    string? SortBy = "createdAt",
    string? SortDir = "desc",
    int PageNumber = 1,
    int PageSize = 25
) : IRequest<PagedResultDto<PatientDto>>;

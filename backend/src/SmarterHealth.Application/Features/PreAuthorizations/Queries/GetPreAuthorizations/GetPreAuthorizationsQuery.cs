using MediatR;
using SmarterHealth.Application.Common.DTOs;

namespace SmarterHealth.Application.Features.PreAuthorizations;

/// <summary>
/// Paginated and sortable query for searching insurance pre-authorization requests.
/// </summary>
/// <param name="Status">Optional exact determination status filter.</param>
/// <param name="PatientId">Optional patient identifier filter.</param>
/// <param name="Search">Optional substring matched against reference, MRN, patient name, payer, CPT, or ICD-10.</param>
/// <param name="SortBy">Whitelisted sort column (<c>referenceNumber</c>, <c>requestedServiceDate</c>, <c>urgencyLevel</c>, <c>status</c>, or <c>createdAt</c>).</param>
/// <param name="SortDir">Sort direction (<c>asc</c> or <c>desc</c>).</param>
/// <param name="PageNumber">1-based page number.</param>
/// <param name="PageSize">Page size clamped between 1 and 100.</param>
public sealed record GetPreAuthorizationsQuery(
    string? Status,
    Guid? PatientId,
    string? Search,
    string? SortBy = "createdAt",
    string? SortDir = "desc",
    int PageNumber = 1,
    int PageSize = 25
) : IRequest<PagedResultDto<PreAuthorizationDto>>;

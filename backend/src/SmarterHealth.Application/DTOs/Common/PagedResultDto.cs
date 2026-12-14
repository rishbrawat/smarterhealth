namespace SmarterHealth.Application.Common.DTOs;

/// <summary>
/// Standard paginated envelope returned by sorted and paged CQRS read queries.
/// </summary>
/// <typeparam name="T">Item DTO type contained in the page.</typeparam>
/// <param name="Items">Records belonging to the requested page.</param>
/// <param name="TotalCount">Total number of records matching the active filter criteria.</param>
/// <param name="Page">Current 1-based page number.</param>
/// <param name="PageSize">Maximum number of items per page.</param>
/// <param name="TotalPages">Total number of available pages.</param>
public sealed record PagedResultDto<T>(
    IReadOnlyList<T> Items,
    int TotalCount,
    int Page,
    int PageSize,
    int TotalPages
)
{
    /// <summary>Constructs a paginated result calculating <see cref="TotalPages"/> safely.</summary>
    public static PagedResultDto<T> Create(IReadOnlyList<T> items, int totalCount, int page, int pageSize)
    {
        var safeSize = Math.Max(1, pageSize);
        var totalPages = totalCount == 0 ? 1 : (int)Math.Ceiling(totalCount / (double)safeSize);
        return new PagedResultDto<T>(items, totalCount, Math.Max(1, page), safeSize, totalPages);
    }
}

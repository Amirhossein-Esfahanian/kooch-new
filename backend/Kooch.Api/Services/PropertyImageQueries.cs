using Kooch.Api.Entities;

namespace Kooch.Api.Services;

internal static class PropertyImageQueries
{
    internal static IOrderedQueryable<PropertyImage> ForPropertyCover(this IQueryable<PropertyImage> images) =>
        // Eligibility also reads historical reviews with IgnoreQueryFilters; do not
        // let that suppress image deletion checks in the composed projection.
        images.Where(image => !image.IsDeleted && image.RoomTypeId == null && image.RoomId == null)
            .OrderByDescending(image => image.IsCover).ThenBy(image => image.SortOrder);
}

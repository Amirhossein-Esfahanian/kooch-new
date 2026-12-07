using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    private IQueryable<PropertyImage> GuestPropertyImages() => dbContext.PropertyImages.AsNoTracking()
        .Where(image => image.RoomTypeId == null && image.RoomId == null);

    private async Task ApplyGuestPropertyImagesAsync(IReadOnlyList<ReservationListItemResponse> rows, CancellationToken ct)
    {
        if (rows.Count == 0) return;
        var propertyIds = rows.Select(row => row.PropertyId).Distinct().ToArray();
        var covers = await GuestPropertyImages().Where(image => propertyIds.Contains(image.PropertyId))
            .GroupBy(image => image.PropertyId)
            .Select(images => new { PropertyId = images.Key,
                Url = images.OrderByDescending(image => image.IsCover).ThenBy(image => image.SortOrder)
                    .Select(image => image.Url).FirstOrDefault() })
            .ToDictionaryAsync(image => image.PropertyId, image => image.Url, ct);
        foreach (var row in rows)
            row.PropertyCoverImageUrl = covers.GetValueOrDefault(row.PropertyId);
    }

    private async Task ApplyGuestPropertyImageAsync(ReservationResponse response, Reservation reservation, CancellationToken ct)
    {
        // Match the public property cover selection: property-level images, cover first,
        // then configured ordering. Do not substitute room images or expose image metadata.
        response.PropertyCoverImageUrl = await GuestPropertyImages()
            .Where(image => image.PropertyId == reservation.PropertyId)
            .OrderByDescending(image => image.IsCover).ThenBy(image => image.SortOrder)
            .Select(image => image.Url).FirstOrDefaultAsync(ct);
        response.PropertySlug = reservation.Property.Status == PropertyStatus.Approved
            ? reservation.Property.Slug : null;
    }
}

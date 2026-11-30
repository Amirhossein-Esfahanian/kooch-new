using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    private async Task ApplyGuestPropertyImageAsync(ReservationResponse response, Reservation reservation, CancellationToken ct)
    {
        // Match the public property cover selection: property-level images, cover first,
        // then configured ordering. Do not substitute room images or expose image metadata.
        response.PropertyCoverImageUrl = await dbContext.PropertyImages.AsNoTracking()
            .Where(image => image.PropertyId == reservation.PropertyId && image.RoomTypeId == null && image.RoomId == null)
            .OrderByDescending(image => image.IsCover).ThenBy(image => image.SortOrder)
            .Select(image => image.Url).FirstOrDefaultAsync(ct);
        response.PropertySlug = reservation.Property.Status == PropertyStatus.Approved
            ? reservation.Property.Slug : null;
    }
}

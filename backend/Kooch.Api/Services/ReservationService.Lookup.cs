using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    public async Task<IReadOnlyList<ReservationLookupItemResponse>> LookupAsync(
        ReservationLookupQuery request, (int UserId, UserRole Role) actor,
        int? propertyId = null, CancellationToken cancellationToken = default)
    {
        var text = request.Search?.Trim();
        if (request.Search?.Length > 200 || text?.Length is not (>= 3 and <= 200))
            throw new ArgumentException("عبارت جست‌وجو باید بین ۳ تا ۲۰۰ کاراکتر باشد.", nameof(request));

        // Generated references use Latin digits; normalize input, not the indexed column.
        var reference = string.Concat(text.Select(character => character is >= '۰' and <= '۹' or >= '٠' and <= '٩'
            ? (char)('0' + (int)char.GetNumericValue(character)) : character));
        var reservations = dbContext.Reservations.AsNoTracking();
        if (propertyId.HasValue)
        {
            if (!await propertyAuthorizationService.HasPropertyPermissionAsync(actor.UserId, propertyId.Value,
                    "bookings.view", cancellationToken))
                throw new UnauthorizedAccessException("You cannot access this property's reservations.");
            reservations = reservations.Where(row => row.PropertyId == propertyId.Value);
        }
        else
        {
            if (actor.Role is not (UserRole.SuperAdmin or UserRole.AdminAssistant))
                throw new UnauthorizedAccessException("Admin access is required.");
            var propertyIds = await GetAdminReadablePropertyIdsAsync(actor.UserId, cancellationToken);
            reservations = reservations.Where(row => propertyIds.Contains(row.PropertyId));
        }

        return await BuildReservationLookupQuery(reservations, reference).ToListAsync(cancellationToken);
    }

    internal static IQueryable<ReservationLookupItemResponse> BuildReservationLookupQuery(
        IQueryable<Reservation> reservations, string reference) =>
        reservations.Where(row => row.ReservationNumber != null && row.ReservationNumber.StartsWith(reference))
            .OrderByDescending(row => row.ReservationNumber == reference)
            .ThenBy(row => row.ReservationNumber)
            .ThenBy(row => row.Id)
            .Take(5)
            .Select(row => new ReservationLookupItemResponse(row.Id, row.ReservationNumber!, row.PropertyId,
                row.Property.Name, row.CheckInDate, row.CheckOutDate, row.Status));
}

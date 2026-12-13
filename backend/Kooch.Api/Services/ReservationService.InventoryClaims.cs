using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    public async Task<InventoryReservationSummaryResponse> GetInventoryReservationSummariesAsync(
        int propertyId, int roomTypeId, DateOnly date, (int UserId, UserRole Role) actor,
        CancellationToken ct = default)
    {
        // Same property-level permission as Admin/Owner reservation details, not inventory.edit.
        if (!await permissionService.CanAsync(actor.UserId, propertyId, "bookings.view", ct))
            throw new UnauthorizedAccessException("مجوز مشاهدهٔ رزروهای این اقامتگاه را ندارید.");
        if (!await dbContext.RoomTypes.AsNoTracking().AnyAsync(room => room.Id == roomTypeId && room.PropertyId == propertyId, ct))
            throw new KeyNotFoundException("نوع اتاق در این اقامتگاه یافت نشد.");
        if (date == DateOnly.MaxValue) throw new ArgumentException("تاریخ موجودی خارج از محدودهٔ قابل بررسی است.");

        var rows = await EffectiveAvailabilityService.ClaimingReservations(dbContext, [roomTypeId], date, date.AddDays(1))
            .OrderBy(reservation => reservation.CheckInDate).ThenBy(reservation => reservation.Id)
            .Select(reservation => new
            {
                reservation.Id, reservation.PropertyId, reservation.ReservationNumber,
                reservation.CheckInDate, reservation.CheckOutDate, reservation.Status,
                // Follow the existing reservation traveler projection. Never fall back to the creating Admin.
                FirstName = reservation.PropertyId != propertyId ? null : reservation.TravelerSnapshotKind.HasValue
                    ? reservation.TravelerFirstNameSnapshot : reservation.Guest == null ? null : reservation.Guest.FirstName,
                LastName = reservation.PropertyId != propertyId ? null : reservation.TravelerSnapshotKind.HasValue
                    ? reservation.TravelerLastNameSnapshot : reservation.Guest == null ? null : reservation.Guest.LastName
            }).ToListAsync(ct);
        if (rows.Any(row => row.PropertyId != propertyId))
            throw new InvalidOperationException("اطلاعات رزرو با محدودهٔ اقامتگاه سازگار نیست؛ بررسی دستی لازم است.");

        // A persisted Reservation is one unit, including each member of a multi-room BookingSession.
        // Derive the total from this same materialized claim set, not a second potentially raced count query.
        var summaries = rows.Select(row => new InventoryReservationSummary(row.Id, row.ReservationNumber,
            string.IsNullOrWhiteSpace($"{row.FirstName} {row.LastName}".Trim()) ? null : $"{row.FirstName} {row.LastName}".Trim(),
            row.CheckInDate, row.CheckOutDate, 1, row.Status)).ToArray();
        return new(propertyId, roomTypeId, date, summaries.Sum(row => row.ClaimedQuantity), summaries);
    }
}

using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Reservations;

public sealed record InventoryReservationSummary(int ReservationId, string? ReservationNumber,
    string? GuestDisplayName, DateOnly CheckInDate, DateOnly CheckOutDate,
    int ClaimedQuantity, ReservationStatus Status);

public sealed record InventoryReservationSummaryResponse(int PropertyId, int RoomTypeId, DateOnly Date,
    int ClaimedCapacity, IReadOnlyList<InventoryReservationSummary> Reservations);

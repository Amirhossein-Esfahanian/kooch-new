using System.ComponentModel.DataAnnotations;
using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.CalendarOperations;

public sealed class CalendarOperationDetailsQuery
{
    [Range(1, int.MaxValue)] public int Page { get; set; } = 1;
    [Range(1, 100)] public int PageSize { get; set; } = 25;
}

public sealed record CalendarOperationDetails<T>(Guid OperationId, int PropertyId, DateTime OccurredAtUtc,
    string? OperationType, bool DetailsAvailable, string? UnavailableReason, int Page, int PageSize,
    int TotalCount, IReadOnlyList<T> Items);

public sealed record HistoricalInventoryValue(bool RecordExists, int? ConfiguredCapacity,
    int? RemainingCapacity, AvailabilityStatus? Status, bool? IsClosed, int? MinNightsOverride,
    decimal? Price, decimal? OriginalPrice);
public sealed record InventoryOperationCellDetails(int RoomTypeId, string? CurrentRoomName,
    string? HistoricalRoomName, DateOnly Date, int PhysicalCapacity, int ClaimedCapacity,
    HistoricalInventoryValue Before, HistoricalInventoryValue After);

public sealed record HistoricalPriceValue(bool RecordExists, decimal? BasePrice);
public sealed record PricingOperationCellDetails(int RoomTypeId, string? CurrentRoomName,
    string? HistoricalRoomName, DateOnly Date, PricingGuestType GuestType,
    HistoricalPriceValue Before, HistoricalPriceValue After);

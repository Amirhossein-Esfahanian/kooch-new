using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Catalogs;
using Kooch.Api.Services;

namespace Kooch.Api.Dtos.Properties;

public sealed class PublicBookingOptionsResponse
{
    public int PropertyId { get; set; }
    public string PropertyName { get; set; } = string.Empty;
    public string PropertySlug { get; set; } = string.Empty;
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public int Adults { get; set; }
    public int Children { get; set; }
    public IReadOnlyList<int> ChildAges { get; set; } = [];
    public IReadOnlyList<PublicBookingRoomTypeOption> RoomTypes { get; set; } = [];
    public IReadOnlyList<PublicBookingUnavailableRoomType> UnavailableRoomTypes { get; set; } = [];
}

public sealed class PublicBookingUnavailableRoomType
{
    public int RoomTypeId { get; set; }
    public string Name { get; set; } = string.Empty;
    public RoomKind RoomKind { get; set; }
    public string RoomKindCode => RoomKindCatalog.GetCode(RoomKind);
    public PublicBookingUnavailableReason Reason { get; set; }
}

public enum PublicBookingUnavailableReason
{
    GuestCapacityExceeded,
    NoActiveNamedRooms,
    InsufficientAvailability,
    IncompleteDailyPricing,
    SameNightFinalCutoff
}

public sealed class PublicBookingRoomTypeOption
{
    public int RoomTypeId { get; set; }
    public string Name { get; set; } = string.Empty;
    public RoomKind RoomKind { get; set; }
    public string RoomKindCode => RoomKindCatalog.GetCode(RoomKind);
    public string? EnglishName { get; set; }
    public InventoryMode InventoryMode { get; set; }
    public int AvailableCount { get; set; }
    public ReservationBookingModeFilter BookingMode { get; set; }
    public PublicBookingDecisionReason BookingDecisionReason { get; set; }
    public int MaxAdults { get; set; }
    public int MaxChildren { get; set; }
    public bool AllowExtraGuest { get; set; }
    public int MaxExtraGuests { get; set; }
    public int NightsCount { get; set; }
    public decimal FinalAmount { get; set; }
    public string Currency { get; set; } = string.Empty;
    public string? DefaultMealPlanName { get; set; }
    public string? DefaultMealPlanSlug { get; set; }
    public IReadOnlyList<PublicBookingRoomOption> Rooms { get; set; } = [];
    public IReadOnlyList<PublicBookingRatePlanOption> RatePlans { get; set; } = [];
}

public sealed class PublicBookingRatePlanOption
{
    public CancellationPolicyTerms? CancellationPolicy { get; set; }
    public string? CancellationPolicyReviewHash { get; set; }
    public int RatePlanId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? MealPlanName { get; set; }
    public string? MealPlanSlug { get; set; }
    public int? MinimumNights { get; set; }
    public decimal FinalAmount { get; set; }
    public string Currency { get; set; } = string.Empty;
}

public sealed class PublicBookingRoomOption
{
    public int RoomId { get; set; }
    public string Name { get; set; } = string.Empty;
}

namespace Kooch.Api.Dtos.Reservations;

public sealed record ExplicitRoomGuestAllocation(int SelectedRoomIndex, int RoomTypeId, int Adults,
    IReadOnlyList<int> ChildAges, bool ApproveOverride = false, string? Reason = null,
    bool OwnerGuestSafetyConfirmed = false);

public sealed record ManualOccupancyUnitEvaluation(int SelectedRoomIndex, int RoomTypeId, string Status,
    int MaxAdults, int MaxChildren, bool AllowExtraGuest, int MaxExtraGuests,
    long AdultCapacity, long ChildCapacity, int FreeChildren, int ChildRateChildren, int AdultEquivalentChildren);
public sealed record ManualOccupancyEvaluation(string Status, IReadOnlyList<ManualOccupancyUnitEvaluation> Units,
    IReadOnlyList<string> Errors);

public sealed record OccupancyOriginalLimits(int MaxAdults, int MaxChildren, bool AllowExtraGuest, int MaxExtraGuests);
public sealed record ReservationOccupancyResponse(int Adults, int Children,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    OccupancyOriginalLimits? OriginalLimits = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    int? AdditionalAdultEquivalentGuests = null);
public sealed record ReservationOccupancyAdminResponse(string Reason, int ActorUserId, DateTime CapturedAtUtc,
    bool OwnerGuestSafetyConfirmed, string ReferencePricingBasis, decimal ReferenceAmount, decimal FinalAmount);

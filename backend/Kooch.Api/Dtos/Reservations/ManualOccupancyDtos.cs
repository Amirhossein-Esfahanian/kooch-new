namespace Kooch.Api.Dtos.Reservations;

public sealed record ExplicitRoomGuestAllocation(int SelectedRoomIndex, int RoomTypeId, int Adults,
    IReadOnlyList<int> ChildAges, bool ApproveOverride = false, string? Reason = null,
    bool OwnerGuestSafetyConfirmed = false);

public sealed record ManualOccupancyUnitEvaluation(int SelectedRoomIndex, int RoomTypeId, string Status,
    int MaxAdults, int MaxChildren, bool AllowExtraGuest, int MaxExtraGuests,
    long AdultCapacity, long ChildCapacity, int FreeChildren, int ChildRateChildren, int AdultEquivalentChildren);
public sealed record ManualOccupancyEvaluation(string Status, IReadOnlyList<ManualOccupancyUnitEvaluation> Units,
    IReadOnlyList<string> Errors);

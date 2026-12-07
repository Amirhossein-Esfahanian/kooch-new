namespace Kooch.Api.Dtos.Reservations;

public sealed record ExplicitRoomGuestAllocation(int SelectedRoomIndex, int RoomTypeId, int Adults,
    IReadOnlyList<int> ChildAges, bool ApproveOverride = false, string? Reason = null,
    bool OwnerGuestSafetyConfirmed = false);

namespace Kooch.Api.Services;

public sealed record GuestRoomTypeSelection(
    int RoomTypeId,
    RoomTypeOccupancyCapacity Capacity,
    int Quantity);

public sealed record RoomGuestAllocation(
    int SelectedRoomIndex,
    int RoomTypeId,
    int Adults,
    IReadOnlyList<int> ChildAges);

public enum GuestRoomAllocationFailure
{
    InvalidInput,
    InsufficientCapacity
}

public sealed record GuestRoomAllocationResult(
    IReadOnlyList<RoomGuestAllocation> Rooms,
    GuestRoomAllocationFailure? Failure)
{
    public bool IsValid => Failure is null;
}

public sealed record ExplicitRoomGuestAllocation(int SelectedRoomIndex, int RoomTypeId, int Adults,
    IReadOnlyList<int> ChildAges, bool ApproveOverride = false, string? Reason = null,
    bool OwnerGuestSafetyConfirmed = false);

public enum ManualAllocationFailure
{
    InvalidInput, UnitMismatch, GuestTotalsMismatch, ActualAdultRequired, CapacityExceeded,
    PermissionDenied, OverrideConfirmationRequired, OverrideReasonRequired
}

public sealed record ManualAllocationError(ManualAllocationFailure Reason, int? SelectedRoomIndex = null);
public sealed record ManualUnitAllocationValidation(int SelectedRoomIndex, ManualUnitOccupancyResult Occupancy);
public sealed record ManualGuestAllocationResult(OccupancyAllocationStatus Status, IReadOnlyList<RoomGuestAllocation> Rooms,
    IReadOnlyList<ManualUnitAllocationValidation> Units, IReadOnlyList<ManualAllocationError> Errors)
{
    public bool IsValid => Status != OccupancyAllocationStatus.Invalid;
    internal static ManualGuestAllocationResult Invalid(ManualAllocationFailure reason) => new(
        OccupancyAllocationStatus.Invalid, [], [], [new(reason)]);
}

/// <summary>Pure allocation of stay-level guests to selected room units; it does not price or reserve rooms.</summary>
public static class GuestRoomAllocator
{
    // No API accepts overrideAuthorized; the manual server boundary resolves it from property authorization.
    internal static ManualGuestAllocationResult ValidateManualAllocation(ChildOccupancyRules rules,
        int totalAdults, IReadOnlyList<int> childAges, IReadOnlyList<GuestRoomTypeSelection> selections,
        IReadOnlyList<ExplicitRoomGuestAllocation>? explicitAllocations = null, bool overrideAuthorized = false)
    {
        if (totalAdults is < 1 or > 100 || childAges is null || childAges.Count > 100 ||
            childAges.Any(age => age is < 0 or > 17) || selections is null || selections.Count is < 1 or > 100 ||
            selections.Any(s => s is null || s.RoomTypeId <= 0 || s.Quantity is < 1 or > 100 || s.Capacity is null) ||
            selections.Sum(s => (long)s.Quantity) > 100)
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.InvalidInput);
        var types = selections.SelectMany(s => Enumerable.Repeat(s, s.Quantity)).ToArray();
        if (explicitAllocations is null)
        {
            var standard = Allocate(rules, totalAdults, childAges, selections);
            if (!standard.IsValid) return ManualGuestAllocationResult.Invalid(
                standard.Failure == GuestRoomAllocationFailure.InvalidInput ? ManualAllocationFailure.InvalidInput : ManualAllocationFailure.CapacityExceeded);
            explicitAllocations = standard.Rooms.Select(r => new ExplicitRoomGuestAllocation(
                r.SelectedRoomIndex, r.RoomTypeId, r.Adults, r.ChildAges)).ToArray();
        }
        if (explicitAllocations.Count != types.Length || explicitAllocations.Any(a => a is null ||
                a.SelectedRoomIndex < 0 || a.SelectedRoomIndex >= types.Length ||
                a.RoomTypeId != types[a.SelectedRoomIndex].RoomTypeId) ||
            explicitAllocations.Select(a => a.SelectedRoomIndex).Distinct().Count() != types.Length)
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.UnitMismatch);
        if (explicitAllocations.Any(a => a.Adults is < 0 or > 100 || a.ChildAges is null || a.ChildAges.Count > 100 ||
                a.ChildAges.Any(age => age is < 0 or > 17)))
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.InvalidInput);
        if (explicitAllocations.Sum(a => (long)a.Adults) != totalAdults ||
            !explicitAllocations.SelectMany(a => a.ChildAges).Order().SequenceEqual(childAges.Order()))
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.GuestTotalsMismatch);
        var errors = new List<ManualAllocationError>();
        var units = new List<ManualUnitAllocationValidation>();
        var rooms = new List<RoomGuestAllocation>();
        foreach (var unit in explicitAllocations.OrderBy(a => a.SelectedRoomIndex))
        {
            void Error(ManualAllocationFailure reason) => errors.Add(new(reason, unit.SelectedRoomIndex));
            if (unit.ApproveOverride)
            {
                if (!overrideAuthorized) Error(ManualAllocationFailure.PermissionDenied);
                if (!unit.OwnerGuestSafetyConfirmed) Error(ManualAllocationFailure.OverrideConfirmationRequired);
                if (string.IsNullOrWhiteSpace(unit.Reason) || unit.Reason.Trim().Length > 100)
                    Error(ManualAllocationFailure.OverrideReasonRequired);
            }
            var occupancy = ChildOccupancyEvaluator.EvaluateManualUnit(rules, types[unit.SelectedRoomIndex].Capacity,
                unit.Adults, unit.ChildAges, unit.ApproveOverride && overrideAuthorized && unit.OwnerGuestSafetyConfirmed &&
                    !string.IsNullOrWhiteSpace(unit.Reason) && unit.Reason.Trim().Length <= 100);
            units.Add(new(unit.SelectedRoomIndex, occupancy));
            if (unit.Adults < 1) Error(ManualAllocationFailure.ActualAdultRequired);
            else if (occupancy.Status == OccupancyAllocationStatus.Invalid) Error(ManualAllocationFailure.CapacityExceeded);
            rooms.Add(new(unit.SelectedRoomIndex, unit.RoomTypeId, unit.Adults, unit.ChildAges.ToArray()));
        }
        return errors.Count > 0 ? new(OccupancyAllocationStatus.Invalid, [], units, errors) :
            new(units.Any(u => u.Occupancy.Status == OccupancyAllocationStatus.Exceptional)
                ? OccupancyAllocationStatus.Exceptional : OccupancyAllocationStatus.Normal, rooms, units, []);
    }

    public static GuestRoomAllocationResult Allocate(
        ChildOccupancyRules rules,
        int totalAdults,
        IReadOnlyList<int> childAges,
        IReadOnlyList<GuestRoomTypeSelection> selections)
    {
        ArgumentNullException.ThrowIfNull(rules);
        ArgumentNullException.ThrowIfNull(childAges);
        ArgumentNullException.ThrowIfNull(selections);

        if (totalAdults < 0 || childAges.Any(age => age is < 0 or > 17) ||
            selections.Count == 0 || selections.Any(selection =>
                selection is null || selection.RoomTypeId <= 0 || selection.Quantity <= 0 ||
                selection.Capacity is null))
            return Invalid(GuestRoomAllocationFailure.InvalidInput);

        var rooms = new List<RoomSlot>();
        foreach (var selection in selections)
        {
            if (!ChildOccupancyEvaluator.Evaluate(rules, selection.Capacity, 0, [], 1).IsEligible)
                return Invalid(GuestRoomAllocationFailure.InvalidInput);

            for (var index = 0; index < selection.Quantity; index++)
                rooms.Add(new RoomSlot(rooms.Count, selection.RoomTypeId, selection.Capacity));
        }

        var nextRoom = 0;
        for (var index = 0; index < totalAdults; index++)
        {
            if (!TryPlace(rooms, rules, ref nextRoom, null))
                return Invalid(GuestRoomAllocationFailure.InsufficientCapacity);
        }

        foreach (var age in childAges)
        {
            if (!TryPlace(rooms, rules, ref nextRoom, age))
                return Invalid(GuestRoomAllocationFailure.InsufficientCapacity);
        }

        return new(rooms.Select(room => new RoomGuestAllocation(
            room.Index, room.RoomTypeId, room.Adults, room.ChildAges.ToArray())).ToArray(), null);
    }

    private static bool TryPlace(
        IReadOnlyList<RoomSlot> rooms,
        ChildOccupancyRules rules,
        ref int nextRoom,
        int? childAge)
    {
        for (var offset = 0; offset < rooms.Count; offset++)
        {
            var index = (nextRoom + offset) % rooms.Count;
            var room = rooms[index];
            if (childAge.HasValue) room.ChildAges.Add(childAge.Value);
            else room.Adults++;

            if (ChildOccupancyEvaluator.Evaluate(
                rules, room.Capacity, room.Adults, room.ChildAges, 1).IsEligible)
            {
                nextRoom = (index + 1) % rooms.Count;
                return true;
            }

            if (childAge.HasValue) room.ChildAges.RemoveAt(room.ChildAges.Count - 1);
            else room.Adults--;
        }

        return false;
    }

    private static GuestRoomAllocationResult Invalid(GuestRoomAllocationFailure failure) => new([], failure);

    private sealed class RoomSlot(int index, int roomTypeId, RoomTypeOccupancyCapacity capacity)
    {
        public int Index { get; } = index;
        public int RoomTypeId { get; } = roomTypeId;
        public RoomTypeOccupancyCapacity Capacity { get; } = capacity;
        public int Adults { get; set; }
        public List<int> ChildAges { get; } = [];
    }
}

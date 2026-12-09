using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;

namespace Kooch.Api.Services;

public sealed partial class ManualBookingAvailabilityService
{
    // Bounds cover search nodes, not just completed combinations. No DB/HTTP calls occur in this pass.
    internal const int EligibilityRequestBudget = 4096;
    internal const int EligibilityOptionBudget = 256;

    internal static void EvaluateOptions(IReadOnlyList<ManualBookingRoomTypeOption> options,
        IReadOnlyDictionary<int, RoomTypeOccupancyCapacity> capacities, ChildOccupancyRules rules,
        ManualBookingEligibilityQuery query, bool canOverride, CancellationToken ct = default)
    {
        if (query.Adults is < 1 or > 100 || query.RequestedRoomCount is < 1 or > 100 ||
            query.Children is < 0 or > 100 || query.ChildAges is null || query.ChildAges.Count > 100 ||
            query.ChildAges.Any(age => age is < 0 or > 17) || query.ChildAges.Count != query.Children ||
            query.RoomIds is null || query.RoomIds.Count > 100 || query.RoomIds.Any(id => id <= 0) ||
            query.RoomIds.Distinct().Count() != query.RoomIds.Count || query.RoomTypeSelections is null ||
            query.RoomTypeSelections.Count > 100 || query.RoomTypeSelections.Any(s => s is null ||
                s.RoomTypeId <= 0 || s.Quantity is < 1 or > 100) ||
            query.RoomTypeSelections.Select(s => s.RoomTypeId).Distinct().Count() != query.RoomTypeSelections.Count)
            throw new ArgumentException("Invalid manual booking eligibility criteria.");
        if (!query.Adults.HasValue || !query.RequestedRoomCount.HasValue)
            return; // Backward-compatible lookup; never pretend missing criteria were evaluated.

        var counts = new int[options.Count];
        foreach (var selection in query.RoomTypeSelections)
        {
            var index = FindType(selection.RoomTypeId);
            if (index < 0 || options[index].InventoryMode != InventoryMode.TypeBasedInventory)
            { SetAll("Undetermined", "SelectedInventoryChanged"); return; }
            counts[index] = selection.Quantity;
        }
        foreach (var id in query.RoomIds)
        {
            var index = Enumerable.Range(0, options.Count).FirstOrDefault(i =>
                options[i].InventoryMode == InventoryMode.NamedRooms && options[i].Rooms.Any(r => r.Id == id), -1);
            if (index < 0) { SetAll("Undetermined", "SelectedInventoryChanged"); return; }
            counts[index]++;
        }
        if (counts.Where((count, i) => count > options[i].AvailableCount).Any())
        { SetAll("Undetermined", "SelectedInventoryChanged"); return; }
        if (query.Adults.Value < query.RequestedRoomCount.Value)
        { SetAll("Invalid", "ActualAdultRequiredPerUnit"); return; }
        var budget = EligibilityRequestBudget;
        for (var candidate = 0; candidate < options.Count; candidate++)
        {
            ct.ThrowIfCancellationRequested();
            var units = counts.ToArray();
            // Full selection disables addition in the UI, not occupancy suitability. Probe replacements.
            if (units[candidate] == 0) units[candidate] = 1;
            if (counts.Sum() > query.RequestedRoomCount.Value)
            { options[candidate].Eligibility = new("Undetermined", ["SelectedRoomCountExceeded"]); continue; }
            var localBudget = EligibilityOptionBudget;
            var exhausted = false;
            var exceptional = false;
            var permissionRequired = false;
            var normal = false;
            if (units.Sum() > query.RequestedRoomCount.Value)
            {
                for (var replaced = 0; replaced < counts.Length; replaced++)
                {
                    if (counts[replaced] == 0) continue;
                    units[replaced]--;
                    normal = Search(0, 0);
                    units[replaced]++;
                    if (normal || exhausted) break;
                }
            }
            else normal = Search(0, query.RequestedRoomCount.Value - units.Sum());
            options[candidate].Eligibility = normal ? new("Normal", ["FeasibleAllocation"])
                : exceptional ? new("Exceptional", ["ExplicitOverrideRequired"])
                : query.RequestedRoomCount.Value == 1 && !exhausted
                    ? new("Invalid", [permissionRequired ? "OverridePermissionRequired" : "OccupancyCapacityExceeded"])
                    : new("Undetermined", [exhausted ? "EvaluationLimitReached" : "NoFeasibleCompletionEstablished"]);

            bool Search(int start, int remaining)
            {
                ct.ThrowIfCancellationRequested();
                if (budget <= 0 || localBudget <= 0) { exhausted = true; return false; }
                budget--; localBudget--;
                if (remaining == 0)
                {
                    var selections = units.Select((quantity, i) => (quantity, i)).Where(x => x.quantity > 0)
                        .Select(x => new GuestRoomTypeSelection(options[x.i].RoomTypeId,
                            capacities[options[x.i].RoomTypeId], x.quantity)).ToArray();
                    var standard = GuestRoomAllocator.ValidateManualAllocation(rules, query.Adults.Value,
                        query.ChildAges, selections, evaluationOnly: true);
                    if (standard.IsValid) return true;
                    // This is a feasibility probe, never an approval, snapshot or booking mutation.
                    var withOverride = GuestRoomAllocator.ValidateManualAllocation(rules, query.Adults.Value,
                        query.ChildAges, selections, overrideAuthorized: true, evaluationOnly: true,
                        groupOverrides: selections.Select((_, i) => new ManualRoomGroupOverride(i, null, false)).ToArray());
                    if (withOverride.IsValid)
                    {
                        if (canOverride) exceptional = true;
                        else permissionRequired = true;
                    }
                    return false;
                }
                for (var i = start; i < options.Count; i++)
                {
                    if (units[i] >= Math.Min(options[i].AvailableCount, query.RequestedRoomCount.Value)) continue;
                    units[i]++;
                    var found = Search(i, remaining - 1);
                    units[i]--;
                    if (found) return true;
                    if (exhausted) break;
                }
                return false;
            }
        }

        int FindType(int id) => Enumerable.Range(0, options.Count).FirstOrDefault(i => options[i].RoomTypeId == id, -1);
        void SetAll(string status, string reason)
        {
            foreach (var option in options) option.Eligibility = new(status, [reason]);
        }
    }
}

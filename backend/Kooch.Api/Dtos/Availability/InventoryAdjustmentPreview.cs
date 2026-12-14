using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Availability;

public sealed record InventoryAdjustmentCell(
    int RoomTypeId, DateOnly Date, int PhysicalCapacity, int ConfiguredCapacity,
    int ClaimedCapacity, int CurrentRemainingCapacity, int RequestedRemainingCapacity,
    int MaximumRemainingCapacity, int ProposedRemainingCapacity, int ProposedConfiguredCapacity,
    bool HasInventoryRecord, AvailabilityStatus ConfiguredStatus, bool IsClosed,
    AvailabilityStatus ProposedStatus, bool ProposedIsClosed)
{
    public bool RequiresCorrection => ConfiguredCapacity < ClaimedCapacity || ConfiguredCapacity > PhysicalCapacity;
    public bool IsAdjusted => ProposedRemainingCapacity != RequestedRemainingCapacity || RequiresCorrection;
}

public sealed class InventoryAdjustmentPreview
{
    public int PropertyId { get; init; }
    public int RequestedRemainingCapacity { get; init; }
    public string ReviewHash { get; set; } = string.Empty;
    public IReadOnlyList<InventoryAdjustmentCell> Items { get; init; } = [];
    public IReadOnlyList<InventoryAdjustmentCell> Conflicts => Items.Where(item => item.IsAdjusted).ToArray();
    public bool HasConflicts => Items.Any(item => item.IsAdjusted);
    public int AffectedRoomTypeCount => Items.Select(item => item.RoomTypeId).Distinct().Count();
    public int AffectedDateCount => Items.Select(item => item.Date).Distinct().Count();
    public int AffectedCellCount => Items.Count;
    public int ConflictingDateCount => Conflicts.Select(item => item.Date).Distinct().Count();
    public int ConflictingCellCount => Conflicts.Count;
}

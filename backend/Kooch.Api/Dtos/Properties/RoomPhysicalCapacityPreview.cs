using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Properties;

public sealed record PhysicalCapacityDate(DateOnly Date, int ConfiguredCapacity, int ClaimedCapacity,
    int? PermittedConfiguredCapacity, AvailabilityStatus Status, bool IsClosed, bool HasInventoryRecord);

public sealed class RoomPhysicalCapacityPreview
{
    public int PropertyId { get; init; }
    public int RoomTypeId { get; init; }
    public int CurrentPhysicalCapacity { get; init; }
    public int RequestedPhysicalCapacity { get; init; }
    public int MinimumRequiredPhysicalCapacity { get; init; }
    public bool CanApply { get; init; }
    public string ReviewHash { get; set; } = "";
    public IReadOnlyList<PhysicalCapacityDate> Items { get; init; } = [];
}

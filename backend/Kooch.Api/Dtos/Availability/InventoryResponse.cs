using Kooch.Api.Entities;
using Kooch.Api.Catalogs;

namespace Kooch.Api.Dtos.Availability;

public class PropertyInventoryResponse
{
    public Guid? InventoryOperationId { get; set; }
    public int PropertyId { get; set; }
    public string Month { get; set; } = string.Empty;
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public IReadOnlyList<InventoryRoomTypeResponse> RoomTypes { get; set; } = [];
}

public class InventoryRoomTypeResponse
{
    public int RoomTypeId { get; set; }
    public string Name { get; set; } = string.Empty;
    public RoomKind RoomKind { get; set; }
    public string RoomKindCode => RoomKindCatalog.GetCode(RoomKind);
    public InventoryMode InventoryMode { get; set; }
    public int TotalInventory { get; set; }
    public IReadOnlyList<InventoryDayResponse> Days { get; set; } = [];
}

public class InventoryDayResponse
{
    public Guid? InventoryOperationId { get; set; }
    public int? AvailabilityId { get; set; }
    public int RoomTypeId { get; set; }
    public DateOnly Date { get; set; }
    public int AvailableCount { get; set; }
    public AvailabilityStatus Status { get; set; }
    public int ConfiguredCapacity { get; set; }
    public AvailabilityStatus ConfiguredStatus { get; set; }
    public int ClaimedCapacity { get; set; }
    public int ReservationCount { get; set; }
    public int RemainingCapacity => AvailableCount;
    public bool IsClosed { get; set; }
}

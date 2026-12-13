using System.ComponentModel.DataAnnotations;
using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Availability;

public class InventoryCapacityUpdate
{
    [Range(0, int.MaxValue, ErrorMessage = "ظرفیت نمی‌تواند منفی باشد.")]
    public int? AvailableCount { get; set; }

    [Range(0, int.MaxValue, ErrorMessage = "موجودی قابل فروش نمی‌تواند منفی باشد.")]
    public int? RemainingCapacity { get; set; }

    public bool? IsClosed { get; set; }

    [EnumDataType(typeof(AvailabilityStatus), ErrorMessage = "وضعیت موجودی معتبر نیست.")]
    public AvailabilityStatus? Status { get; set; }
}

public class BulkInventoryCapacityUpdate : InventoryCapacityUpdate
{
    public bool ConfirmAdjustedCapacity { get; set; }

    [StringLength(64, MinimumLength = 64, ErrorMessage = "شناسهٔ بررسی موجودی معتبر نیست.")]
    public string? AdjustmentReviewHash { get; set; }
}

public class BulkInventoryRequest : BulkInventoryCapacityUpdate
{
    public int? RoomTypeId { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
}

public class UpsertInventoryRequest : InventoryCapacityUpdate
{
    public int RoomTypeId { get; set; }
    public DateOnly Date { get; set; }
}

public class BulkInventoryCellsRequest : BulkInventoryCapacityUpdate
{
    [MinLength(1)]
    public IReadOnlyList<BulkInventoryCellItem> Items { get; set; } = [];
}

public class BulkInventoryCellItem
{
    public int RoomTypeId { get; set; }
    public DateOnly Date { get; set; }
}

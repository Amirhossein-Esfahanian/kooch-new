using System.ComponentModel.DataAnnotations;
using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Availability;

public sealed class InventoryUndoRequest
{
    [Required, RegularExpression("^[A-Fa-f0-9]{64}$")]
    public string ReviewHash { get; set; } = string.Empty;
}

public sealed record InventoryUndoConflict(string Code, string Message, int? RoomTypeId = null, DateOnly? Date = null);
public sealed record InventoryUndoCell(int RoomTypeId, DateOnly Date, bool RestoreRecordExists,
    int? ConfiguredCapacity, AvailabilityStatus? Status, bool? IsClosed);
public sealed record InventoryUndoPreview(Guid OperationId, int PropertyId, bool CanUndo,
    IReadOnlyList<InventoryUndoCell> Cells, IReadOnlyList<InventoryUndoConflict> Conflicts, string? ReviewHash);
public sealed record InventoryUndoResult(Guid OperationId, Guid UndoOperationId);

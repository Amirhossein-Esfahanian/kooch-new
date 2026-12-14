using System.ComponentModel.DataAnnotations;
using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Pricing;

public sealed class PricingUndoRequest
{
    [Required, RegularExpression("^[A-Fa-f0-9]{64}$")]
    public string ReviewHash { get; set; } = string.Empty;
}

public sealed record PricingUndoConflict(string Code, string Message, int? RoomTypeId = null,
    DateOnly? Date = null, PricingGuestType? GuestType = null);
public sealed record PricingUndoCell(int RoomTypeId, DateOnly Date, PricingGuestType GuestType,
    bool RestoreRecordExists, decimal? BasePrice);
public sealed record PricingUndoPreview(Guid OperationId, int PropertyId, bool CanUndo,
    IReadOnlyList<PricingUndoCell> Cells, IReadOnlyList<PricingUndoConflict> Conflicts, string? ReviewHash);
public sealed record PricingUndoResult(Guid OperationId, Guid UndoOperationId);

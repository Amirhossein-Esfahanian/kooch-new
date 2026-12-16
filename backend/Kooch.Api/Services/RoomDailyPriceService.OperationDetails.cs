using System.Text.Json;
using Kooch.Api.Dtos.CalendarOperations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using static Kooch.Api.Services.CalendarOperationDetailsReader;

namespace Kooch.Api.Services;

public partial class RoomDailyPriceService
{
    public async Task<CalendarOperationDetails<PricingOperationCellDetails>> GetPricingOperationDetailsAsync(
        int userId, UserRole role, int propertyId, Guid operationId, CalendarOperationDetailsQuery query,
        CancellationToken cancellationToken = default)
    {
        Validate(query);
        await EnsureCanManageAsync(userId, role, propertyId, cancellationToken);
        var text = operationId.ToString();
        var logs = await dbContext.AuditLogs.AsNoTracking().Where(log => log.PropertyId == propertyId &&
            log.Action == AuditAction.PriceChanged && log.EntityType == "RoomDailyPrice" &&
            log.NewValuesJson != null && log.NewValuesJson.ToLower().Contains(text)).OrderBy(log => log.Id).ToArrayAsync(cancellationToken);
        var matches = logs.Where(log => Matches(log, "PricingOperation", operationId, out _)).ToArray();
        if (matches.Length == 0) throw new KeyNotFoundException("عملیات قیمت در این اقامتگاه یافت نشد.");
        if (matches.Any(log => log.UserId != userId)) throw new UnauthorizedAccessException("فقط ثبت‌کنندهٔ عملیات می‌تواند جزئیات آن را ببیند.");
        var source = new List<PricingSourcePart>();
        foreach (var log in matches)
        {
            Matches(log, "PricingOperation", operationId, out var root);
            if (ActorMismatch(root, "PricingOperation", userId))
                throw new UnauthorizedAccessException("ثبت‌کنندهٔ snapshot با کاربر جاری مطابقت ندارد.");
            try
            {
                if (!IsCompletePricingSnapshot(root, operationId)) continue;
                var operation = ReadPricingMetadata<StoredPricingOperation>(log, "PricingOperation");
                if (operation is not null) source.Add(new(log, operation));
            }
            catch (InvalidOperationException) { }
        }
        var cells = source.SelectMany(part => part.Operation.Cells ?? []).ToArray();
        if (source.Count != matches.Length || source.Count == 0 ||
            source.Any(part => !ValidPricingPart(part) || part.Operation.OperationId != operationId ||
                part.Operation.PropertyId != propertyId || part.Operation.ActorUserId != userId ||
                part.Operation.OperationCellCount != cells.Length || part.Operation.OperationRoomTypeCount != source.Count ||
                part.Operation.Kind != source[0].Operation.Kind) ||
            source.DistinctBy(part => part.Audit.EntityId).Count() != source.Count ||
            cells.DistinctBy(cell => (cell.RoomTypeId, cell.Date, cell.GuestType)).Count() != cells.Length)
            return Page<PricingOperationCellDetails>(matches[0], operationId, propertyId, null, query, null);
        var ids = cells.Select(cell => cell.RoomTypeId).Distinct().ToArray();
        var names = await dbContext.RoomTypes.IgnoreQueryFilters().AsNoTracking()
            .Where(room => room.PropertyId == propertyId && ids.Contains(room.Id))
            .ToDictionaryAsync(room => room.Id, room => room.Name, cancellationToken);
        var historicalNames = source.ToDictionary(part => part.Audit.EntityId!.Value, part => part.Audit.EntityName);
        return Page(matches[0], operationId, propertyId, source[0].Operation.Kind, query, cells
            .OrderBy(cell => cell.RoomTypeId).ThenBy(cell => cell.Date).ThenBy(cell => cell.GuestType)
            .Select(cell => new PricingOperationCellDetails(cell.RoomTypeId, names.GetValueOrDefault(cell.RoomTypeId),
                historicalNames.GetValueOrDefault(cell.RoomTypeId), cell.Date, cell.GuestType,
                new(cell.Before is not null, cell.Before?.BasePrice), new(true, cell.After.BasePrice))).ToArray());
    }

    private static bool IsCompletePricingSnapshot(JsonElement root, Guid id)
    {
        if (!Has(root, "PricingOperationId", "PricingOperation") || !IsId(root.GetProperty("PricingOperationId"), id)) return false;
        var snapshot = root.GetProperty("PricingOperation");
        return Has(snapshot, "Version", "OperationId", "ActorUserId", "PropertyId", "Kind", "SourceGuestType", "OperationCellCount", "OperationRoomTypeCount", "RevisionKind", "Cells") &&
            snapshot.GetProperty("Cells").ValueKind == JsonValueKind.Array && snapshot.GetProperty("Cells").EnumerateArray().All(cell =>
                Has(cell, "RoomTypeId", "Date", "GuestType", "PreviousRecordExists", "Before", "After", "Source", "PreviousRoomAuditId", "RevisionOperationId") &&
                HasRecord(cell.GetProperty("Before"), "Id", "BasePrice") && Has(cell.GetProperty("After"), "Id", "BasePrice"));
    }
}

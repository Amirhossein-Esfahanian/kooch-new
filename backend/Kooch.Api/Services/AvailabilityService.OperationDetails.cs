using System.Text.Json;
using Kooch.Api.Dtos.CalendarOperations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using static Kooch.Api.Services.CalendarOperationDetailsReader;

namespace Kooch.Api.Services;

public partial class AvailabilityService
{
    public async Task<CalendarOperationDetails<InventoryOperationCellDetails>> GetInventoryOperationDetailsAsync(
        int userId, UserRole role, int propertyId, Guid operationId, CalendarOperationDetailsQuery query,
        CancellationToken cancellationToken = default)
    {
        Validate(query);
        await EnsureCanManagePropertyAsync(userId, role, propertyId, cancellationToken);
        var text = operationId.ToString();
        var logs = await dbContext.AuditLogs.AsNoTracking().Where(log => log.PropertyId == propertyId &&
            log.Action == AuditAction.InventoryChanged && log.EntityType == nameof(Availability) &&
            log.NewValuesJson != null && log.NewValuesJson.ToLower().Contains(text)).OrderBy(log => log.Id).ToArrayAsync(cancellationToken);
        var matches = logs.Where(log => Matches(log, "InventoryOperation", operationId, out _)).ToArray();
        if (matches.Length == 0) throw new KeyNotFoundException("عملیات موجودی در این اقامتگاه یافت نشد.");
        if (matches.Any(log => log.UserId != userId)) throw new UnauthorizedAccessException("فقط ثبت‌کنندهٔ عملیات می‌تواند جزئیات آن را ببیند.");
        var candidates = new List<(AuditLog Log, StoredInventoryOperation Operation)>();
        var snapshotCount = 0;
        foreach (var log in matches)
        {
            Matches(log, "InventoryOperation", operationId, out var root);
            if (Has(root, "InventoryOperation")) snapshotCount++;
            if (ActorMismatch(root, "InventoryOperation", userId))
                throw new UnauthorizedAccessException("ثبت‌کنندهٔ snapshot با کاربر جاری مطابقت ندارد.");
            try
            {
                if (!IsCompleteInventorySnapshot(root, operationId)) continue;
                var operation = ReadAuditMetadata<StoredInventoryOperation>(log, "InventoryOperation");
                if (operation is null || operation.Version != 1 || operation.OperationId != operationId ||
                    operation.PropertyId != propertyId || operation.ActorUserId != userId || operation.Cells.Count == 0 ||
                    operation.Cells.DistinctBy(cell => (cell.RoomTypeId, cell.Date)).Count() != operation.Cells.Count ||
                    operation.Cells.Any(cell => cell.RoomTypeId <= 0 || cell.ClaimedCapacity < 0 ||
                        cell.PreviousRecordExists != (cell.Before is not null) || cell.After is null ||
                        !ValidHistoricalInventoryRecord(cell.After) || cell.Before is not null &&
                        (!ValidHistoricalInventoryRecord(cell.Before) || cell.Before.Id != cell.After.Id))) continue;
                candidates.Add((log, operation));
            }
            catch (JsonException) { }
            catch (InvalidOperationException) { }
        }
        // One audit owns the complete inventory snapshot; companion audits only carry the operation ID.
        if (candidates.Count != 1 || snapshotCount != 1)
            return Page<InventoryOperationCellDetails>(matches[0], operationId, propertyId, "InventoryUpdate", query, null);
        var source = candidates[0];
        var cells = source.Operation.Cells.Where(cell => !SameInventoryValues(cell.Before, cell.After))
            .OrderBy(cell => cell.RoomTypeId).ThenBy(cell => cell.Date).ToArray();
        var ids = cells.Select(cell => cell.RoomTypeId).Distinct().ToArray();
        var names = await dbContext.RoomTypes.IgnoreQueryFilters().AsNoTracking()
            .Where(room => room.PropertyId == propertyId && ids.Contains(room.Id))
            .ToDictionaryAsync(room => room.Id, room => room.Name, cancellationToken);
        return Page(source.Log, operationId, propertyId, "InventoryUpdate", query, cells.Select(cell =>
            new InventoryOperationCellDetails(cell.RoomTypeId, names.GetValueOrDefault(cell.RoomTypeId), null,
                cell.Date, cell.PhysicalCapacity, cell.ClaimedCapacity, HistoricalValue(cell.Before, cell.ClaimedCapacity),
                HistoricalValue(cell.After, cell.ClaimedCapacity))).ToArray());
    }

    private static bool IsCompleteInventorySnapshot(JsonElement root, Guid id)
    {
        if (!Has(root, "InventoryOperationId", "InventoryOperation") || !IsId(root.GetProperty("InventoryOperationId"), id)) return false;
        var snapshot = root.GetProperty("InventoryOperation");
        return Has(snapshot, "Version", "OperationId", "ActorUserId", "PropertyId", "CapturedAtUtc", "Cells") &&
            snapshot.GetProperty("CapturedAtUtc").ValueKind == JsonValueKind.String &&
            snapshot.GetProperty("CapturedAtUtc").TryGetDateTime(out _) &&
            snapshot.GetProperty("Cells").ValueKind == JsonValueKind.Array && snapshot.GetProperty("Cells").EnumerateArray().All(cell =>
                Has(cell, "RoomTypeId", "Date", "PreviousRecordExists", "Before", "After", "PhysicalCapacity", "ClaimedCapacity", "InventoryMode", "Claims") &&
                cell.GetProperty("Claims").ValueKind == JsonValueKind.Array &&
                HasRecord(cell.GetProperty("Before"), "Id", "AvailableCount", "Status", "IsClosed", "MinNightsOverride", "Price", "OriginalPrice") &&
                Has(cell.GetProperty("After"), "Id", "AvailableCount", "Status", "IsClosed", "MinNightsOverride", "Price", "OriginalPrice"));
    }

    private static bool ValidHistoricalInventoryRecord(InventoryRecordSnapshot record) => record.Id > 0 && Enum.IsDefined(record.Status);
    private static HistoricalInventoryValue HistoricalValue(InventoryRecordSnapshot? record, int claims) => record is null
        ? new(false, null, null, null, null, null, null, null)
        : new(true, record.AvailableCount, EffectiveAvailabilityService.CalculateRemainingCapacity(record.AvailableCount, claims),
            record.Status, record.IsClosed, record.MinNightsOverride, record.Price, record.OriginalPrice);
}

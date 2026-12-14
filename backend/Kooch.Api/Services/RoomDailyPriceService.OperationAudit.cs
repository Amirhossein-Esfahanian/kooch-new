using System.Text.Json;
using System.Text.Json.Nodes;
using Kooch.Api.Dtos.Pricing;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Kooch.Api.Services;

public partial class RoomDailyPriceService
{
    private sealed record PricingRecordSnapshot(int Id, decimal BasePrice)
    {
        internal static PricingRecordSnapshot From(RoomDailyPrice price) => new(price.Id, price.BasePrice);
    }
    private sealed record PricingWriteCell(int RoomTypeId, DateOnly Date, PricingGuestType GuestType,
        PricingRecordSnapshot? Before, PricingRecordSnapshot? Source);

    private async Task<Dictionary<int, string>> LockPricingRoomsAsync(int[] ids, int propertyId, CancellationToken ct)
    {
        var rooms = await InventoryWriteScope.LockAsync(dbContext, ids, propertyId, ct);
        if (rooms.Values.Any(room => !room.IsActive)) throw new KeyNotFoundException("یک یا چند نوع اتاق پیدا نشد.");
        return rooms.ToDictionary(item => item.Key, item => item.Value.Name);
    }

    private async Task<Dictionary<int, int>> ReadPricingAuditHeadsAsync(int propertyId, int[] ids, CancellationToken ct)
    {
        // RoomTypes locks serialize relevant writers. Avoid property-wide Serializable audit range locks.
        var audits = dbContext.Database.IsSqlServer()
            ? dbContext.AuditLogs.FromSqlRaw("SELECT * FROM AuditLogs WITH (READCOMMITTEDLOCK)")
            : dbContext.AuditLogs;
        return await audits.AsNoTracking().Where(log => log.PropertyId == propertyId &&
                log.Action == AuditAction.PriceChanged && log.EntityType == "RoomDailyPrice" &&
                log.EntityId.HasValue && ids.Contains(log.EntityId.Value))
            .GroupBy(log => log.EntityId!.Value).Select(group => new { RoomTypeId = group.Key, Id = group.Max(log => log.Id) })
            .ToDictionaryAsync(item => item.RoomTypeId, item => item.Id, ct);
    }

    private void TrackPricingRecord(RoomDailyPrice price)
    {
        // Use the authoritative locked read, not a stale instance retained by a caller-owned context.
        var local = dbContext.RoomDailyPrices.Local.SingleOrDefault(row => row.Id == price.Id);
        if (local is not null) dbContext.Entry(local).State = EntityState.Detached;
        dbContext.Attach(price);
    }

    private async Task<IReadOnlyList<RoomDailyPriceResponse>> PersistPricingOperationAsync(int userId, int propertyId,
        string kind, PricingGuestType? sourceGuestType, IReadOnlyList<PricingWriteCell> cells,
        IReadOnlyList<RoomDailyPrice> updated, IReadOnlyDictionary<int, string> roomNames,
        IReadOnlyDictionary<int, int> previousAuditIds, IDbContextTransaction? transaction, CancellationToken ct)
    {
        var ambient = transaction is null ? dbContext.Database.CurrentTransaction : null;
        if (ambient is null)
            return await PersistPricingOperationCoreAsync(userId, propertyId, kind, sourceGuestType, cells, updated,
                roomNames, previousAuditIds, transaction, ct);
        if (!ambient.SupportsSavepoints)
            throw new InvalidOperationException("ثبت اتمیک قیمت و تاریخچه به پشتیبانی از نقطهٔ بازگشت نیاز دارد.");
        var savepoint = "Pricing_" + Guid.NewGuid().ToString("N")[..20];
        var oldAudits = dbContext.ChangeTracker.Entries<AuditLog>().Select(entry => entry.Entity).ToHashSet();
        var oldHistory = dbContext.ChangeTracker.Entries<RoomDailyPriceHistory>().Select(entry => entry.Entity).ToHashSet();
        await ambient.CreateSavepointAsync(savepoint, ct);
        try
        {
            var result = await PersistPricingOperationCoreAsync(userId, propertyId, kind, sourceGuestType, cells, updated,
                roomNames, previousAuditIds, transaction, ct);
            await ambient.ReleaseSavepointAsync(savepoint, ct);
            return result;
        }
        catch
        {
            await ambient.RollbackToSavepointAsync(savepoint, CancellationToken.None);
            foreach (var entry in dbContext.ChangeTracker.Entries<AuditLog>().Where(entry => !oldAudits.Contains(entry.Entity)).ToArray())
                entry.State = EntityState.Detached;
            foreach (var entry in dbContext.ChangeTracker.Entries<RoomDailyPriceHistory>().Where(entry => !oldHistory.Contains(entry.Entity)).ToArray())
                entry.State = EntityState.Detached;
            foreach (var price in updated) dbContext.Entry(price).State = EntityState.Detached;
            throw;
        }
    }

    private async Task<IReadOnlyList<RoomDailyPriceResponse>> PersistPricingOperationCoreAsync(int userId, int propertyId,
        string kind, PricingGuestType? sourceGuestType, IReadOnlyList<PricingWriteCell> cells,
        IReadOnlyList<RoomDailyPrice> updated, IReadOnlyDictionary<int, string> roomNames,
        IReadOnlyDictionary<int, int> previousAuditIds, IDbContextTransaction? transaction, CancellationToken ct)
    {
        // First persist only prices; then capture generated IDs and actual database decimal precision.
        await dbContext.SaveChangesAsync(ct);
        if (cells.Count == 0)
        {
            if (transaction is not null) await transaction.CommitAsync(ct);
            return [];
        }
        var ids = cells.Select(cell => cell.RoomTypeId).Distinct().ToArray();
        var dates = cells.Select(cell => cell.Date).Distinct().ToArray();
        var guestTypes = cells.Select(cell => cell.GuestType).Distinct().ToArray();
        var persisted = await dbContext.RoomDailyPrices.AsNoTracking().Where(price => ids.Contains(price.RoomTypeId) &&
            dates.Contains(price.Date) && guestTypes.Contains(price.GuestType))
            .ToDictionaryAsync(price => (price.RoomTypeId, price.Date, price.GuestType), ct);
        var changed = cells.Where(cell => cell.Before is null || cell.Before.BasePrice !=
            persisted[(cell.RoomTypeId, cell.Date, cell.GuestType)].BasePrice).ToArray();
        Guid? operationId = changed.Length == 0 ? null : Guid.NewGuid();
        if (operationId.HasValue)
        {
            var history = BuildHistory(propertyId, userId, changed.Select(cell => new PriceHistoryChange(cell.RoomTypeId,
                cell.Date, cell.GuestType, cell.Before?.BasePrice ?? 0,
                persisted[(cell.RoomTypeId, cell.Date, cell.GuestType)].BasePrice))
                .Where(change => change.OldBasePrice != change.NewBasePrice).ToArray()).ToList();
            dbContext.RoomDailyPriceHistory.AddRange(history);
            var previousLogs = dbContext.ChangeTracker.Entries<AuditLog>().Select(entry => entry.Entity).ToHashSet();
            auditLogService.RecordPriceChanges(userId, propertyId, history, roomNames);
            var logs = dbContext.ChangeTracker.Entries<AuditLog>().Where(entry => entry.State == EntityState.Added &&
                !previousLogs.Contains(entry.Entity)).Select(entry => entry.Entity).ToList();
            foreach (var group in changed.GroupBy(cell => cell.RoomTypeId))
            {
                var log = logs.SingleOrDefault(log => log.EntityId == group.Key);
                if (log is null)
                {
                    // Creating an explicitly zero-priced record changes existence, not the monetary history.
                    log = new AuditLog { UserId = userId, PropertyId = propertyId, Action = AuditAction.PriceChanged,
                        EntityType = "RoomDailyPrice", EntityId = group.Key, EntityName = roomNames[group.Key],
                        Description = "Room daily prices changed.", NewValuesJson = JsonSerializer.Serialize(new
                        {
                            ChangedCellCount = 0, RoomTypeCount = 1, GuestType = group.First().GuestType.ToString(),
                            From = group.Min(cell => cell.Date).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
                            To = group.Max(cell => cell.Date).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)
                        }) };
                    dbContext.AuditLogs.Add(log);
                }
                var json = JsonNode.Parse(log.NewValuesJson!)!.AsObject();
                json["PricingOperationId"] = operationId.Value.ToString();
                json["PricingOperation"] = JsonSerializer.SerializeToNode(new
                {
                    Version = 1, OperationId = operationId.Value, ActorUserId = userId, PropertyId = propertyId,
                    Kind = kind, SourceGuestType = sourceGuestType, OperationCellCount = changed.Length,
                    OperationRoomTypeCount = changed.Select(cell => cell.RoomTypeId).Distinct().Count(),
                    RevisionKind = "AppendOnlyAudit", // The enclosing audit ID orders revisions under RoomTypes locks.
                    Cells = group.OrderBy(cell => cell.Date).Select(cell => new
                    {
                        cell.RoomTypeId, cell.Date, cell.GuestType, PreviousRecordExists = cell.Before is not null,
                        cell.Before, After = PricingRecordSnapshot.From(persisted[(cell.RoomTypeId, cell.Date, cell.GuestType)]),
                        cell.Source, PreviousRoomAuditId = previousAuditIds.TryGetValue(cell.RoomTypeId, out var previousId) ? (int?)previousId : null,
                        RevisionOperationId = operationId.Value
                    }).ToArray()
                });
                log.NewValuesJson = json.ToJsonString();
            }
            await dbContext.SaveChangesAsync(ct);
        }
        if (transaction is not null) await transaction.CommitAsync(ct);
        var committedId = dbContext.Database.IsRelational() && transaction is null ? null : operationId;
        return updated.OrderBy(price => price.Date).ThenBy(price => price.RoomTypeId).Select(price =>
        {
            var result = Map(persisted[(price.RoomTypeId, price.Date, price.GuestType)]);
            result.PricingOperationId = committedId;
            return result;
        }).ToArray();
    }
}

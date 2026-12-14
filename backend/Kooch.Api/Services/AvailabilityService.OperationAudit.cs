using System.Text.Json;
using System.Text.Json.Nodes;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace Kooch.Api.Services;

public partial class AvailabilityService
{
    private sealed record InventoryRecordSnapshot(int Id, int AvailableCount, AvailabilityStatus Status,
        bool IsClosed, int? MinNightsOverride, decimal Price, decimal? OriginalPrice, byte[]? RowVersion = null)
    {
        internal static InventoryRecordSnapshot From(Availability row) => new(row.Id, row.AvailableCount,
            row.Status, row.IsClosed, row.MinNightsOverride, row.Price, row.OriginalPrice, row.RowVersion);
    }

    private sealed record InventoryClaimSnapshot(int ReservationId, int RoomTypeId, int? RoomId,
        DateOnly CheckInDate, DateOnly CheckOutDate, ReservationStatus Status, byte[] RowVersion);

    private async Task<Guid?> PersistInventoryOperationAsync(int userId, int propertyId,
        IReadOnlyList<InventoryPlan> plans, IDbContextTransaction? transaction, CancellationToken ct)
    {
        dbContext.ChangeTracker.DetectChanges();
        var changedCells = dbContext.ChangeTracker.Entries<Availability>()
            .Where(entry => entry.State is EntityState.Added or EntityState.Modified)
            .Select(entry => (entry.Entity.RoomTypeId, entry.Entity.Date)).ToHashSet();
        var changed = plans.Where(plan => changedCells.Contains((plan.RoomType.Id, plan.Date))).ToArray();
        var previousLogs = dbContext.ChangeTracker.Entries<AuditLog>().Select(entry => entry.Entity).ToHashSet();
        auditLogService.RecordInventoryChanges(userId, propertyId, plans.Select(plan => plan.RoomType.Id).Distinct().ToArray());
        var logs = dbContext.ChangeTracker.Entries<AuditLog>()
            .Where(entry => entry.State == EntityState.Added && !previousLogs.Contains(entry.Entity))
            .Select(entry => entry.Entity).ToList();

        // Audit is append-only. Defer its FIRST insert until database-generated versions are available.
        foreach (var log in logs) dbContext.Entry(log).State = EntityState.Detached;
        await dbContext.SaveChangesAsync(ct);

        Guid? operationId = changed.Length == 0 ? null : Guid.NewGuid();
        if (operationId.HasValue)
        {
            // Read persisted values as well as generated versions (e.g. decimal database precision).
            var ids = plans.Select(plan => plan.RoomType.Id).Distinct().ToArray();
            var from = plans.Min(plan => plan.Date);
            var to = plans.Max(plan => plan.Date);
            var rows = await dbContext.Availabilities.AsNoTracking().Where(row => ids.Contains(row.RoomTypeId) &&
                row.Date >= from && row.Date <= to).ToDictionaryAsync(row => (row.RoomTypeId, row.Date), ct);
            // Legacy writes may change only Price/OriginalPrice, which the inventory field audit omits.
            if (logs.Count == 0)
                logs.Add(new AuditLog { UserId = userId, PropertyId = propertyId,
                    Action = AuditAction.InventoryChanged, EntityType = nameof(Availability),
                    Description = "Room availability changed." });
            foreach (var log in logs)
            {
                var values = log.NewValuesJson is null ? new JsonObject() : JsonNode.Parse(log.NewValuesJson)!.AsObject();
                values["InventoryOperationId"] = operationId.Value.ToString();
                log.NewValuesJson = values.ToJsonString();
            }
            var first = JsonNode.Parse(logs[0].NewValuesJson!)!.AsObject();
            first["InventoryOperation"] = JsonSerializer.SerializeToNode(new
            {
                Version = 1, OperationId = operationId.Value, ActorUserId = userId, PropertyId = propertyId,
                CapturedAtUtc = DateTime.UtcNow,
                // Include the complete selected scope, including unchanged cells, once per operation.
                Cells = plans.Select(plan =>
                {
                    var row = rows[(plan.RoomType.Id, plan.Date)];
                    return new
                    {
                        RoomTypeId = plan.RoomType.Id, plan.Date, PreviousRecordExists = plan.Before is not null,
                        Before = plan.Before, After = InventoryRecordSnapshot.From(row),
                        PhysicalCapacity = plan.RoomType.TotalInventory, plan.RoomType.InventoryMode,
                        ClaimedCapacity = plan.Night.ClaimedCapacity, plan.Claims,
                        BeforeViolatesInventoryInvariants = plan.Night.ConfiguredCapacity < plan.Night.ClaimedCapacity ||
                            plan.Night.ConfiguredCapacity > plan.RoomType.TotalInventory || plan.Night.ConfiguredCapacity < 0,
                        PostWriteRowVersion = row.RowVersion,
                        HasDatabaseRowVersion = dbContext.Database.IsSqlServer() && row.RowVersion.Length > 0,
                        RestorationRequiresValidation = true
                    };
                }).ToArray()
            });
            logs[0].NewValuesJson = first.ToJsonString();
        }
        dbContext.AuditLogs.AddRange(logs);
        if (logs.Count > 0) await dbContext.SaveChangesAsync(ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        // An ambient transaction belongs to the caller; it has not committed yet.
        return dbContext.Database.IsRelational() && transaction is null ? null : operationId;
    }
}

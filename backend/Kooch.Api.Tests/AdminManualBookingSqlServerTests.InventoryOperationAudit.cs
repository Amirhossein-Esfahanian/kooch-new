using System.Data;
using System.Text.Json;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    [SqlServerWalletFact]
    public async Task InventoryOperationAudit_CapturesGeneratedVersionsBeforeCommitAndPublishesOneIdAfterCommit()
    {
        var seed = await SeedAsync();
        int reservationId;
        await using (var preparation = Open())
        {
            reservationId = (await Reservations(preparation).CreateAsync(Request(seed, 1),
                (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            await Reservations(preparation).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin));
        }
        var gate = new CommitGate();
        await using var db = Open(gate);
        var operation = InventoryWriter(db).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, new() { RemainingCapacity = 1, IsClosed = false,
                Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival },
                    new() { RoomTypeId = seed.RoomTypeId, Date = Arrival.AddDays(2) }] });
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        try
        {
            Assert.False(operation.IsCompleted);
            var snapshots = db.AuditLogs.Local.Select(log => JsonDocument.Parse(log.NewValuesJson!).RootElement.Clone())
                .Where(json => json.TryGetProperty("InventoryOperation", out _)).ToArray();
            var cells = Assert.Single(snapshots).GetProperty("InventoryOperation").GetProperty("Cells").EnumerateArray().ToArray();
            Assert.Equal(2, cells.Length);
            foreach (var cell in cells)
            {
                var row = db.Availabilities.Local.Single(row => row.Date.ToString("yyyy-MM-dd") == cell.GetProperty("Date").GetString());
                Assert.True(cell.GetProperty("HasDatabaseRowVersion").GetBoolean());
                Assert.Equal(8, row.RowVersion.Length);
                Assert.Equal(row.RowVersion, cell.GetProperty("PostWriteRowVersion").GetBytesFromBase64());
                Assert.Equal(row.Id, cell.GetProperty("After").GetProperty("Id").GetInt32());
            }
            Assert.True(cells[0].GetProperty("PreviousRecordExists").GetBoolean());
            Assert.False(cells[1].GetProperty("PreviousRecordExists").GetBoolean());
            Assert.Equal(reservationId, Assert.Single(cells[0].GetProperty("Claims").EnumerateArray())
                .GetProperty("ReservationId").GetInt32());
            Assert.Equal(8, Assert.Single(cells[0].GetProperty("Claims").EnumerateArray())
                .GetProperty("RowVersion").GetBytesFromBase64().Length);
            Assert.Empty(cells[1].GetProperty("Claims").EnumerateArray());
        }
        finally { gate.Release.TrySetResult(); }
        var result = await operation;
        var id = Assert.Single(result.Select(row => row.InventoryOperationId).Distinct());
        Assert.NotNull(id);
        await using var verify = Open();
        var logs = await verify.AuditLogs.Where(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.InventoryChanged).ToListAsync();
        Assert.Equal(2, logs.Count);
        Assert.All(logs, log => Assert.Equal(id.ToString(), JsonDocument.Parse(log.NewValuesJson!)
            .RootElement.GetProperty("InventoryOperationId").GetString()));
    }

    [SqlServerWalletFact]
    public async Task InventoryOperationAudit_AuditInsertFailureRollsBackAlreadyPersistedInventory()
    {
        var seed = await SeedAsync();
        await using var db = Open(new FailOperationAuditInsert());
        await Assert.ThrowsAsync<IOException>(() => InventoryWriter(db).UpsertInventoryDayAsync(seed.AdminId,
            UserRole.SuperAdmin, seed.PropertyId, new() { RoomTypeId = seed.RoomTypeId, Date = Arrival, RemainingCapacity = 1 }));
        await using var verify = Open();
        Assert.Equal(3, (await verify.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).AvailableCount);
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.InventoryChanged));
    }

    [SqlServerWalletFact]
    public async Task InventoryOperationAudit_AmbientTransactionDoesNotPublishUncommittedId()
    {
        var seed = await SeedAsync();
        await using var db = Open();
        await using (var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable))
        {
            var response = await InventoryWriter(db).UpsertInventoryDayAsync(seed.AdminId, UserRole.SuperAdmin,
                seed.PropertyId, new() { RoomTypeId = seed.RoomTypeId, Date = Arrival, RemainingCapacity = 1 });
            Assert.Null(response.InventoryOperationId);
            Assert.Contains(db.AuditLogs.Local, log => log.NewValuesJson!.Contains("InventoryOperation"));
            await transaction.RollbackAsync();
        }
        await using var verify = Open();
        Assert.Equal(3, (await verify.Availabilities.SingleAsync(row => row.RoomTypeId == seed.RoomTypeId && row.Date == Arrival)).AvailableCount);
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.InventoryChanged));
    }

    private sealed class FailOperationAuditInsert : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            if (eventData.Context!.ChangeTracker.Entries<AuditLog>().Any(entry => entry.State == EntityState.Added &&
                entry.Entity.NewValuesJson?.Contains("InventoryOperation") == true))
                throw new IOException("Injected operation audit insert failure.");
            return ValueTask.FromResult(result);
        }
    }
}

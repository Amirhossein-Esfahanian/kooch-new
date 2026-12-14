using System.Data;
using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Pricing;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private static RoomDailyPriceService PriceWriter(KoochDbContext db) => new(db,
        new PropertyAccessService(db), new AuditLogService(db, null!));
    private static BulkRoomDailyPriceRequest PriceUpdate(Seed seed, decimal amount) => new()
    {
        BasePrice = amount, Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival },
            new() { RoomTypeId = seed.RoomTypeId, Date = Arrival.AddDays(1) }]
    };
    private static CopyRoomDailyPriceRequest PriceCopy(Seed seed) => new()
    {
        SourceGuestType = PricingGuestType.Iranian, DestinationGuestType = PricingGuestType.Foreign,
        Items = PriceUpdate(seed, 0).Items
    };
    private static JsonElement PriceOperation(AuditLog log) => JsonDocument.Parse(log.NewValuesJson!).RootElement
        .GetProperty("PricingOperation").Clone();

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_ExactDatabasePrecisionAndRevisionAreCapturedBeforeCommit()
    {
        var seed = await SeedAsync(); var gate = new CommitGate(); await using var db = Open(gate);
        var operation = PriceWriter(db).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            PriceUpdate(seed, 123.456m));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        try
        {
            Assert.False(operation.IsCompleted);
            var log = Assert.Single(db.AuditLogs.Local); var snapshot = PriceOperation(log);
            Assert.True(log.Id > 0);
            Assert.All(snapshot.GetProperty("Cells").EnumerateArray(), cell =>
            {
                Assert.True(cell.GetProperty("PreviousRecordExists").GetBoolean());
                Assert.Equal(100, cell.GetProperty("Before").GetProperty("BasePrice").GetDecimal());
                Assert.Equal(123.46m, cell.GetProperty("After").GetProperty("BasePrice").GetDecimal());
                Assert.Equal(cell.GetProperty("Before").GetProperty("Id").GetInt32(), cell.GetProperty("After").GetProperty("Id").GetInt32());
                Assert.Equal(snapshot.GetProperty("OperationId").GetString(), cell.GetProperty("RevisionOperationId").GetString());
            });
            Assert.All(db.RoomDailyPriceHistory.Local, history => { Assert.Equal(log.Id, history.AuditLogId);
                Assert.Equal(100, history.OldBasePrice); Assert.Equal(123.46m, history.NewBasePrice); });
        }
        finally { gate.Release.TrySetResult(); }
        var saved = await operation;
        var id = Assert.Single(saved.Select(price => price.PricingOperationId).Distinct()); Assert.NotNull(id);
        Assert.All(saved, price => Assert.Equal(123.46m, price.BasePrice));
        await using var verify = Open();
        var committed = await verify.AuditLogs.SingleAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged);
        Assert.Equal(id.ToString(), PriceOperation(committed).GetProperty("OperationId").GetString());
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_ConcurrentBulkReadsLatestValuesAndAdvancesRevisionDespiteTrackedStaleCopy()
    {
        var seed = await SeedAsync(); var gate = new CommitGate(); var signal = new CommandSignal();
        await using var first = Open(gate); await using var second = Open(signal);
        await second.RoomDailyPrices.Where(price => price.RoomTypeId == seed.RoomTypeId).LoadAsync();
        var left = PriceWriter(first).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var right = PriceWriter(second).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 200));
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(right.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        var a = await left; var b = await right;
        Assert.NotEqual(a[0].PricingOperationId, b[0].PricingOperationId);
        await using var verify = Open();
        var logs = await verify.AuditLogs.Where(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged)
            .OrderBy(log => log.Id).ToArrayAsync(); Assert.Equal(2, logs.Length);
        Assert.All(PriceOperation(logs[1]).GetProperty("Cells").EnumerateArray(), cell =>
        {
            Assert.Equal(150, cell.GetProperty("Before").GetProperty("BasePrice").GetDecimal());
            Assert.Equal(200, cell.GetProperty("After").GetProperty("BasePrice").GetDecimal());
            Assert.Equal(logs[0].Id, cell.GetProperty("PreviousRoomAuditId").GetInt32());
        });
        Assert.All(await verify.RoomDailyPriceHistory.Where(history => history.AuditLogId == logs[1].Id).ToArrayAsync(),
            history => Assert.Equal(150, history.OldBasePrice));
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_CopyAndBulkSerializeInBothOrdersAndDoNotMixSourceRevisions()
    {
        foreach (var bulkFirst in new[] { false, true })
        {
            var seed = await SeedAsync(); var gate = new CommitGate(); var signal = new CommandSignal();
            await using var first = Open(gate); await using var second = Open(signal);
            Task left = bulkFirst
                ? PriceWriter(first).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150))
                : PriceWriter(first).CopyAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceCopy(seed));
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            Task right = bulkFirst
                ? PriceWriter(second).CopyAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceCopy(seed))
                : PriceWriter(second).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150));
            try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); Assert.False(right.IsCompleted); }
            finally { gate.Release.TrySetResult(); }
            await left; await right;
            await using var verify = Open();
            Assert.All(await verify.RoomDailyPrices.Where(price => price.RoomTypeId == seed.RoomTypeId && price.GuestType == PricingGuestType.Foreign).ToArrayAsync(),
                price => Assert.Equal(bulkFirst ? 150m : 100m, price.BasePrice));
            var logs = await verify.AuditLogs.Where(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged).OrderBy(log => log.Id).ToArrayAsync();
            Assert.Equal(2, logs.Length);
            var snapshot = PriceOperation(logs[bulkFirst ? 1 : 0]);
            Assert.Equal("Copy", snapshot.GetProperty("Kind").GetString());
            Assert.All(snapshot.GetProperty("Cells").EnumerateArray(), cell =>
            {
                Assert.False(cell.GetProperty("PreviousRecordExists").GetBoolean());
                Assert.True(cell.GetProperty("After").GetProperty("Id").GetInt32() > 0);
                Assert.Equal(bulkFirst ? 150m : 100m, cell.GetProperty("Source").GetProperty("BasePrice").GetDecimal());
            });
        }
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_CommitFailureRollsBackBulkAndCopyPricesHistoryAndAudit()
    {
        foreach (var copy in new[] { false, true })
        {
            var seed = await SeedAsync(); var gate = new CommitGate(fail: true); await using var write = Open(gate);
            Task operation = copy
                ? PriceWriter(write).CopyAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceCopy(seed))
                : PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150));
            try { await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); }
            finally { gate.Release.TrySetResult(); }
            await Assert.ThrowsAsync<IOException>(async () => await operation);
            await using var verify = Open();
            var prices = await verify.RoomDailyPrices.Where(price => price.RoomTypeId == seed.RoomTypeId).ToArrayAsync();
            Assert.Equal(2, prices.Length); Assert.All(prices, price => Assert.Equal(100, price.BasePrice));
            Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged));
            Assert.False(await verify.RoomDailyPriceHistory.AnyAsync(history => history.PropertyId == seed.PropertyId));
        }
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_AuditOrHistoryInsertFailureRollsBackPersistedPrices()
    {
        foreach (var failHistory in new[] { false, true })
        {
            var seed = await SeedAsync(); await using var write = Open(new FailPricingMetadataInsert(failHistory));
            await Assert.ThrowsAsync<IOException>(() => PriceWriter(write).BulkUpdateAsync(seed.AdminId,
                UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150)));
            await using var verify = Open();
            Assert.All(await verify.RoomDailyPrices.Where(price => price.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), price => Assert.Equal(100, price.BasePrice));
            Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged));
            Assert.False(await verify.RoomDailyPriceHistory.AnyAsync(history => history.PropertyId == seed.PropertyId));
        }
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_AmbientTransactionDoesNotPublishUncommittedOperationIds()
    {
        var seed = await SeedAsync(); await using var write = Open();
        await using (var transaction = await write.Database.BeginTransactionAsync(IsolationLevel.Serializable))
        {
            Assert.All(await PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150)),
                price => Assert.Null(price.PricingOperationId));
            Assert.All(await PriceWriter(write).CopyAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceCopy(seed)),
                price => Assert.Null(price.PricingOperationId));
            await transaction.RollbackAsync();
        }
        await using var verify = Open();
        Assert.Equal(2, await verify.RoomDailyPrices.CountAsync(price => price.RoomTypeId == seed.RoomTypeId));
        Assert.All(await verify.RoomDailyPrices.Where(price => price.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), price => Assert.Equal(100, price.BasePrice));
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged));
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_IndependentRoomWritersCommitWithSeparateRevisionHeads()
    {
        var seed = await SeedAsync(); int otherRoomId;
        await using (var setup = Open())
        {
            var room = new RoomType { PropertyId = seed.PropertyId, Name = "Independent", Slug = $"independent-{Guid.NewGuid():N}", IsActive = true };
            setup.RoomTypes.Add(room); await setup.SaveChangesAsync(); otherRoomId = room.Id;
        }
        var gate = new CommitGate(); await using var first = Open(gate); await using var second = Open();
        var left = PriceWriter(first).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, PriceUpdate(seed, 150));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var right = PriceWriter(second).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId,
            new() { BasePrice = 200, Items = [new() { RoomTypeId = otherRoomId, Date = Arrival }] });
        try { await Task.WhenAny(right, Task.Delay(100)); } // Serializable price-range locks may legitimately wait.
        finally { gate.Release.TrySetResult(); }
        await left; var saved = await right.WaitAsync(TimeSpan.FromSeconds(30));
        Assert.NotNull(saved.Single().PricingOperationId);
        await using var verify = Open();
        var log = await verify.AuditLogs.SingleAsync(log => log.PropertyId == seed.PropertyId && log.EntityId == otherRoomId && log.Action == AuditAction.PriceChanged);
        Assert.Equal(JsonValueKind.Null, Assert.Single(PriceOperation(log).GetProperty("Cells").EnumerateArray())
            .GetProperty("PreviousRoomAuditId").ValueKind);
    }

    [SqlServerWalletFact]
    public async Task PricingOperationAudit_AmbientMetadataFailureCannotBeCommittedWithoutAudit()
    {
        var seed = await SeedAsync(); await using var write = Open(new FailPricingMetadataInsert(false));
        await using (var transaction = await write.Database.BeginTransactionAsync(IsolationLevel.Serializable))
        {
            await Assert.ThrowsAsync<IOException>(() => PriceWriter(write).BulkUpdateAsync(seed.AdminId, UserRole.SuperAdmin,
                seed.PropertyId, PriceUpdate(seed, 150)));
            Assert.DoesNotContain(write.ChangeTracker.Entries<AuditLog>(), entry => entry.State == EntityState.Added);
            Assert.DoesNotContain(write.ChangeTracker.Entries<RoomDailyPriceHistory>(), entry => entry.State == EntityState.Added);
            await write.SaveChangesAsync();
            await transaction.CommitAsync();
        }
        await using var verify = Open();
        Assert.All(await verify.RoomDailyPrices.Where(price => price.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), price => Assert.Equal(100, price.BasePrice));
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.PriceChanged));
        Assert.False(await verify.RoomDailyPriceHistory.AnyAsync(history => history.PropertyId == seed.PropertyId));
    }

    private sealed class FailPricingMetadataInsert(bool history) : SaveChangesInterceptor
    {
        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            var db = eventData.Context!;
            if (history ? db.ChangeTracker.Entries<RoomDailyPriceHistory>().Any(entry => entry.State == EntityState.Added)
                : db.ChangeTracker.Entries<AuditLog>().Any(entry => entry.State == EntityState.Added && entry.Entity.NewValuesJson?.Contains("PricingOperation") == true))
                throw new IOException("Injected pricing metadata persistence failure.");
            return ValueTask.FromResult(result);
        }
    }
}

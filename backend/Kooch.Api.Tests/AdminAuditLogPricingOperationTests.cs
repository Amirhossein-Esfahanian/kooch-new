using System.Text.Json;
using Kooch.Api.Dtos.Pricing;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminAuditLogTests
{
    private static JsonElement PricingSnapshot(AuditLog log) => JsonDocument.Parse(log.NewValuesJson!).RootElement
        .GetProperty("PricingOperation").Clone();

    [Fact]
    public async Task PricingOperation_BulkPreservesExactExistenceCoordinatesAndHistoryLinks()
    {
        await using var db = Memory(); await Seed(db);
        db.RoomTypes.Add(new RoomType { Id = 21, PropertyId = 10, Name = "Second", Slug = "second", IsActive = true });
        db.RoomDailyPrices.AddRange(new RoomDailyPrice { RoomTypeId = 20, Date = PriceDay, BasePrice = 0 },
            new RoomDailyPrice { RoomTypeId = 20, Date = PriceDay.AddDays(2), BasePrice = 100 });
        await db.SaveChangesAsync();
        var oldId = (await db.RoomDailyPrices.SingleAsync(row => row.Date == PriceDay)).Id;
        var pricing = new RoomDailyPriceService(db, new PropertyAccessService(db), Service(db));
        var saved = await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, new() { BasePrice = 100, Items =
            [new() { RoomTypeId = 20, Date = PriceDay }, new() { RoomTypeId = 20, Date = PriceDay.AddDays(1) },
             new() { RoomTypeId = 20, Date = PriceDay.AddDays(2) }, new() { RoomTypeId = 21, Date = PriceDay },
             new() { RoomTypeId = 20, Date = PriceDay }] });
        Assert.Equal(4, saved.Count);
        var id = Assert.Single(saved.Select(row => row.PricingOperationId).Distinct()); Assert.NotNull(id);
        var logs = await db.AuditLogs.OrderBy(log => log.Id).ToArrayAsync(); Assert.Equal(2, logs.Length);
        foreach (var log in logs)
        {
            var snapshot = PricingSnapshot(log);
            Assert.Equal(1, snapshot.GetProperty("Version").GetInt32());
            Assert.Equal(id.ToString(), snapshot.GetProperty("OperationId").GetString());
            Assert.Equal(3, snapshot.GetProperty("OperationCellCount").GetInt32());
            Assert.Equal(2, snapshot.GetProperty("OperationRoomTypeCount").GetInt32());
            Assert.Equal("AppendOnlyAudit", snapshot.GetProperty("RevisionKind").GetString());
            Assert.All(snapshot.GetProperty("Cells").EnumerateArray(), cell =>
            {
                Assert.Equal(log.EntityId, cell.GetProperty("RoomTypeId").GetInt32());
                Assert.Equal((int)PricingGuestType.Iranian, cell.GetProperty("GuestType").GetInt32());
                Assert.Equal(100, cell.GetProperty("After").GetProperty("BasePrice").GetDecimal());
                Assert.True(cell.GetProperty("After").GetProperty("Id").GetInt32() > 0);
                Assert.Equal(id.ToString(), cell.GetProperty("RevisionOperationId").GetString());
                Assert.Equal(JsonValueKind.Null, cell.GetProperty("PreviousRoomAuditId").ValueKind);
            });
        }
        var cells = PricingSnapshot(logs[0]).GetProperty("Cells").EnumerateArray().ToArray();
        Assert.Equal(2, cells.Length); Assert.True(cells[0].GetProperty("PreviousRecordExists").GetBoolean());
        Assert.Equal(oldId, cells[0].GetProperty("Before").GetProperty("Id").GetInt32());
        Assert.Equal(0, cells[0].GetProperty("Before").GetProperty("BasePrice").GetDecimal());
        Assert.False(cells[1].GetProperty("PreviousRecordExists").GetBoolean());
        Assert.Equal(JsonValueKind.Null, cells[1].GetProperty("Before").ValueKind);
        Assert.All(await db.RoomDailyPriceHistory.ToArrayAsync(), history => Assert.Contains(logs, log => log.Id == history.AuditLogId));
        var page = await Service(db).GetForAdminAsync(1, new());
        Assert.All(page.Items, item => Assert.DoesNotContain("PricingOperation", item.NewValues!.Keys));
    }

    [Fact]
    public async Task PricingOperation_ZeroCreationIsNotAMissingRecordOrAFakeMonetaryChange()
    {
        await using var db = Memory(); await Seed(db);
        (await db.SiteSettings.SingleAsync(setting => setting.Key == "pricing.minPrice")).Value = "0";
        await db.SaveChangesAsync();
        var pricing = new RoomDailyPriceService(db, new PropertyAccessService(db), Service(db));
        var request = new BulkRoomDailyPriceRequest { BasePrice = 0, Items = [new() { RoomTypeId = 20, Date = PriceDay }] };
        Assert.NotNull((await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, request)).Single().PricingOperationId);
        var log = Assert.Single(db.AuditLogs); var cell = Assert.Single(PricingSnapshot(log).GetProperty("Cells").EnumerateArray());
        Assert.False(cell.GetProperty("PreviousRecordExists").GetBoolean());
        Assert.Equal(0, cell.GetProperty("After").GetProperty("BasePrice").GetDecimal());
        Assert.Empty(db.RoomDailyPriceHistory);
        Assert.False(Assert.Single((await Service(db).GetForAdminAsync(1, new())).Items).HasPriceDetails);
        Assert.Null((await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, request)).Single().PricingOperationId);
        Assert.Single(db.AuditLogs);
        Assert.Null((await pricing.GetAsync(1, UserRole.SuperAdmin, 10, PriceDay, PriceDay, PricingGuestType.Iranian))
            .RoomTypes.Single().Days.Single().PricingOperationId);
    }

    [Fact]
    public async Task PricingOperation_CopySnapshotsOnlyAppliedDestinationsAndKeepsSourceAndMissingSourceBehavior()
    {
        await using var db = Memory(); await Seed(db);
        db.RoomDailyPrices.AddRange(new RoomDailyPrice { RoomTypeId = 20, Date = PriceDay, BasePrice = 100 },
            new RoomDailyPrice { RoomTypeId = 20, Date = PriceDay.AddDays(1), BasePrice = 150 },
            new RoomDailyPrice { RoomTypeId = 20, Date = PriceDay, GuestType = PricingGuestType.Foreign, BasePrice = 200 },
            new RoomDailyPrice { RoomTypeId = 20, Date = PriceDay.AddDays(2), GuestType = PricingGuestType.Foreign, BasePrice = 500 });
        await db.SaveChangesAsync();
        var pricing = new RoomDailyPriceService(db, new PropertyAccessService(db), Service(db));
        var request = new CopyRoomDailyPriceRequest { SourceGuestType = PricingGuestType.Iranian,
            DestinationGuestType = PricingGuestType.Foreign, Items = Enumerable.Range(0, 3).Select(offset =>
                new RoomDailyPriceCellRequest { RoomTypeId = 20, Date = PriceDay.AddDays(offset) }).ToArray() };
        var saved = await pricing.CopyAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.Equal(new[] { 100m, 150m }, saved.Select(row => row.BasePrice));
        Assert.NotNull(Assert.Single(saved.Select(row => row.PricingOperationId).Distinct()));
        var snapshot = PricingSnapshot(Assert.Single(db.AuditLogs)); Assert.Equal("Copy", snapshot.GetProperty("Kind").GetString());
        var cells = snapshot.GetProperty("Cells").EnumerateArray().ToArray(); Assert.Equal(2, cells.Length);
        Assert.Equal(200, cells[0].GetProperty("Before").GetProperty("BasePrice").GetDecimal());
        Assert.Equal(100, cells[0].GetProperty("Source").GetProperty("BasePrice").GetDecimal());
        Assert.False(cells[1].GetProperty("PreviousRecordExists").GetBoolean());
        Assert.All(cells, cell => Assert.Equal((int)PricingGuestType.Foreign, cell.GetProperty("GuestType").GetInt32()));
        Assert.Equal(500, (await db.RoomDailyPrices.SingleAsync(row => row.Date == PriceDay.AddDays(2))).BasePrice);
        Assert.All(await pricing.CopyAsync(1, UserRole.SuperAdmin, 10, request), row => Assert.Null(row.PricingOperationId));
        Assert.Single(db.AuditLogs);
    }

    [Fact]
    public async Task PricingOperation_RevisionChangesOnValueRoundTripButNotNoOp()
    {
        await using var db = Memory(); await Seed(db);
        var pricing = new RoomDailyPriceService(db, new PropertyAccessService(db), Service(db));
        var request = new BulkRoomDailyPriceRequest { BasePrice = 100, Items = [new() { RoomTypeId = 20, Date = PriceDay }] };
        var first = (await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, request)).Single().PricingOperationId;
        var firstAudit = Assert.Single(db.AuditLogs).Id;
        Assert.Null((await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, request)).Single().PricingOperationId);
        request.BasePrice = 200; await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, request);
        request.BasePrice = 100; var last = (await pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 10, request)).Single().PricingOperationId;
        Assert.NotEqual(first, last);
        var logs = await db.AuditLogs.OrderBy(log => log.Id).ToArrayAsync(); Assert.Equal(3, logs.Length);
        Assert.Equal(firstAudit, Assert.Single(PricingSnapshot(logs[1]).GetProperty("Cells").EnumerateArray())
            .GetProperty("PreviousRoomAuditId").GetInt32());
        Assert.Equal(logs[1].Id, Assert.Single(PricingSnapshot(logs[2]).GetProperty("Cells").EnumerateArray())
            .GetProperty("PreviousRoomAuditId").GetInt32());
        Assert.True(logs[2].Id > logs[0].Id);
    }

    [Fact]
    public async Task PricingOperation_PermissionsAndPropertyScopeStillRejectWithoutWrites()
    {
        await using var db = Memory(); await Seed(db);
        db.Properties.Add(new Property { Id = 11, OwnerId = 1, DestinationId = 1, Name = "Other", Slug = "other" });
        await db.SaveChangesAsync();
        var pricing = new RoomDailyPriceService(db, new PropertyAccessService(db), Service(db));
        var items = new[] { new RoomDailyPriceCellRequest { RoomTypeId = 20, Date = PriceDay } };
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => pricing.BulkUpdateAsync(2, UserRole.AdminAssistant, 10,
            new() { BasePrice = 100, Items = items }));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => pricing.CopyAsync(2, UserRole.AdminAssistant, 10,
            new() { SourceGuestType = PricingGuestType.Iranian, DestinationGuestType = PricingGuestType.Foreign, Items = items }));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => pricing.BulkUpdateAsync(1, UserRole.SuperAdmin, 11,
            new() { BasePrice = 100, Items = items }));
        Assert.Empty(db.RoomDailyPrices); Assert.Empty(db.AuditLogs); Assert.Empty(db.RoomDailyPriceHistory);
    }
}

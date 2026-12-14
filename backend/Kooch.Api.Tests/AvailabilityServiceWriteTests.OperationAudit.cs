using System.Text.Json;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AvailabilityServiceWriteTests
{
    private static JsonElement OperationSnapshot(IEnumerable<AuditLog> logs) => logs
        .Select(log => JsonDocument.Parse(log.NewValuesJson!).RootElement.Clone())
        .Single(json => json.TryGetProperty("InventoryOperation", out _)).GetProperty("InventoryOperation");

    [Theory]
    [InlineData(0)] [InlineData(1)] [InlineData(2)] [InlineData(3)] [InlineData(4)]
    public async Task OperationAudit_AllWriteRoutesCaptureExactBeforeAfterAndClaims(int route)
    {
        await using var db = Open(); await Seed(db);
        var row = await db.Availabilities.SingleAsync();
        row.Price = 150; row.OriginalPrice = 200; row.MinNightsOverride = 2;
        await db.SaveChangesAsync();
        var service = Service(db);
        Guid? id;
        switch (route)
        {
            case 0: id = (await service.UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(2))).InventoryOperationId; break;
            case 1: id = (await service.UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, Update(2))).InventoryOperationId; break;
            case 2: id = (await service.BulkUpdateInventoryAsync(1, UserRole.SuperAdmin, 10,
                new() { RoomTypeId = 20, StartDate = Day, EndDate = Day, RemainingCapacity = 2 })).InventoryOperationId; break;
            case 3: id = (await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10,
                new() { Items = [new() { RoomTypeId = 20, Date = Day }], RemainingCapacity = 2 })).Single().InventoryOperationId; break;
            default: id = (await service.SetAsync(1, UserRole.SuperAdmin, 20,
                new() { StartDate = Day, EndDate = Day, RemainingCapacity = 2, Price = 150,
                    OriginalPrice = 200, MinNightsOverride = 2 })).Single().InventoryOperationId; break;
        }
        Assert.NotNull(id);
        var log = Assert.Single(db.AuditLogs);
        using var legacy = JsonDocument.Parse(log.NewValuesJson!);
        Assert.Equal(3, legacy.RootElement.GetProperty("AvailableCount").GetInt32());
        Assert.Equal(id.ToString(), legacy.RootElement.GetProperty("InventoryOperationId").GetString());
        var snapshot = OperationSnapshot([log]);
        Assert.Equal(1, snapshot.GetProperty("Version").GetInt32());
        Assert.Equal(id.ToString(), snapshot.GetProperty("OperationId").GetString());
        var cell = Assert.Single(snapshot.GetProperty("Cells").EnumerateArray());
        Assert.Equal(20, cell.GetProperty("RoomTypeId").GetInt32());
        Assert.Equal(Day.ToString("yyyy-MM-dd"), cell.GetProperty("Date").GetString());
        Assert.True(cell.GetProperty("PreviousRecordExists").GetBoolean());
        Assert.Equal(4, cell.GetProperty("PhysicalCapacity").GetInt32());
        Assert.Equal(1, cell.GetProperty("Before").GetProperty("AvailableCount").GetInt32());
        Assert.Equal(150, cell.GetProperty("Before").GetProperty("Price").GetDecimal());
        Assert.Equal(200, cell.GetProperty("Before").GetProperty("OriginalPrice").GetDecimal());
        Assert.Equal(2, cell.GetProperty("Before").GetProperty("MinNightsOverride").GetInt32());
        Assert.Equal(3, cell.GetProperty("After").GetProperty("AvailableCount").GetInt32());
        Assert.Equal((int)AvailabilityStatus.Available, cell.GetProperty("After").GetProperty("Status").GetInt32());
        Assert.False(cell.GetProperty("After").GetProperty("IsClosed").GetBoolean());
        Assert.Equal(1, Assert.Single(cell.GetProperty("Claims").EnumerateArray()).GetProperty("ReservationId").GetInt32());
        Assert.False(cell.GetProperty("BeforeViolatesInventoryInvariants").GetBoolean());
        Assert.False(cell.GetProperty("HasDatabaseRowVersion").GetBoolean()); // InMemory is not SQL Server.
        Assert.True(cell.GetProperty("RestorationRequiresValidation").GetBoolean());
    }

    [Fact]
    public async Task OperationAudit_BulkIncludesNewAndExistingCellsWithOneOperationId()
    {
        await using var db = Open(); await Seed(db);
        var response = await Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10,
            new() { RemainingCapacity = 2, IsClosed = false, Items = [new() { RoomTypeId = 20, Date = Day },
                new() { RoomTypeId = 20, Date = Day.AddDays(1) }] });
        var id = Assert.Single(response.Select(day => day.InventoryOperationId).Distinct());
        Assert.NotNull(id);
        var logs = await db.AuditLogs.ToListAsync();
        Assert.Equal(2, logs.Count);
        Assert.All(logs, log => Assert.Equal(id.ToString(), JsonDocument.Parse(log.NewValuesJson!)
            .RootElement.GetProperty("InventoryOperationId").GetString()));
        var cells = OperationSnapshot(logs).GetProperty("Cells").EnumerateArray().ToArray();
        Assert.Equal(2, cells.Length);
        Assert.True(cells[0].GetProperty("PreviousRecordExists").GetBoolean());
        Assert.False(cells[1].GetProperty("PreviousRecordExists").GetBoolean());
        Assert.Equal(JsonValueKind.Null, cells[1].GetProperty("Before").ValueKind);
        Assert.True(cells[1].GetProperty("After").GetProperty("Id").GetInt32() > 0);
        Assert.Empty(cells[1].GetProperty("Claims").EnumerateArray()); // Checkout exclusive.
        Assert.Null((await Service(db).GetPropertyInventoryAsync(1, UserRole.SuperAdmin, 10, Day, Day)).InventoryOperationId);
    }

    [Fact]
    public async Task OperationAudit_ConfirmedCorrectionRetainsUnsafeBeforeAndActualAdjustedAfter()
    {
        await using var db = Open(); await Seed(db, 3, 0, 1);
        var request = new BulkInventoryCellsRequest { RemainingCapacity = 3,
            Items = [new() { RoomTypeId = 20, Date = Day }] };
        var service = Service(db);
        var preview = await service.PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.Empty(db.AuditLogs);
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        var cell = Assert.Single(OperationSnapshot(db.AuditLogs).GetProperty("Cells").EnumerateArray());
        Assert.True(cell.GetProperty("BeforeViolatesInventoryInvariants").GetBoolean());
        Assert.Equal(0, cell.GetProperty("Before").GetProperty("AvailableCount").GetInt32());
        Assert.Equal(3, cell.GetProperty("After").GetProperty("AvailableCount").GetInt32());
        Assert.Equal(1, cell.GetProperty("ClaimedCapacity").GetInt32());
    }

    [Fact]
    public async Task OperationAudit_NoOpDoesNotManufactureAnOperation()
    {
        await using var db = Open(); await Seed(db);
        Assert.Null((await Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(0))).InventoryOperationId);
        Assert.Empty(db.AuditLogs);
    }
}

using System.ComponentModel.DataAnnotations;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using Kooch.Api.Controllers;
using Kooch.Api.Data;
using Kooch.Api.Dtos.CalendarOperations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminAuditLogTests
{
    private static readonly Guid DetailsId = Guid.Parse("ac7c4300-8d18-4f8e-b069-c370a6eb467d");
    private static readonly DateOnly DetailsDate = new(2020, 1, 1);
    private static object InventoryValue(int capacity) => new { Id = 41, AvailableCount = capacity,
        Status = AvailabilityStatus.OnRequest, IsClosed = true, MinNightsOverride = (int?)null,
        Price = 12.34m, OriginalPrice = (decimal?)null, RowVersion = Array.Empty<byte>() };
    private static JsonObject InventoryDetailsJson() => JsonSerializer.SerializeToNode(new
    {
        InventoryOperationId = DetailsId,
        InventoryOperation = new { Version = 1, OperationId = DetailsId, ActorUserId = 1, PropertyId = 10,
            CapturedAtUtc = DateTime.UtcNow, Cells = new[]
            {
                InventoryDetailsCell(DetailsDate, InventoryValue(1), InventoryValue(4)),
                InventoryDetailsCell(DetailsDate.AddDays(1), null, InventoryValue(0)),
                InventoryDetailsCell(DetailsDate.AddDays(2), InventoryValue(2), InventoryValue(2)),
            } }
    })!.AsObject();
    private static object InventoryDetailsCell(DateOnly date, object? before, object after) => new
    {
        RoomTypeId = 20, Date = date, PreviousRecordExists = before is not null, Before = before, After = after,
        PhysicalCapacity = 4, InventoryMode = InventoryMode.NamedRooms, ClaimedCapacity = 1,
        Claims = Array.Empty<object>(), BeforeViolatesInventoryInvariants = true,
        PostWriteRowVersion = Array.Empty<byte>(), HasDatabaseRowVersion = false, RestorationRequiresValidation = true
    };
    private static JsonObject PricingDetailsJson(int room = 20, int count = 2) => JsonSerializer.SerializeToNode(new
    {
        PricingOperationId = DetailsId,
        PricingOperation = new { Version = 1, OperationId = DetailsId, ActorUserId = 1, PropertyId = 10,
            Kind = "Copy", SourceGuestType = PricingGuestType.Iranian, OperationCellCount = count,
            OperationRoomTypeCount = count == 2 ? 1 : 2, RevisionKind = "AppendOnlyAudit",
            Cells = new object[] {
                new { RoomTypeId = room, Date = DetailsDate, GuestType = PricingGuestType.Foreign, PreviousRecordExists = false,
                    Before = (object?)null, After = new { Id = 50, BasePrice = 0m }, Source = new { Id = 60, BasePrice = 0m },
                    PreviousRoomAuditId = (int?)null, RevisionOperationId = DetailsId },
                new { RoomTypeId = room, Date = DetailsDate.AddDays(1), GuestType = PricingGuestType.Foreign, PreviousRecordExists = true,
                    Before = new { Id = 51, BasePrice = 0m }, After = new { Id = 51, BasePrice = 20.25m }, Source = new { Id = 61, BasePrice = 20.25m },
                    PreviousRoomAuditId = (int?)null, RevisionOperationId = DetailsId },
            } }
    })!.AsObject();
    private static async Task<AuditLog> AddDetailsAudit(KoochDbContext db, bool pricing, JsonObject? json = null, int actor = 1, int roomId = 20)
    {
        var log = new AuditLog { UserId = actor, PropertyId = 10, Action = pricing ? AuditAction.PriceChanged : AuditAction.InventoryChanged,
            EntityType = pricing ? "RoomDailyPrice" : nameof(Availability), EntityId = pricing ? roomId : 41,
            EntityName = pricing ? "Historical Room" : null, OccurredAtUtc = new DateTime(2020, 1, 2, 12, 0, 0, DateTimeKind.Utc),
            NewValuesJson = (json ?? (pricing ? PricingDetailsJson() : InventoryDetailsJson())).ToJsonString() };
        db.AuditLogs.Add(log); await db.SaveChangesAsync(); return log;
    }
    private sealed class NoCurrentClaims : IEffectiveAvailabilityService
    {
        public Task<IReadOnlyDictionary<int, EffectiveRoomTypeAvailability>> GetRangeAsync(IReadOnlyCollection<int> ids,
            DateOnly from, DateOnly to, int? excludedReservationId = null, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Historical details must not read current claims.");
    }
    private static AvailabilityService InventoryDetails(KoochDbContext db) =>
        new(db, new PropertyAccessService(db), Service(db), new NoCurrentClaims());
    private static RoomDailyPriceService PricingDetails(KoochDbContext db) => new(db, new PropertyAccessService(db), Service(db));

    [Fact]
    public async Task OperationDetails_InventoryUsesCapturedClaimsFiltersUnchangedAndPagesExactValues()
    {
        await using var db = Memory(); await Seed(db); await AddDetailsAudit(db, false);
        var room = await db.RoomTypes.SingleAsync(); room.Name = "Current Room"; room.TotalInventory = 0; room.IsActive = false;
        await db.SaveChangesAsync(); db.ChangeTracker.Clear();
        var result = await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { PageSize = 1 });
        Assert.True(result.DetailsAvailable); Assert.Equal(2, result.TotalCount); Assert.Equal("InventoryUpdate", result.OperationType);
        var cell = Assert.Single(result.Items); Assert.Equal(DetailsDate, cell.Date);
        Assert.Equal(1, cell.Before.ConfiguredCapacity); Assert.Equal(0, cell.Before.RemainingCapacity);
        Assert.Equal(4, cell.After.ConfiguredCapacity); Assert.Equal(3, cell.After.RemainingCapacity);
        Assert.Equal(12.34m, cell.Before.Price); Assert.Null(cell.Before.OriginalPrice); Assert.Null(cell.After.MinNightsOverride);
        Assert.True(cell.After.IsClosed); Assert.Equal(AvailabilityStatus.OnRequest, cell.After.Status);
        Assert.Equal("Current Room", cell.CurrentRoomName); Assert.Null(cell.HistoricalRoomName); Assert.Equal(4, cell.PhysicalCapacity);
        Assert.Equal(2020, result.OccurredAtUtc.Year); Assert.Equal(DateTimeKind.Utc, result.OccurredAtUtc.Kind);
        var second = await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { Page = 2, PageSize = 1 });
        var created = Assert.Single(second.Items); Assert.False(created.Before.RecordExists); Assert.Null(created.Before.ConfiguredCapacity);
        Assert.Null(created.Before.RemainingCapacity); Assert.True(created.After.RecordExists); Assert.Equal(0, created.After.ConfiguredCapacity);
        Assert.Empty(db.ChangeTracker.Entries()); Assert.Single(await db.AuditLogs.ToListAsync());
    }

    [Fact]
    public async Task OperationDetails_PricingPreservesZeroMissingNamesGuestTypesAndIgnoresCurrentPrices()
    {
        await using var db = Memory(); await Seed(db); await AddDetailsAudit(db, true);
        db.RoomDailyPrices.Add(new RoomDailyPrice { RoomTypeId = 20, Date = DetailsDate, BasePrice = 999 });
        (await db.RoomTypes.SingleAsync()).Name = "Renamed"; await db.SaveChangesAsync(); db.ChangeTracker.Clear();
        var page = await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { PageSize = 1 });
        Assert.True(page.DetailsAvailable); Assert.Equal("Copy", page.OperationType); Assert.Equal(2, page.TotalCount);
        var first = Assert.Single(page.Items); Assert.False(first.Before.RecordExists); Assert.Null(first.Before.BasePrice);
        Assert.Equal(0m, first.After.BasePrice); Assert.Equal(PricingGuestType.Foreign, first.GuestType);
        Assert.Equal("Historical Room", first.HistoricalRoomName); Assert.Equal("Renamed", first.CurrentRoomName);
        var second = await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { Page = 2, PageSize = 1 });
        Assert.True(Assert.Single(second.Items).Before.RecordExists); Assert.Equal(0m, second.Items[0].Before.BasePrice);
        Assert.Equal(20.25m, second.Items[0].After.BasePrice); Assert.Empty(db.ChangeTracker.Entries());
    }

    [Theory]
    [InlineData(false, "Version")]
    [InlineData(true, "Version")]
    [InlineData(false, "ClaimedCapacity")]
    [InlineData(true, "BasePrice")]
    [InlineData(false, "ActorUserId")]
    [InlineData(true, "ActorUserId")]
    public async Task OperationDetails_IncompleteAndUnsupportedSnapshotsNeverInventValues(bool pricing, string field)
    {
        await using var db = Memory(); await Seed(db);
        var json = pricing ? PricingDetailsJson() : InventoryDetailsJson();
        var snapshot = json[pricing ? "PricingOperation" : "InventoryOperation"]!.AsObject();
        if (field == "Version") snapshot[field] = 999;
        else if (field == "ClaimedCapacity") snapshot["Cells"]![0]!.AsObject().Remove(field);
        else if (field == "BasePrice") snapshot["Cells"]![0]!["After"]!.AsObject().Remove(field);
        else snapshot.Remove(field);
        await AddDetailsAudit(db, pricing, json);
        if (pricing)
        {
            var result = await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new());
            Assert.False(result.DetailsAvailable); Assert.NotEmpty(result.UnavailableReason!); Assert.Empty(result.Items);
        }
        else
        {
            var result = await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new());
            Assert.False(result.DetailsAvailable); Assert.NotEmpty(result.UnavailableReason!); Assert.Empty(result.Items);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OperationDetails_PermissionsActorPropertyAndExactIdAreAllEnforced(bool pricing)
    {
        await using var db = Memory(); await Seed(db); await AddDetailsAudit(db, pricing);
        async Task Read(int actor, int property, Guid id) {
            if (pricing) await PricingDetails(db).GetPricingOperationDetailsAsync(actor, UserRole.SuperAdmin, property, id, new());
            else await InventoryDetails(db).GetInventoryOperationDetailsAsync(actor, UserRole.SuperAdmin, property, id, new());
        }
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Read(4, 10, DetailsId));
        db.Users.Add(new User { Id = 5, Role = UserRole.SuperAdmin });
        db.Properties.Add(new Property { Id = 11, OwnerId = 1, DestinationId = 1, Name = "Other", Slug = "other" });
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Read(5, 10, DetailsId));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Read(1, 11, DetailsId));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Read(1, 10, Guid.NewGuid()));
    }

    [Fact]
    public async Task OperationDetails_MissingPricingPartIsUnavailableRatherThanPartial()
    {
        await using var db = Memory(); await Seed(db); await AddDetailsAudit(db, true, PricingDetailsJson(count: 4));
        var result = await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new());
        Assert.False(result.DetailsAvailable); Assert.Empty(result.Items);
    }

    [Fact]
    public async Task OperationDetails_PricingMergesCompleteRoomPartsWithStablePagination()
    {
        await using var db = Memory(); await Seed(db);
        db.RoomTypes.Add(new RoomType { Id = 21, PropertyId = 10, Name = "Second", Slug = "second" }); await db.SaveChangesAsync();
        await AddDetailsAudit(db, true, PricingDetailsJson(count: 4));
        await AddDetailsAudit(db, true, PricingDetailsJson(room: 21, count: 4), roomId: 21);
        var result = await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { Page = 2, PageSize = 3 });
        Assert.True(result.DetailsAvailable); Assert.Equal(4, result.TotalCount);
        var cell = Assert.Single(result.Items); Assert.Equal(21, cell.RoomTypeId); Assert.Equal(DetailsDate.AddDays(1), cell.Date);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OperationDetails_ActivePropertyMembershipCanReadOwnHistoryButNotAnotherProperty(bool pricing)
    {
        await using var db = Memory(); await Seed(db);
        db.UserPropertyAccesses.Add(new UserPropertyAccess { UserId = 3, PropertyId = 10,
            Status = PropertyUserStatus.Active, PropertyRole = PropertyUserRole.Manager,
            PermissionMatrixJson = "{\"Inventory\":{\"Edit\":true},\"Pricing\":{\"Edit\":true}}" });
        await db.SaveChangesAsync();
        var json = pricing ? PricingDetailsJson() : InventoryDetailsJson();
        json[pricing ? "PricingOperation" : "InventoryOperation"]!["ActorUserId"] = 3;
        await AddDetailsAudit(db, pricing, json, actor: 3);
        if (pricing)
        {
            Assert.True((await PricingDetails(db).GetPricingOperationDetailsAsync(3, UserRole.Client, 10, DetailsId, new())).DetailsAvailable);
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => PricingDetails(db).GetPricingOperationDetailsAsync(3, UserRole.Client, 11, DetailsId, new()));
        }
        else Assert.True((await InventoryDetails(db).GetInventoryOperationDetailsAsync(3, UserRole.Client, 10, DetailsId, new())).DetailsAvailable);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OperationDetails_AlreadyUndoneAndUnsupportedLegacyMetadataRemainReadableOrExplicitlyUnavailable(bool pricing)
    {
        await using var db = Memory(); await Seed(db); await AddDetailsAudit(db, pricing);
        var compensation = new JsonObject { [pricing ? "PricingUndo" : "InventoryUndo"] = new JsonObject { ["OriginalOperationId"] = DetailsId.ToString() } };
        await AddDetailsAudit(db, pricing, compensation);
        if (pricing) Assert.True((await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new())).DetailsAvailable);
        else Assert.True((await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new())).DetailsAvailable);
        var legacyId = Guid.NewGuid();
        await AddDetailsAudit(db, pricing, new JsonObject { [pricing ? "PricingOperationId" : "InventoryOperationId"] = legacyId.ToString() });
        if (pricing) Assert.False((await PricingDetails(db).GetPricingOperationDetailsAsync(1, UserRole.SuperAdmin, 10, legacyId, new())).DetailsAvailable);
        else Assert.False((await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, legacyId, new())).DetailsAvailable);
    }

    [Fact]
    public async Task OperationDetails_QueryValidationAndResponseAreLimited()
    {
        await using var db = Memory(); await Seed(db); await AddDetailsAudit(db, false);
        await Assert.ThrowsAsync<ValidationException>(() => InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { PageSize = 101 }));
        var page = await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new() { Page = int.MaxValue });
        Assert.True(page.DetailsAvailable); Assert.Empty(page.Items); Assert.Equal(2, page.TotalCount);
        var serialized = JsonSerializer.Serialize(await InventoryDetails(db).GetInventoryOperationDetailsAsync(1, UserRole.SuperAdmin, 10, DetailsId, new()));
        Assert.DoesNotContain("RowVersion", serialized); Assert.DoesNotContain("Claims", serialized);
        Assert.DoesNotContain("Currency", serialized); Assert.DoesNotContain("NewValuesJson", serialized);
        Assert.Equal("operations/{operationId:guid}", typeof(OwnerPricingController).GetMethod("OperationDetails")!.GetCustomAttribute<HttpGetAttribute>()!.Template);
        Assert.Equal("properties/{propertyId:int}/inventory/operations/{operationId:guid}", typeof(OwnerAvailabilityController).GetMethod("OperationDetails")!.GetCustomAttribute<HttpGetAttribute>()!.Template);
    }
}

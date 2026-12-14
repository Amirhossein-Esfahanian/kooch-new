using System.Text.Json;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Kooch.Api.Filters;
using Kooch.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AvailabilityServiceWriteTests
{
    private static BulkInventoryCellsRequest CellRequest(int remaining = 3) => new()
        { RemainingCapacity = remaining, Items = [new() { RoomTypeId = 20, Date = Day }] };

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)] [InlineData(InventoryMode.NamedRooms)]
    public async Task AdjustmentPreviewAndExplicitConfirmationUseEveryDatesClaims(InventoryMode mode)
    {
        await using var db = Open(); await Seed(db, 3, 0, 0, mode);
        for (var index = 1; index <= 3; index++)
        {
            db.Availabilities.Add(new() { RoomTypeId = 20, Date = Day.AddDays(index), AvailableCount = index,
                Status = AvailabilityStatus.Available });
            for (var claim = 0; claim < index; claim++) db.Reservations.Add(Reservation(index * 10 + claim, Day.AddDays(index)));
        }
        await db.SaveChangesAsync();
        var service = Service(db);
        var request = new BulkInventoryRequest { RoomTypeId = 20, StartDate = Day, EndDate = Day.AddDays(3), RemainingCapacity = 3 };
        var preview = await service.PreviewInventoryRangeAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.Equal(new[] { 0, 1, 2, 3 }, preview.Items.Select(item => item.ClaimedCapacity));
        Assert.Equal(new[] { 3, 2, 1, 0 }, preview.Items.Select(item => item.ProposedRemainingCapacity));
        Assert.Equal(new[] { 3, 2, 1, 0 }, preview.Items.Select(item => item.MaximumRemainingCapacity));
        Assert.All(preview.Items, item => { Assert.Equal(3, item.PhysicalCapacity); Assert.Equal(3, item.RequestedRemainingCapacity);
            Assert.Equal(3, item.ProposedConfiguredCapacity); Assert.Equal(0, item.CurrentRemainingCapacity); });
        Assert.Equal(4, preview.AffectedDateCount); Assert.Equal(4, preview.AffectedCellCount);
        Assert.Equal(1, preview.AffectedRoomTypeCount); Assert.Equal(3, preview.ConflictingDateCount);
        Assert.Equal(3, preview.ConflictingCellCount); Assert.Equal(64, preview.ReviewHash.Length);
        Assert.Equal(new[] { 0, 1, 2, 3 }, await db.Availabilities.OrderBy(row => row.Date).Select(row => row.AvailableCount).ToArrayAsync());
        Assert.Empty(db.AuditLogs);
        var before = db.Reservations.Local.Select(row => (row.Id, row.Status, row.CheckInDate, row.FinalAmount)).ToArray();
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        await service.BulkUpdateInventoryAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.All(db.Availabilities, row => { Assert.Equal(3, row.AvailableCount); Assert.False(row.IsClosed); });
        Assert.Equal(3, await db.AuditLogs.CountAsync());
        Assert.Equal(before, db.Reservations.Local.Select(row => (row.Id, row.Status, row.CheckInDate, row.FinalAmount)).ToArray());
        var replay = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => service.BulkUpdateInventoryAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.True(replay.IsStale); Assert.Equal(3, await db.AuditLogs.CountAsync());
    }

    [Fact]
    public async Task StrictConflictingBulkReturnsStructured400WithoutMutation()
    {
        await using var db = Open(); await Seed(db, 3, 1, 1);
        var error = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => Service(db).BulkUpdateInventoryCellsAsync(
            1, UserRole.SuperAdmin, 10, CellRequest()));
        var cell = Assert.Single(error.Preview.Conflicts);
        Assert.Equal((20, Day, 3, 1, 0, 3, 2, 2), (cell.RoomTypeId, cell.Date, cell.PhysicalCapacity,
            cell.ClaimedCapacity, cell.CurrentRemainingCapacity, cell.RequestedRemainingCapacity,
            cell.MaximumRemainingCapacity, cell.ProposedRemainingCapacity));
        var context = new ExceptionContext(new ActionContext(new DefaultHttpContext(), new RouteData(), new ActionDescriptor()), []) { Exception = error };
        new ApiExceptionFilter().OnException(context);
        var response = Assert.IsType<ObjectResult>(context.Result);
        Assert.Equal(400, response.StatusCode); Assert.True(context.ExceptionHandled);
        var body = JsonSerializer.SerializeToElement(response.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Equal("InventoryCapacityConflict", body.GetProperty("code").GetString());
        Assert.Contains("تأیید", body.GetProperty("message").GetString());
        Assert.Equal(2, body.GetProperty("preview").GetProperty("conflicts")[0].GetProperty("maximumRemainingCapacity").GetInt32());
        Assert.Equal(1, (await db.Availabilities.SingleAsync()).AvailableCount); Assert.Empty(db.AuditLogs);
    }

    [Fact]
    public async Task NoConflictPreviewDoesNotWriteAndOrdinarySubmissionNeedsNoConfirmation()
    {
        await using var db = Open(); await Seed(db, 3, 1, 1);
        var request = CellRequest(2);
        var preview = await Service(db).PreviewInventoryCellsAsync(1, UserRole.Owner, 10, request);
        Assert.False(preview.HasConflicts); Assert.Empty(preview.Conflicts);
        Assert.Equal(1, (await db.Availabilities.SingleAsync()).AvailableCount); Assert.Empty(db.AuditLogs);
        var result = Assert.Single(await Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.Owner, 10, request));
        Assert.Equal(3, result.ConfiguredCapacity); Assert.Equal(2, result.RemainingCapacity);
        Assert.Single(db.AuditLogs);
    }

    [Fact]
    public async Task ChangedClaimsReturnFresh409AndRequireExplicitReconfirmation()
    {
        await using var db = Open(); await Seed(db, 3, 3, 1);
        var request = CellRequest();
        var preview = await Service(db).PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        db.Reservations.Add(Reservation(2, Day)); await db.SaveChangesAsync();
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        var stale = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.True(stale.IsStale); Assert.NotEqual(preview.ReviewHash, stale.Preview.ReviewHash);
        Assert.Equal(1, Assert.Single(stale.Preview.Items).ProposedRemainingCapacity);
        var context = new ExceptionContext(new ActionContext(new DefaultHttpContext(), new RouteData(), new ActionDescriptor()), []) { Exception = stale };
        new ApiExceptionFilter().OnException(context);
        Assert.Equal(409, Assert.IsType<ObjectResult>(context.Result).StatusCode);
        Assert.Empty(db.AuditLogs);
        request.AdjustmentReviewHash = stale.Preview.ReviewHash;
        Assert.Equal(1, Assert.Single(await Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request)).RemainingCapacity);
    }

    [Theory]
    [InlineData(0)] [InlineData(1)] [InlineData(2)] [InlineData(3)]
    public async Task ConfirmationIsBoundToActorSelectionValueAndSalesIntent(int changed)
    {
        await using var db = Open(); await Seed(db, 3, 3, 1);
        db.Availabilities.Add(new() { RoomTypeId = 20, Date = Day.AddDays(1), AvailableCount = 3, Status = AvailabilityStatus.Available });
        await db.SaveChangesAsync();
        var request = CellRequest(); var preview = await Service(db).PreviewInventoryCellsAsync(1, UserRole.Owner, 10, request);
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        if (changed == 1) request.Items = [.. request.Items, new() { RoomTypeId = 20, Date = Day.AddDays(1) }];
        if (changed == 2) request.RemainingCapacity = 2;
        if (changed == 3) request.IsClosed = true;
        var stale = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => Service(db).BulkUpdateInventoryCellsAsync(
            changed == 0 ? 2 : 1, UserRole.Owner, 10, request));
        Assert.True(stale.IsStale); Assert.Empty(db.AuditLogs);
        Assert.All(db.Availabilities, row => Assert.False(row.IsClosed));
    }

    [Theory]
    [InlineData(-1, 1, 1)] [InlineData(4, 1, 1)] [InlineData(2, 4, 4)]
    public async Task AdjustmentNeverHidesNegativeOversizedOrImpossibleClaims(int requested, int configured, int claims)
    {
        await using var db = Open(); await Seed(db, 3, configured, claims);
        var request = CellRequest(requested);
        if (requested < 0)
        {
            await Assert.ThrowsAsync<ArgumentException>(() => Service(db).PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
            await Assert.ThrowsAsync<ArgumentException>(() => Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        }
        else
        {
            var error = await Assert.ThrowsAsync<InventoryDateValidationException>(() => Service(db).PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
            Assert.Equal(claims > 3 ? "InventoryInconsistentState" : "InventoryRequestedAbovePhysical", error.Code);
            await Assert.ThrowsAsync<InventoryDateValidationException>(() => Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        }
        Assert.Equal(configured, (await db.Availabilities.SingleAsync()).AvailableCount); Assert.Empty(db.AuditLogs);
    }

    [Theory]
    [InlineData(false)] [InlineData(true)]
    public async Task MultipleTypesUseTheirOwnLimitsAndPreserveClosedSales(bool closed)
    {
        await using var db = Open(); await Seed(db, 3, 1, 1);
        var row = await db.Availabilities.SingleAsync(); row.IsClosed = closed; row.Status = AvailabilityStatus.OnRequest;
        db.RoomTypes.Add(new() { Id = 21, PropertyId = 10, Name = "Other room", Slug = "other", TotalInventory = 2, IsActive = true });
        db.Availabilities.Add(new() { RoomTypeId = 21, Date = Day, AvailableCount = 1, Status = AvailabilityStatus.Available });
        var second = Reservation(2, Day); second.RoomTypeId = 21; db.Reservations.Add(second); await db.SaveChangesAsync();
        var request = CellRequest(2); request.Items = [.. request.Items, new() { RoomTypeId = 21, Date = Day }];
        var preview = await Service(db).PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.Equal(2, preview.AffectedRoomTypeCount); Assert.Equal(2, preview.AffectedCellCount); Assert.Equal(1, preview.AffectedDateCount);
        Assert.Equal(21, Assert.Single(preview.Conflicts).RoomTypeId);
        Assert.Equal(new[] { 2, 1 }, preview.Items.Select(item => item.ProposedRemainingCapacity));
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        request.Items = request.Items.Reverse().ToArray(); // Selection ordering is not a material change.
        var result = await Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        var first = result.Single(day => day.RoomTypeId == 20);
        Assert.Equal(closed, first.IsClosed); Assert.Equal(AvailabilityStatus.OnRequest, first.ConfiguredStatus);
        Assert.Equal(closed ? AvailabilityStatus.Unavailable : AvailabilityStatus.OnRequest, first.Status);
        Assert.Equal(3, first.ConfiguredCapacity); Assert.Equal(2, result.Single(day => day.RoomTypeId == 21).ConfiguredCapacity);
    }

    [Fact]
    public async Task PreviewAndConfirmationRecheckPermissionAndPropertyScope()
    {
        await using var db = Open(); await Seed(db, 3, 1, 1);
        var request = CellRequest();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Service(db, false).PreviewInventoryCellsAsync(1, UserRole.Owner, 10, request));
        var preview = await Service(db).PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Service(db, false).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        db.Properties.Add(new() { Id = 11, Name = "Other", Slug = "other" }); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 11, request));
        Assert.Empty(db.AuditLogs);
    }

    [Theory]
    [InlineData(false)] [InlineData(true)]
    public async Task IncompleteConfirmationPairIsRejected(bool flagOnly)
    {
        await using var db = Open(); await Seed(db, 3, 1, 1);
        var request = CellRequest(); request.ConfirmAdjustedCapacity = flagOnly;
        request.AdjustmentReviewHash = flagOnly ? null : new string('A', 64);
        await Assert.ThrowsAsync<ArgumentException>(() => Service(db).BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.Empty(db.AuditLogs);
    }
}

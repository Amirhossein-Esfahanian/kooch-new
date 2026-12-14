using System.Text.Json;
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
    [Fact]
    public async Task ConfiguredOneBelowTwoConfirmedClaimsCanBeExplicitlyRestoredWithinPhysicalThree()
    {
        await using var db = Open(); await Seed(db, 3, 1, 2);
        foreach (var reservation in db.Reservations.Local) reservation.Status = ReservationStatus.Confirmed;
        await db.SaveChangesAsync();
        var request = CellRequest(0); var service = Service(db);
        var preview = await service.PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        var correction = Assert.Single(preview.Conflicts);
        Assert.True(correction.RequiresCorrection); Assert.Equal(2, correction.ProposedConfiguredCapacity);
        Assert.Equal(1, correction.MaximumRemainingCapacity);
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        var saved = Assert.Single(await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.Equal(2, saved.ConfiguredCapacity); Assert.Equal(0, saved.RemainingCapacity);
        Assert.All(db.Reservations, reservation => Assert.Equal(ReservationStatus.Confirmed, reservation.Status));
        Assert.Single(db.AuditLogs);
    }

    [Theory]
    [InlineData(0)] [InlineData(1)] [InlineData(2)]
    public async Task FullyBookedIsValidAndOnlyExcessRemainingRequiresReview(int requested)
    {
        await using var db = Open(); await Seed(db, 2, 2, 2);
        var request = CellRequest(requested);
        var service = Service(db);
        var preview = await service.PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        var cell = Assert.Single(preview.Items);
        Assert.False(cell.RequiresCorrection);
        Assert.Equal(0, cell.MaximumRemainingCapacity);
        Assert.Equal(0, cell.ProposedRemainingCapacity);
        Assert.Equal(requested > 0, preview.HasConflicts);
        Assert.Empty(db.AuditLogs);
        if (requested > 0)
        {
            await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
            Assert.Empty(db.AuditLogs);
            request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        }
        var saved = Assert.Single(await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.Equal(2, saved.ConfiguredCapacity); Assert.Equal(0, saved.RemainingCapacity);
        Assert.False(saved.IsClosed); Assert.Equal(2, await db.Reservations.CountAsync());
    }

    [Theory]
    [InlineData(0, 0)] [InlineData(4, 2)]
    public async Task HistoricalConfiguredCorrectionRequiresExplicitFreshReviewAndAudit(int configured, int remaining)
    {
        await using var db = Open(); await Seed(db, 3, configured, 1);
        var before = db.Reservations.Local.Select(row => (row.Id, row.Status, row.CheckInDate, row.FinalAmount)).ToArray();
        var request = CellRequest(remaining); var service = Service(db);
        var preview = await service.PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        var correction = Assert.Single(preview.Conflicts);
        Assert.True(correction.RequiresCorrection);
        Assert.Equal(remaining, correction.ProposedRemainingCapacity);
        Assert.Equal(1 + remaining, correction.ProposedConfiguredCapacity);
        Assert.Equal(configured, (await db.Availabilities.SingleAsync()).AvailableCount);
        Assert.Empty(db.AuditLogs); // Closing the review has no persistence path.
        await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.Empty(db.AuditLogs);
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.Equal(1 + remaining, (await db.Availabilities.SingleAsync()).AvailableCount);
        var audit = Assert.Single(db.AuditLogs);
        Assert.Contains($"\"AvailableCount\":{configured}", audit.PreviousValuesJson);
        Assert.Contains($"\"AvailableCount\":{1 + remaining}", audit.NewValuesJson);
        Assert.Equal(before, db.Reservations.Local.Select(row => (row.Id, row.Status, row.CheckInDate, row.FinalAmount)).ToArray());
    }

    [Fact]
    public async Task CorrectionReviewBecomesStaleWhenConfiguredStateChanges()
    {
        await using var db = Open(); await Seed(db, 3, 0, 1);
        var request = CellRequest(0); var service = Service(db);
        var preview = await service.PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        (await db.Availabilities.SingleAsync()).AvailableCount = 4; await db.SaveChangesAsync();
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.ReviewHash;
        var stale = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.True(stale.IsStale); Assert.True(Assert.Single(stale.Preview.Conflicts).RequiresCorrection);
        Assert.Empty(db.AuditLogs); Assert.Equal(4, (await db.Availabilities.SingleAsync()).AvailableCount);
        request.AdjustmentReviewHash = stale.Preview.ReviewHash;
        await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, request);
        Assert.Equal(1, (await db.Availabilities.SingleAsync()).AvailableCount);
    }

    [Fact]
    public async Task StructuredInventoryErrorPreservesIsoDateAndContext()
    {
        await using var db = Open(); await Seed(db, 2, 2, 3);
        var error = await Assert.ThrowsAsync<InventoryDateValidationException>(() => Service(db).PreviewInventoryCellsAsync(1, UserRole.SuperAdmin, 10, CellRequest(0)));
        var context = new ExceptionContext(new ActionContext(new DefaultHttpContext(), new RouteData(), new ActionDescriptor()), []) { Exception = error };
        new ApiExceptionFilter().OnException(context);
        var response = Assert.IsType<BadRequestObjectResult>(context.Result);
        Assert.Equal(400, response.StatusCode);
        var json = JsonSerializer.SerializeToElement(response.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Equal("InventoryInconsistentState", json.GetProperty("code").GetString());
        var inventory = json.GetProperty("inventory");
        Assert.Equal(Day.ToString("yyyy-MM-dd"), inventory.GetProperty("date").GetString());
        Assert.Equal(10, inventory.GetProperty("propertyId").GetInt32());
        Assert.Equal(20, inventory.GetProperty("roomTypeId").GetInt32());
        Assert.Equal(3, inventory.GetProperty("claimedCapacity").GetInt32());
    }
}

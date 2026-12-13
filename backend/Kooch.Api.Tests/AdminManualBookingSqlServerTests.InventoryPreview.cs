using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private static BulkInventoryCellsRequest AdjustmentRequest(Seed seed, bool? closed = null) => new()
    {
        RemainingCapacity = 3, IsClosed = closed,
        Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival },
            new() { RoomTypeId = seed.RoomTypeId, Date = Arrival.AddDays(1) }]
    };

    [SqlServerWalletFact]
    public async Task InventoryPreview_ConfirmedWriteWaitsForPreparationThenRequiresFreshReview()
    {
        var seed = await SeedAsync();
        int reservationId;
        var request = AdjustmentRequest(seed);
        await using (var setup = Open())
        {
            reservationId = (await Reservations(setup).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            request.AdjustmentReviewHash = (await InventoryWriter(setup).PreviewInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request)).ReviewHash;
        }
        request.ConfirmAdjustedCapacity = true;
        var gate = new CommitGate(); var signal = new CommandSignal();
        await using var preparation = Open(gate); await using var inventory = Open(signal);
        var approved = Reservations(preparation).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var submitted = InventoryWriter(inventory).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request);
        try
        {
            await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150);
            Assert.False(submitted.IsCompleted);
        }
        finally { gate.Release.TrySetResult(); }
        await approved.WaitAsync(TimeSpan.FromSeconds(45));
        var stale = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(async () => await submitted.WaitAsync(TimeSpan.FromSeconds(45)));
        Assert.True(stale.IsStale); Assert.Equal(2, stale.Preview.ConflictingCellCount);
        Assert.All(stale.Preview.Items, item => { Assert.Equal(1, item.ClaimedCapacity); Assert.Equal(2, item.ProposedRemainingCapacity); });
        await using var verify = Open();
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.InventoryChanged));
        Assert.All(await verify.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row => Assert.Equal(3, row.AvailableCount));
        request.AdjustmentReviewHash = stale.Preview.ReviewHash;
        var confirmed = await InventoryWriter(verify).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request);
        Assert.All(confirmed, row => Assert.Equal(2, row.RemainingCapacity));
    }

    [SqlServerWalletFact]
    public async Task InventoryPreview_AdjustedClosureCommitsBeforeCompetingPreparation()
    {
        var seed = await SeedAsync();
        int pending;
        var request = AdjustmentRequest(seed, closed: true);
        await using (var setup = Open())
        {
            var first = (await Reservations(setup).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            await Reservations(setup).ApproveAsync(first, (seed.AdminId, UserRole.SuperAdmin));
            var secondRequest = Request(seed, 1); secondRequest.RoomId = seed.Rooms[1]; secondRequest.RoomIds = [seed.Rooms[1]];
            pending = (await Reservations(setup).CreateAsync(secondRequest, (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            var preview = await InventoryWriter(setup).PreviewInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request);
            Assert.True(preview.HasConflicts); request.AdjustmentReviewHash = preview.ReviewHash;
        }
        request.ConfirmAdjustedCapacity = true;
        var gate = new CommitGate(); var signal = new CommandSignal();
        await using var inventory = Open(gate); await using var preparation = Open(signal);
        var update = InventoryWriter(inventory).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var approval = Reservations(preparation).ApproveAsync(pending, (seed.AdminId, UserRole.SuperAdmin));
        try
        {
            await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150);
            Assert.False(approval.IsCompleted);
        }
        finally { gate.Release.TrySetResult(); }
        var result = await update.WaitAsync(TimeSpan.FromSeconds(45));
        Assert.All(result, row => { Assert.True(row.IsClosed); Assert.Equal(3, row.ConfiguredCapacity);
            Assert.Equal(1, row.ClaimedCapacity); Assert.Equal(AvailabilityStatus.OnRequest, row.ConfiguredStatus); });
        await Assert.ThrowsAsync<InvalidOperationException>(async () => await approval.WaitAsync(TimeSpan.FromSeconds(45)));
        await using var verify = Open();
        Assert.Equal(2, await verify.AuditLogs.CountAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.InventoryChanged));
        Assert.Equal(ReservationStatus.PendingApproval, (await verify.Reservations.SingleAsync(row => row.Id == pending)).Status);
    }

    [SqlServerWalletFact]
    public async Task InventoryPreview_ConfirmedAdjustmentAndAuditRollbackTogether()
    {
        var seed = await SeedAsync(); var request = AdjustmentRequest(seed, closed: true);
        await using (var setup = Open())
        {
            var id = (await Reservations(setup).CreateAsync(Request(seed, 1), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            await Reservations(setup).ApproveAsync(id, (seed.AdminId, UserRole.SuperAdmin));
            foreach (var row in await setup.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync()) row.AvailableCount = 1;
            await setup.SaveChangesAsync();
            request.AdjustmentReviewHash = (await InventoryWriter(setup).PreviewInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request)).ReviewHash;
        }
        request.ConfirmAdjustedCapacity = true;
        var gate = new CommitGate(fail: true); await using var write = Open(gate);
        var submitted = InventoryWriter(write).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request);
        try { await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); }
        finally { gate.Release.TrySetResult(); }
        await Assert.ThrowsAsync<IOException>(async () => await submitted);
        await using var verify = Open();
        Assert.All(await verify.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), row =>
            { Assert.Equal(1, row.AvailableCount); Assert.False(row.IsClosed); Assert.Equal(AvailabilityStatus.OnRequest, row.Status); });
        Assert.False(await verify.AuditLogs.AnyAsync(log => log.PropertyId == seed.PropertyId && log.Action == AuditAction.InventoryChanged));
    }
}

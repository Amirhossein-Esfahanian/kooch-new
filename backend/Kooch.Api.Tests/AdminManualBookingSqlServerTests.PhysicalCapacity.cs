using Kooch.Api.Data;
using Kooch.Api.Dtos.Properties;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private static RoomTypeService PhysicalWriter(KoochDbContext db) => new(db,
        new PropertyAccessService(db), new AuditLogService(db, null!), new EffectiveAvailabilityService(db));
    private static UpdateRoomTypeRequest PhysicalReduction(int target) => new()
        { Name = "Physical SQL room", RoomKind = RoomKind.Double, MaxAdults = 2, TotalInventory = target, IsActive = true };
    private static ReservationCreateRequest PooledBooking(Seed seed)
    {
        var request = Request(seed, 1);
        request.RoomId = 0; request.RoomIds = [];
        request.RoomTypeSelections = [new() { RoomTypeId = seed.RoomTypeId, Quantity = 1 }];
        return request;
    }
    private async Task UsePooledCapacity(Seed seed)
    {
        await using var db = Open();
        (await db.RoomTypes.SingleAsync(item => item.Id == seed.RoomTypeId)).InventoryMode = InventoryMode.TypeBasedInventory;
        await db.SaveChangesAsync();
    }

    [SqlServerWalletFact]
    public async Task PhysicalCapacity_ConfirmationWaitsForPreparationAndRejectsChangedProposal()
    {
        var seed = await SeedAsync(); await UsePooledCapacity(seed);
        int id; var request = PhysicalReduction(1);
        await using (var setup = Open())
        {
            id = (await Reservations(setup).CreateAsync(PooledBooking(seed), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            var preview = await Assert.ThrowsAsync<RoomPhysicalCapacityConflictException>(() =>
                PhysicalWriter(setup).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request));
            request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.Preview.ReviewHash;
        }
        var gate = new CommitGate(); var signal = new CommandSignal();
        await using var first = Open(gate); await using var second = Open(signal);
        var prepared = Reservations(first).ApproveAsync(id, (seed.AdminId, UserRole.SuperAdmin));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var reduction = PhysicalWriter(second).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request);
        try
        {
            await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150);
            Assert.False(reduction.IsCompleted);
        }
        finally { gate.Release.TrySetResult(); }
        await prepared.WaitAsync(TimeSpan.FromSeconds(45));
        var stale = await Assert.ThrowsAsync<RoomPhysicalCapacityConflictException>(async () => await reduction.WaitAsync(TimeSpan.FromSeconds(45)));
        Assert.True(stale.IsStale); Assert.All(stale.Preview.Items, item => Assert.Equal(1, item.ClaimedCapacity));
        await using var verify = Open();
        Assert.Equal(3, (await verify.RoomTypes.SingleAsync(item => item.Id == seed.RoomTypeId)).TotalInventory);
        Assert.False(await verify.AuditLogs.AnyAsync(item => item.PropertyId == seed.PropertyId && item.Action == AuditAction.RoomCapacityChanged));
        request.AdjustmentReviewHash = stale.Preview.ReviewHash;
        await PhysicalWriter(verify).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request);
        Assert.All(await verify.Availabilities.Where(item => item.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), item => Assert.Equal(1, item.AvailableCount));
    }

    [SqlServerWalletFact]
    public async Task PhysicalCapacity_ReductionSerializesBeforePreparationWithoutReleasingExistingReservations()
    {
        var seed = await SeedAsync(); await UsePooledCapacity(seed);
        int id; var request = PhysicalReduction(0);
        await using (var setup = Open())
        {
            id = (await Reservations(setup).CreateAsync(PooledBooking(seed), (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            var preview = await Assert.ThrowsAsync<RoomPhysicalCapacityConflictException>(() =>
                PhysicalWriter(setup).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request));
            request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.Preview.ReviewHash;
        }
        var gate = new CommitGate(); var signal = new CommandSignal("RoomTypes");
        await using var first = Open(gate); await using var second = Open(signal);
        var reduction = PhysicalWriter(first).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var prepared = Reservations(second).ApproveAsync(id, (seed.AdminId, UserRole.SuperAdmin));
        try
        {
            await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150);
            Assert.False(prepared.IsCompleted);
        }
        finally { gate.Release.TrySetResult(); }
        await reduction.WaitAsync(TimeSpan.FromSeconds(45));
        await Assert.ThrowsAsync<InvalidOperationException>(async () => await prepared.WaitAsync(TimeSpan.FromSeconds(45)));
        await using var verify = Open();
        Assert.Equal(ReservationStatus.PendingApproval, (await verify.Reservations.SingleAsync(item => item.Id == id)).Status);
        Assert.Equal(0, (await verify.RoomTypes.SingleAsync(item => item.Id == seed.RoomTypeId)).TotalInventory);
        Assert.All(await verify.Availabilities.Where(item => item.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), item => Assert.Equal(0, item.AvailableCount));
    }

    [SqlServerWalletFact]
    public async Task PhysicalCapacity_CommitFailureRollsBackPhysicalDailyInventoryAndAudit()
    {
        var seed = await SeedAsync(); await UsePooledCapacity(seed);
        var request = PhysicalReduction(1);
        await using (var setup = Open())
        {
            var preview = await Assert.ThrowsAsync<RoomPhysicalCapacityConflictException>(() =>
                PhysicalWriter(setup).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request));
            request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.Preview.ReviewHash;
        }
        var gate = new CommitGate(fail: true); await using var write = Open(gate);
        var submitted = PhysicalWriter(write).UpdateRoomTypeAsync(seed.AdminId, UserRole.SuperAdmin, seed.RoomTypeId, request);
        try { await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); }
        finally { gate.Release.TrySetResult(); }
        await Assert.ThrowsAsync<IOException>(async () => await submitted);
        await using var verify = Open();
        Assert.Equal(3, (await verify.RoomTypes.SingleAsync(item => item.Id == seed.RoomTypeId)).TotalInventory);
        Assert.All(await verify.Availabilities.Where(item => item.RoomTypeId == seed.RoomTypeId).ToArrayAsync(), item =>
            { Assert.Equal(3, item.AvailableCount); Assert.False(item.IsClosed); Assert.Equal(AvailabilityStatus.OnRequest, item.Status); });
        Assert.False(await verify.AuditLogs.AnyAsync(item => item.PropertyId == seed.PropertyId &&
            (item.Action == AuditAction.InventoryChanged || item.Action == AuditAction.RoomCapacityChanged)));
    }
}

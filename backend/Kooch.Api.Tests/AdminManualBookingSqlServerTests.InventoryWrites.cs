using Kooch.Api.Data;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private static AvailabilityService InventoryWriter(KoochDbContext db) => new(db,
        new PropertyAccessService(db), new AuditLogService(db, null!), new EffectiveAvailabilityService(db));

    [SqlServerWalletFact]
    public async Task InventoryWrites_AndPreparationSerializeInBothOrders()
    {
        foreach (var inventoryFirst in new[] { true, false })
        {
            var seed = await SeedAsync();
            int reservationId;
            await using (var creation = Open())
                reservationId = (await Reservations(creation).CreateAsync(Request(seed, 1),
                    (seed.AdminId, UserRole.SuperAdmin))).Reservations.Single().Id;
            var gate = new CommitGate();
            var signal = new CommandSignal();
            await using var first = Open(gate);
            await using var second = Open(signal);
            var request = new BulkInventoryCellsRequest
            {
                RemainingCapacity = inventoryFirst ? 0 : 1,
                Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival },
                    new() { RoomTypeId = seed.RoomTypeId, Date = Arrival.AddDays(1) }]
            };
            Task left = inventoryFirst
                ? InventoryWriter(first).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request)
                : Reservations(first).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin));
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            Task right = inventoryFirst
                ? Reservations(second).ApproveAsync(reservationId, (seed.AdminId, UserRole.SuperAdmin))
                : InventoryWriter(second).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin, seed.PropertyId, request);
            try
            {
                await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
                await Task.Delay(150);
                Assert.False(right.IsCompleted); // Actual competing room-type SQL lock has been attempted.
            }
            finally { gate.Release.TrySetResult(); }
            await left.WaitAsync(TimeSpan.FromSeconds(45));
            if (inventoryFirst)
                await Assert.ThrowsAsync<InvalidOperationException>(async () => await right.WaitAsync(TimeSpan.FromSeconds(45)));
            else await right.WaitAsync(TimeSpan.FromSeconds(45));
            await using var verify = Open();
            var range = (await new EffectiveAvailabilityService(verify).GetRangeAsync(
                [seed.RoomTypeId], Arrival, Arrival.AddDays(2)))[seed.RoomTypeId];
            Assert.All(range.Nights.Values, night =>
            {
                Assert.Equal(inventoryFirst ? 0 : 1, night.ClaimedCapacity);
                Assert.Equal(inventoryFirst ? 0 : 2, night.ConfiguredCapacity);
                Assert.Equal(inventoryFirst ? 0 : 1, night.RemainingCapacity);
            });
            Assert.All(range.Nights.Values, night => Assert.Equal(AvailabilityStatus.OnRequest, night.ConfiguredStatus));
            Assert.Equal(inventoryFirst ? ReservationStatus.PendingApproval : ReservationStatus.ApprovedAwaitingPayment,
                (await verify.Reservations.SingleAsync(row => row.Id == reservationId)).Status);
        }
    }

    [SqlServerWalletFact]
    public async Task InventoryWrites_CommitFailureRollsBackCapacityClosureAndAudit()
    {
        var seed = await SeedAsync();
        var gate = new CommitGate(fail: true);
        await using var write = Open(gate);
        var operation = InventoryWriter(write).BulkUpdateInventoryCellsAsync(seed.AdminId, UserRole.SuperAdmin,
            seed.PropertyId, new() { RemainingCapacity = 1, IsClosed = true,
                Items = [new() { RoomTypeId = seed.RoomTypeId, Date = Arrival },
                    new() { RoomTypeId = seed.RoomTypeId, Date = Arrival.AddDays(1) }] });
        try { await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); }
        finally { gate.Release.TrySetResult(); }
        await Assert.ThrowsAsync<IOException>(async () => await operation);
        await using var verify = Open();
        var rows = await verify.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToArrayAsync();
        Assert.All(rows, row => { Assert.Equal(3, row.AvailableCount); Assert.False(row.IsClosed);
            Assert.Equal(AvailabilityStatus.OnRequest, row.Status); });
        Assert.False(await verify.AuditLogs.AnyAsync(row => row.PropertyId == seed.PropertyId && row.Action == AuditAction.InventoryChanged));
    }
}

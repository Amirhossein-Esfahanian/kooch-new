using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private async Task<(Seed Seed, ReservationCreateRequest Request)> ReviewedOccupancyAsync(bool negotiate = false)
    {
        var seed = await SeedReceivedAsync();
        await using var db = Open();
        var type = await db.RoomTypes.FindAsync(seed.RoomTypeId);
        type!.MaxAdults = 2; type.AllowExtraGuest = false;
        await db.SaveChangesAsync();
        var request = ReceivedRequest(seed);
        request.Adults = 7;
        request.UnitGuestAllocations = [new(0, seed.RoomTypeId, 3, [], true, "هماهنگی ایمن", true),
            new(1, seed.RoomTypeId, 2, []), new(2, seed.RoomTypeId, 2, [])];
        await ManualOccupancyTestData.Review(Reservations(db), request, (seed.AdminId, UserRole.SuperAdmin));
        if (negotiate)
        {
            request.NegotiatedPrices = [new() { UnitIndex = 0, RoomTypeId = seed.RoomTypeId, OriginalAmount = 200,
                FinalAmount = 150, Currency = "IRR", Reason = "توافق نرخ", Confirmed = true }];
            request.ReceivedPayment!.ConfirmedAmount = 550;
        }
        return (seed, request);
    }

    [SqlServerWalletFact]
    public async Task OccupancySql_DefaultAndNegotiatedReference_SettleActualUnitsWithIndependentAudit()
    {
        foreach (var negotiate in new[] { false, true })
        {
            var (seed, request) = await ReviewedOccupancyAsync(negotiate);
            ManualBookingCreateResponse result;
            await using (var db = Open())
                result = await Reservations(db, audit: new AuditLogService(db, new StubPermissionService(true)))
                    .CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
            var total = negotiate ? 550m : 600m;
            Assert.Equal(total, result.TotalAmount);
            Assert.Equal(new[] { 3, 2, 2 }, result.Reservations.Select(r => r.Adults));
            Assert.All(result.Reservations, r => Assert.Equal(ReservationStatus.Confirmed, r.Status));
            await AssertBalancedAsync(result.BookingSessionId, 1, 3);
            await using var fresh = Open();
            var rows = await fresh.Reservations.Where(r => r.BookingSessionId == result.BookingSessionId).OrderBy(r => r.Id).ToListAsync();
            Assert.NotNull(rows[0].OccupancyOverrideSnapshotJson);
            Assert.All(rows.Skip(1), r => Assert.Null(r.OccupancyOverrideSnapshotJson));
            Assert.Equal(200, rows[0].TotalPrice);
            Assert.Equal(negotiate ? -50m : 0m, rows[0].ManualAdjustment);
            var payment = await fresh.Payments.Include(p => p.Items).SingleAsync(p => p.BookingSessionId == result.BookingSessionId);
            Assert.Equal(total, payment.Amount);
            foreach (var row in rows)
            {
                Assert.Equal(row.FinalAmount, payment.Items.Single(i => i.ReservationId == row.Id).AllocatedAmount);
                Assert.Equal(row.FinalAmount, (await fresh.ReservationVouchers.SingleAsync(v => v.ReservationId == row.Id)).GrossAmount);
                Assert.Equal(row.AdultCount, (await fresh.ReservationVouchers.SingleAsync(v => v.ReservationId == row.Id)).AdultCountSnapshot);
            }
            Assert.Equal(1, await fresh.AuditLogs.CountAsync(a => a.PropertyId == seed.PropertyId && a.Action == AuditAction.ReservationOccupancyOverridden));
            Assert.Equal(negotiate ? 1 : 0, await fresh.AuditLogs.CountAsync(a => a.PropertyId == seed.PropertyId && a.Action == AuditAction.PriceChanged));
        }
    }

    [SqlServerWalletFact]
    public async Task OccupancySql_FailureAfterWrites_RollsBackSnapshotAuditReceiptInventoryAndBooking()
    {
        var (seed, request) = await ReviewedOccupancyAsync(negotiate: true);
        var gate = new CommitGate(fail: true);
        await using var db = Open(gate);
        var create = Reservations(db, audit: new AuditLogService(db, new StubPermissionService(true)))
            .CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(45));
        try
        {
            Assert.Equal(1, await db.Reservations.CountAsync(r => r.PropertyId == seed.PropertyId && r.OccupancyOverrideSnapshotJson != null));
            Assert.Equal(2, await db.AuditLogs.CountAsync(a => a.PropertyId == seed.PropertyId));
            Assert.Equal(3, await db.PaymentItems.CountAsync(i => i.Reservation.PropertyId == seed.PropertyId));
        }
        finally { gate.Release.TrySetResult(); }
        await Assert.ThrowsAsync<IOException>(() => create);
        await AssertNoReceivedBookingAsync(seed);
        await using var fresh = Open();
        Assert.False(await fresh.AuditLogs.AnyAsync(a => a.PropertyId == seed.PropertyId));
        Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(s => s.PropertyId == seed.PropertyId));
        Assert.False(await fresh.ReservationVouchers.AnyAsync(v => v.Reservation.PropertyId == seed.PropertyId));
        Assert.All(await fresh.Availabilities.Where(a => a.RoomTypeId == seed.RoomTypeId).ToListAsync(), a => Assert.Equal(3, a.AvailableCount));
    }

    [SqlServerWalletFact]
    public async Task OccupancySql_ConcurrentReplay_PersistsOneOrderReceiptAndOverrideAudit()
    {
        var (seed, request) = await ReviewedOccupancyAsync();
        var gate = new CommitGate();
        await using var firstDb = Open(gate);
        var first = Reservations(firstDb, audit: new AuditLogService(firstDb, new StubPermissionService(true)))
            .CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(45));
        var signal = new SubmissionLockSignal();
        await using var secondDb = Open(signal);
        var second = Reservations(secondDb, audit: new AuditLogService(secondDb, new StubPermissionService(true)))
            .CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
        try
        {
            await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            await Task.Delay(150);
            Assert.False(second.IsCompleted);
        }
        finally { gate.Release.TrySetResult(); }
        var results = await Task.WhenAll(first, second).WaitAsync(TimeSpan.FromSeconds(45));
        Assert.Equal(results[0].BookingSessionId, results[1].BookingSessionId);
        await AssertBalancedAsync(results[0].BookingSessionId, 1, 3);
        await using var fresh = Open();
        Assert.Equal(1, await fresh.AuditLogs.CountAsync(a => a.PropertyId == seed.PropertyId && a.Action == AuditAction.ReservationOccupancyOverridden));
        Assert.Equal(3, await fresh.Reservations.CountAsync(r => r.PropertyId == seed.PropertyId));
    }
}

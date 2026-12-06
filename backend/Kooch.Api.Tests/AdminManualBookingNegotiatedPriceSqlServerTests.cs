using System.Text.Json;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    [SqlServerWalletFact]
    public async Task NegotiatedPrice_FailedCommitRollsBackAuditReceiptAndBooking()
    {
        var seed = await SeedReceivedAsync();
        var request = ReceivedRequest(seed, 1);
        request.NegotiatedPrices = [new() { UnitIndex = 0, RoomTypeId = seed.RoomTypeId,
            OriginalAmount = 200, FinalAmount = 150, Currency = "IRR", Reason = "توافق", Confirmed = true }];
        request.ReceivedPayment!.ConfirmedAmount = 150;
        var gate = new CommitGate(fail: true);
        gate.Release.SetResult();
        await using (var db = Open(gate))
            await Assert.ThrowsAsync<IOException>(() => Reservations(db, audit: new AuditLogService(db, new StubPermissionService(true)))
                .CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin)));
        await AssertNoReceivedBookingAsync(seed);
        await using var fresh = Open();
        Assert.Empty(await fresh.AuditLogs.Where(log => log.PropertyId == seed.PropertyId).ToListAsync());
        Assert.Empty(await fresh.ReservationFinancialSnapshots.Where(row => row.PropertyId == seed.PropertyId).ToListAsync());
        Assert.Empty(await fresh.ReservationVouchers.Where(row => row.PropertyId == seed.PropertyId).ToListAsync());
        Assert.All(await fresh.Availabilities.Where(row => row.RoomTypeId == seed.RoomTypeId).ToListAsync(), row => Assert.Equal(3, row.AvailableCount));
    }

    [SqlServerWalletFact]
    public async Task NegotiatedPrice_ImmediateReceiptAllocationsSnapshotAndVoucherUseFinalAmounts()
    {
        var seed = await SeedReceivedAsync();
        var request = ReceivedRequest(seed);
        request.NegotiatedPrices = Enumerable.Range(0, 3).Select(index => new ManualNegotiatedPriceRequest {
            UnitIndex = index, RoomId = null, RoomTypeId = seed.RoomTypeId, OriginalAmount = 200,
            FinalAmount = index == 0 ? 150 : 250, Currency = "IRR", Reason = "توافق با مهمان", Confirmed = true
        }).ToArray();
        request.ReceivedPayment!.ConfirmedAmount = 650;
        ManualBookingCreateResponse result;
        await using (var db = Open()) {
            var service = Reservations(db, audit: new AuditLogService(db, new StubPermissionService(true)));
            result = await service.CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
        }
        await using (var db = Open()) {
            var service = Reservations(db, audit: new AuditLogService(db, new StubPermissionService(true)));
            var replay = await service.CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
            Assert.Equal(result.BookingSessionId, replay.BookingSessionId);
        }
        await using var fresh = Open();
        var ids = result.Reservations.Select(row => row.Id).ToArray();
        var receipt = Assert.Single(await fresh.Payments.Include(row => row.Items).Where(row => row.BookingSessionId == result.BookingSessionId).ToListAsync());
        Assert.Equal(650, result.TotalAmount); Assert.Equal(650, receipt.Amount);
        Assert.Equal(receipt.Amount, receipt.Items.Sum(row => row.AllocatedAmount));
        Assert.Equal(3, await fresh.AuditLogs.CountAsync(log => log.Action == AuditAction.PriceChanged && ids.Contains(log.EntityId!.Value)));
        var guestUserId = await fresh.Guests.Where(row => row.Id == seed.GuestId).Select(row => row.UserId).SingleAsync();
        Assert.NotNull(guestUserId);
        var query = new ReservationVoucherQueryService(fresh, new StubPermissionService(true));
        foreach (var row in result.Reservations) {
            Assert.Equal(ReservationStatus.Confirmed, row.Status);
            Assert.Equal(0, row.RemainingAmount); Assert.Equal(200, row.TotalPrice);
            Assert.Equal(row.FinalAmount, (await fresh.ReservationFinancialSnapshots.SingleAsync(snapshot => snapshot.ReservationId == row.Id)).GrossAmount);
            Assert.Equal(row.FinalAmount, receipt.Items.Single(item => item.ReservationId == row.Id).AllocatedAmount);
            var voucher = await query.GetForGuestAsync(guestUserId!.Value, row.ReservationNumber);
            Assert.True(voucher.HasNegotiatedPrice); Assert.Equal(row.FinalAmount, voucher.GrossAmount);
            Assert.True((await query.GetForAdminAsync(row.Id)).HasNegotiatedPrice);
            Assert.DoesNotContain("Reason", JsonSerializer.Serialize(voucher));
            Assert.DoesNotContain("OriginalAmount", JsonSerializer.Serialize(voucher));
        }
        await AssertBalancedAsync(result.BookingSessionId, 1, 3);
    }
}

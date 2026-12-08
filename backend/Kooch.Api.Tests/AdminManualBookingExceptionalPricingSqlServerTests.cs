using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    [SqlServerWalletFact]
    public async Task ExceptionalPricingSql_ReceiptAllocationsAndSnapshotsUseFinalAmounts_AndReplay()
    {
        foreach (var negotiate in new[] { false, true })
        {
            var (seed, request) = await ReviewedOccupancyAsync();
            await using (var setup = Open())
            {
                (await setup.Properties.FindAsync(seed.PropertyId))!.ExtraGuestPrice = 50;
                await setup.SaveChangesAsync();
                var quote = await ManualOccupancyTestData.Review(Reservations(setup), request, (seed.AdminId, UserRole.SuperAdmin));
                Assert.Equal(700m, quote.FinalAmount);
                Assert.Equal(100m, quote.ExceptionalGuestAmount);
                Assert.Equal(new[] { 300m, 200m, 200m }, quote.RoomPrices!.Select(price => price.FinalAmount));
            }
            if (negotiate) request.NegotiatedPrices = [new() { UnitIndex = 0, RoomTypeId = seed.RoomTypeId,
                OriginalAmount = 300, FinalAmount = 250, Currency = "IRR", Reason = "توافق نرخ", Confirmed = true }];
            request.ReceivedPayment!.ConfirmedAmount = negotiate ? 650 : 700;
            ManualBookingCreateResponse created;
            await using (var db = Open())
                created = await Reservations(db).CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
            await using (var fresh = Open())
            {
                var session = await fresh.BookingSessions.Include(s => s.Reservations).SingleAsync(s => s.Id == created.BookingSessionId);
                var payment = await fresh.Payments.Include(p => p.Items).SingleAsync(p => p.BookingSessionId == session.Id);
                Assert.Equal(request.ReceivedPayment.ConfirmedAmount, created.TotalAmount);
                Assert.Equal(created.TotalAmount, payment.Amount);
                Assert.Equal(payment.Amount, payment.Items.Sum(item => item.AllocatedAmount));
                Assert.Equal(created.TotalAmount, session.Reservations.Sum(row => row.FinalAmount));
                foreach (var row in session.Reservations)
                {
                    Assert.Equal(ReservationStatus.Confirmed, row.Status);
                    Assert.Equal(row.FinalAmount, payment.Items.Single(item => item.ReservationId == row.Id).AllocatedAmount);
                    Assert.Equal(row.FinalAmount, (await fresh.ReservationFinancialSnapshots.SingleAsync(s => s.ReservationId == row.Id)).GrossAmount);
                    Assert.Equal(row.FinalAmount, (await fresh.ReservationVouchers.SingleAsync(v => v.ReservationId == row.Id)).GrossAmount);
                }
                var exceptional = session.Reservations.Single(row => row.OccupancyOverrideSnapshotJson != null);
                Assert.Equal(300m, exceptional.TotalPrice);
                Assert.Equal(negotiate ? -50m : 0m, exceptional.ManualAdjustment);
                Assert.Equal(100m, exceptional.ExtraGuestAmount);
                Assert.Equal(ReservationOccupancyOverride.CurrentReferencePricingBasis,
                    ReservationOccupancyOverride.Read(exceptional.OccupancyOverrideSnapshotJson!).ReferencePricingBasis);
            }
            await using (var retry = Open())
            {
                var replay = await Reservations(retry).CreateAsync(request, (seed.AdminId, UserRole.SuperAdmin));
                Assert.Equal(created.BookingSessionId, replay.BookingSessionId);
                Assert.Single(await retry.Payments.Where(p => p.BookingSessionId == created.BookingSessionId).ToListAsync());
            }
        }
    }
}

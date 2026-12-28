using System.Text.Json;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class ReservationWalletFundingTests
{
    [Fact]
    public async Task MixedCheckoutCarriesOnlyGatewayRemainderFromAccountInitiationThroughMockAndFinancialization()
    {
        using var db = new Database();
        (await db.Context.Reservations.FindAsync(10))!.FinalAmount = 1_000_000;
        (await db.Context.Reservations.FindAsync(11))!.FinalAmount = 2_000_000;
        await db.Context.SaveChangesAsync();
        await db.Credit(1_000_000, promotional: true);
        await db.Credit(1_500_000);
        var provider = new InternalTestPaymentProvider("secret");
        var account = new AccountBookingSessionPaymentService(db.Context, new PaymentService(db.Context, new Availability()), [provider]);
        var first = await account.InitiateAsync(1, "O-123456", provider.ProviderKey, "mixed-example", 2_500_000);
        Assert.Equal(500_000, first.Amount);
        Assert.Equal(2_500_000, first.WalletAmount);
        Assert.Equal("IRR", first.Currency);
        Assert.Equal("/booking/sessions/O-123456/mock-payment", first.CheckoutDestination);
        Assert.Equal(500_000, (await db.Context.Payments.SingleAsync()).Amount);
        Assert.Equal(500_000, (await db.Context.PaymentItems.ToArrayAsync()).Sum(item => item.AllocatedAmount));
        Assert.Equal(2_500_000, (await db.Context.WalletHolds.SingleAsync()).Amount);
        Assert.Equal(0, (await db.Wallet.GetBalanceAsync(1, "IRR")).Balance);
        Assert.Empty(await db.Debits());

        // Full Account projection is tested with the existing provider-compatible read
        // fixture; persisted writes, signed callbacks and financialization stay on SQLite.
        var read = await new EligibilityReadFixture(db).GetBySessionCodeForClientAsync(1, "O-123456");
        Assert.Equal(3_000_000, read.TotalAmount);
        Assert.Equal(3_000_000, read.Summary.PayableAmount);
        Assert.Equal(500_000, read.Payment!.Amount);
        Assert.False(read.IsWalletPaymentEligible); // The hold is not a reason to switch to full gateway payment.
        var replay = await account.InitiateAsync(1, "O-123456", provider.ProviderKey, "mixed-example", 2_500_000);
        Assert.True(replay.IsReplay);
        Assert.Equal(first.PaymentId, replay.PaymentId);
        Assert.Equal(first.Amount, replay.Amount);

        var callbacks = new CapturedMixedCheckoutCallbacks(db.CallbackService());
        var overcharge = provider.CreateSignedCallback(first.PaymentId!.Value, "wrong-full-total", "wrong-full-total",
            3_000_000, "IRR", true, DateTime.UtcNow);
        await Assert.ThrowsAsync<InvalidOperationException>(() => callbacks.ReceiveAsync(provider.ProviderKey, overcharge));
        Assert.Empty(await db.Context.PaymentCallbackReceipts.ToArrayAsync());
        Assert.Empty(await db.Context.ReservationFinancialSnapshots.ToArrayAsync());
        Assert.Empty(await db.Debits());
        Assert.Equal(WalletHoldStatus.Active, (await db.Context.WalletHolds.SingleAsync()).Status);

        callbacks.Amounts.Clear();
        var mock = new MockPaymentCheckoutService(db.Context, provider, callbacks);
        Assert.Equal("applied", (await mock.SimulateAsync(1, "O-123456", true)).State);
        Assert.True((await mock.SimulateAsync(1, "O-123456", true)).IsDuplicate);
        Assert.Equal(new[] { 500_000m, 500_000m }, callbacks.Amounts);
        Assert.True((await account.InitiateAsync(1, "O-123456", provider.ProviderKey, "mixed-example", 2_500_000)).FundingCompleted);
        db.Context.ChangeTracker.Clear();
        var snapshots = await db.Context.ReservationFinancialSnapshots.ToArrayAsync();
        Assert.Equal(2, snapshots.Length);
        Assert.Equal(3_000_000, snapshots.Sum(snapshot => snapshot.GrossAmount));
        Assert.Equal(2_500_000, snapshots.Sum(snapshot => snapshot.WalletFundingAmount));
        Assert.Equal(500_000, snapshots.Sum(snapshot => snapshot.ExternalPaymentAmount));
        Assert.Equal(2_700_000, (await db.Context.FinancialEntries.ToArrayAsync()).Sum(entry => entry.Amount));
        Assert.Equal(2_500_000, (await db.Debits()).Sum(entry => entry.Amount));
        Assert.Equal(2, (await db.Debits()).Count); // One debit per original funding lot, not per retry.
        Assert.Equal(2_500_000, (await db.Context.ReservationWalletFundingAllocations.ToArrayAsync()).Sum(item => item.Amount));
        Assert.Equal(2, await db.Context.FinancialEntries.CountAsync());
        Assert.Equal(2, await db.Context.ReservationVouchers.CountAsync());
        Assert.Single(await db.Context.BookingFundingAttempts.ToArrayAsync());
        Assert.Single(await db.Context.WalletHolds.ToArrayAsync());
        Assert.Single(await db.Context.Payments.ToArrayAsync());
        Assert.Single(await db.Context.PaymentCallbackReceipts.ToArrayAsync());
        Assert.All(await db.Context.Reservations.ToArrayAsync(), reservation => Assert.Equal(ReservationStatus.Confirmed, reservation.Status));
    }

    private sealed class CapturedMixedCheckoutCallbacks(IPaymentCallbackService inner) : IPaymentCallbackService
    {
        public List<decimal> Amounts { get; } = [];
        public Task<PaymentCallbackResult> ReceiveAsync(string providerName, PaymentProviderCallbackContext context,
            CancellationToken cancellationToken = default)
        {
            Amounts.Add(JsonSerializer.Deserialize<InternalTestPaymentCallbackPayload>(context.Body.Span)!.Amount);
            return inner.ReceiveAsync(providerName, context, cancellationToken);
        }
        public Task<PaymentCallbackResult> RetryApplicationAsync(int paymentId, CancellationToken cancellationToken = default) =>
            inner.RetryApplicationAsync(paymentId, cancellationToken);
    }
}

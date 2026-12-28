using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.BookingSessions;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class ReservationWalletFundingTests
{
    [Theory]
    [InlineData(null, true)]
    [InlineData(0, true)]
    [InlineData(1, true)]
    [InlineData(2, false)]
    public async Task WalletEligibilityUsesPersistedChannelAndRemainsIndependentOfBalance(int? channel, bool eligible)
    {
        using var db = new Database();
        await SetFundingChannelAsync(db, channel.HasValue ? (CommissionType)channel.Value : null);
        var query = new EligibilityReadFixture(db);
        Assert.Equal(0, (await db.Wallet.GetBalanceAsync(1, "IRR")).Balance);
        var read = await query.GetBySessionCodeForClientAsync(1, "O-123456");
        Assert.True(read.Summary.IsPaymentReady);
        Assert.Equal(300, read.Summary.PayableAmount);
        Assert.Equal(eligible, read.IsWalletPaymentEligible);
        await db.Credit(1); // Insufficient for the order does not change policy eligibility.
        Assert.Equal(eligible, (await query.GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
        Assert.Empty(await db.Context.WalletHolds.ToListAsync());
        Assert.Empty(await db.Context.BookingFundingAttempts.ToListAsync());
        Assert.Empty(await db.Context.Payments.ToListAsync());
        Assert.Empty(await db.Context.AuditLogs.ToListAsync());
        Assert.False(db.Context.ChangeTracker.HasChanges());
        var json = JsonSerializer.Serialize(read, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Contains($"\"isWalletPaymentEligible\":{eligible.ToString().ToLowerInvariant()}", json);
        Assert.DoesNotContain("hasPendingPayment", json);
        Assert.DoesNotContain("usesIndividualReservationPayments", json);
        Assert.DoesNotContain("withdrawableBalance", json);
    }

    [Theory]
    [InlineData("pending-approval")]
    [InlineData("all-rejected")]
    [InlineData("confirmed")]
    [InlineData("cancelled")]
    [InlineData("payment-expired")]
    [InlineData("past-deadline")]
    [InlineData("missing-deadline")]
    [InlineData("inconsistent-deadlines")]
    [InlineData("currency-mismatch")]
    [InlineData("zero-amount")]
    [InlineData("manual")]
    public async Task WalletEligibilityRejectsTheSameUnreadyScopesAsInitiationWithoutReadSideEffects(string scenario)
    {
        using var db = new Database();
        var reservations = await db.Context.Reservations.OrderBy(reservation => reservation.Id).ToArrayAsync();
        switch (scenario)
        {
            case "pending-approval": reservations[1].Status = ReservationStatus.PendingApproval; break;
            case "all-rejected": foreach (var reservation in reservations) reservation.Status = ReservationStatus.Rejected; break;
            case "confirmed": reservations[0].Status = ReservationStatus.Confirmed; break;
            case "cancelled": reservations[0].Status = ReservationStatus.Cancelled; break;
            case "payment-expired": reservations[0].Status = ReservationStatus.PaymentExpired; break;
            case "past-deadline": foreach (var reservation in reservations) reservation.PaymentExpiresAtUtc = DateTime.UtcNow.AddMinutes(-1); break;
            case "missing-deadline": reservations[0].PaymentExpiresAtUtc = null; break;
            case "inconsistent-deadlines": reservations[0].PaymentExpiresAtUtc = DateTime.UtcNow.AddMinutes(40); break;
            case "currency-mismatch": reservations[0].Currency = "USD"; break;
            case "zero-amount": reservations[0].FinalAmount = 0; break;
            case "manual": reservations[1].Source = ReservationSource.AdminCreated; break;
        }
        await db.Context.SaveChangesAsync();
        var statuses = reservations.Select(reservation => reservation.Status).ToArray();
        var read = await new EligibilityReadFixture(db).GetBySessionCodeForClientAsync(1, "O-123456");
        Assert.False(read.IsWalletPaymentEligible);
        Assert.Equal(statuses, await db.Context.Reservations.OrderBy(reservation => reservation.Id).Select(reservation => reservation.Status).ToArrayAsync());
        Assert.False(db.Context.ChangeTracker.HasChanges());
        await db.Credit(300);
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.Checkout(1));
        Assert.Empty(await db.Context.WalletHolds.ToListAsync());
        Assert.Empty(await db.Context.BookingFundingAttempts.ToListAsync());
    }

    [Fact]
    public async Task WalletEligibilityUsesApprovedContinuationRatherThanTheWholeOrder()
    {
        using var db = new Database();
        (await db.Context.Reservations.FindAsync(11))!.Status = ReservationStatus.Rejected;
        await db.Context.SaveChangesAsync();
        var read = await new EligibilityReadFixture(db).GetBySessionCodeForClientAsync(1, "O-123456");
        Assert.False(read.Summary.IsPaymentReady);
        Assert.True(read.Summary.CanContinueWithApprovedReservations);
        Assert.True(read.IsWalletPaymentEligible);
        Assert.Equal(100, read.Summary.PayableAmount);
        Assert.Equal(300, read.TotalAmount);
        await db.Credit(100);
        Assert.True((await db.Checkout(100)).FundingCompleted);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task WalletEligibilityReusesWalletCurrencyAndMonetaryPrecisionValidation(bool invalidCurrency)
    {
        using var db = new Database();
        if (invalidCurrency)
        {
            (await db.Context.BookingSessions.SingleAsync()).Currency = "123";
            foreach (var reservation in await db.Context.Reservations.ToArrayAsync()) reservation.Currency = "123";
        }
        else (await db.Context.Reservations.FindAsync(10))!.FinalAmount = 100.001m;
        await db.Context.SaveChangesAsync();
        Assert.False((await new EligibilityReadFixture(db).GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
        await db.Credit(300);
        await Assert.ThrowsAsync<ArgumentException>(() => db.Checkout(1));
        Assert.Empty(await db.Context.WalletHolds.ToListAsync());
        Assert.Empty(await db.Context.BookingFundingAttempts.ToListAsync());
    }

    [Fact]
    public async Task WalletEligibilityRequiresReceptionAcknowledgementButDoesNotChangeTheExistingGate()
    {
        using var db = new Database();
        var session = await db.Context.BookingSessions.SingleAsync();
        session.ReceptionCoordinationRequired = true;
        await db.Context.SaveChangesAsync();
        var query = new EligibilityReadFixture(db);
        Assert.False((await query.GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
        await db.Credit(300);
        await Assert.ThrowsAsync<InvalidOperationException>(() => CoordinationAccountPayment(db).InitiateAsync(1, "O-123456", "", "wallet", 300));
        await new BookingSessionReceptionCoordinationService(db.Context, TimeProvider.System).AcknowledgeAsync(1, "O-123456");
        Assert.True((await query.GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
        Assert.True((await CoordinationAccountPayment(db).InitiateAsync(1, "O-123456", "", "wallet", 300)).FundingCompleted);
    }

    [Fact]
    public async Task WalletEligibilityBlocksNewPendingFundingButPreservesTheExistingReplay()
    {
        using var db = new Database();
        await db.Credit(300);
        var first = await db.Checkout(100);
        var query = new EligibilityReadFixture(db);
        Assert.False((await query.GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
        var replay = await db.Checkout(100);
        Assert.Equal(first.PaymentId, replay.PaymentId);
        Assert.True(replay.IsReplay);
        Assert.Single(await db.Context.WalletHolds.ToListAsync());
        await db.Callback(false);
        Assert.True((await query.GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
    }

    [Fact]
    public async Task WalletEligibilityCannotLeakAcrossOwnershipAndIsFalseAfterWalletOnlySuccess()
    {
        using var db = new Database();
        var query = new EligibilityReadFixture(db);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => query.GetBySessionCodeForClientAsync(2, "O-123456"));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => query.GetBySessionCodeForClientAsync(1, "missing"));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => query.GetBySessionCodeForClientAsync(0, "O-123456"));
        await db.Credit(300);
        var completed = await db.Checkout(300);
        Assert.True(completed.FundingCompleted);
        Assert.Null(completed.PaymentId);
        Assert.False((await query.GetBySessionCodeForClientAsync(1, "O-123456")).IsWalletPaymentEligible);
        Assert.True((await db.Checkout(300)).IsReplay);
    }

    // The full Account projection uses APPLY, which SQLite cannot translate.
    // Follow BookingSessionQueryApiTests' InMemory read pattern, copying exact persisted
    // fixture facts; actual initiation/replay assertions still run on transactional SQLite.
    private sealed class EligibilityReadFixture(Database source)
    {
        public async Task<AccountBookingSessionResponse> GetBySessionCodeForClientAsync(int userId, string code)
        {
            await using var read = new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
                .UseInMemoryDatabase($"wallet-eligibility-read-{Guid.NewGuid():N}").Options);
            read.Users.AddRange(await source.Context.Users.AsNoTracking().ToArrayAsync());
            read.Destinations.AddRange(await source.Context.Destinations.AsNoTracking().ToArrayAsync());
            read.Properties.AddRange(await source.Context.Properties.AsNoTracking().ToArrayAsync());
            read.RoomTypes.AddRange(await source.Context.RoomTypes.AsNoTracking().ToArrayAsync());
            read.BookingSessions.AddRange(await source.Context.BookingSessions.AsNoTracking().ToArrayAsync());
            read.Reservations.AddRange(await source.Context.Reservations.AsNoTracking().ToArrayAsync());
            read.Payments.AddRange(await source.Context.Payments.AsNoTracking().ToArrayAsync());
            read.PaymentItems.AddRange(await source.Context.PaymentItems.AsNoTracking().ToArrayAsync());
            await read.SaveChangesAsync();
            read.ChangeTracker.Clear();
            var result = await new BookingSessionQueryService(read).GetBySessionCodeForClientAsync(userId, code);
            Assert.False(read.ChangeTracker.HasChanges());
            return result;
        }
    }
}

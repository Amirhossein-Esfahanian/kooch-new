using Kooch.Api.Data;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using System.Data.Common;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private static readonly InternalTestPaymentProvider LinkProvider = new("isolated-link-provider-signing-secret");
    private static PaymentService LinkPayments(KoochDbContext db, string environment = "Testing") => new(db,
        new EffectiveAvailabilityService(db), new PaymentFinancializationService(db, new CommissionPolicyResolver(db)),
        new ReservationVoucherService(db, new VoucherNumberGenerator(db)), [LinkProvider], new TestHostEnvironment { EnvironmentName = environment });
    private static PaymentCallbackService LinkCallbacks(KoochDbContext db) => new(db, [LinkProvider],
        new PaymentDomainApplicationHandler(db, new EffectiveAvailabilityService(db)));
    private static MockPaymentCheckoutService LinkMock(KoochDbContext db, string environment = "Testing") =>
        new(db, LinkProvider, LinkCallbacks(db), LinkPayments(db, environment), new TestHostEnvironment { EnvironmentName = environment });

    private async Task<(Seed Seed, int Id, string Number, string Token, int[] Ids)> PayableLinkAsync()
    {
        var seed = await SeedReceivedAsync();
        var ids = await PendingAvailableAsync(seed);
        await using var db = Open();
        var prepared = await PreparationService(db).PrepareManualPaymentAsync(ids[0], (seed.AdminId, UserRole.SuperAdmin));
        var generated = await Reservations(db).GeneratePaymentLinkAsync(ids[0], (seed.AdminId, UserRole.SuperAdmin));
        return (seed, ids[0], prepared.ReservationNumber, Uri.UnescapeDataString(generated.PaymentLink.Split("token=")[1]), ids);
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_SuccessReplay_OneReceiptRecognitionVoucherAndActualGuestNotification()
    {
        var fixture = await PayableLinkAsync();
        int paymentId;
        await using (var db = Open())
        {
            var service = LinkPayments(db);
            var preparation = await service.GetReservationPaymentPreparationAsync(fixture.Number, fixture.Token);
            Assert.True(preparation.IsValid); Assert.True(preparation.CanInitiate);
            Assert.Equal(200, preparation.RemainingAmount); Assert.Equal(0, preparation.PaidAmount);
            Assert.Equal((await db.Reservations.SingleAsync(row => row.Id == fixture.Id)).CurrencyLabel, preparation.CurrencyLabel);
            var started = await service.ContinueReservationPaymentAsync(fixture.Number, fixture.Token);
            Assert.True(started.IsValid); paymentId = started.PaymentId!.Value;
            var retry = await service.ContinueReservationPaymentAsync(fixture.Number, fixture.Token);
            Assert.Equal(paymentId, retry.PaymentId); Assert.True(retry.IsReplay);
            Assert.Equal("confirmed", (await LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, paymentId, true)).State);
            Assert.Equal("confirmed", (await LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, paymentId, true)).State);
            var callback = LinkProvider.CreateSignedCallback(paymentId, $"mock-event-{paymentId}-success", $"mock-transaction-{paymentId}", 200, "IRR", true, DateTime.UtcNow);
            Assert.True((await LinkCallbacks(db).ReceiveAsync(InternalTestPaymentProvider.ProviderName, callback)).IsDuplicate);
            var after = await service.GetReservationPaymentPreparationAsync(fixture.Number, fixture.Token);
            Assert.False(after.IsValid); Assert.Equal("confirmed", after.PaymentState); Assert.Equal(0, after.RemainingAmount);
        }
        await using var fresh = Open();
        Assert.Single(await fresh.PaymentCallbackReceipts.Where(row => row.PaymentId == paymentId).ToListAsync());
        Assert.Single(await fresh.ReservationFinancialSnapshots.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        Assert.Single(await fresh.FinancialEntries.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        Assert.Single(await fresh.ReservationVouchers.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        var guestId = await fresh.Guests.Where(row => row.Id == fixture.Seed.GuestId).Select(row => row.UserId).SingleAsync();
        var notification = Assert.Single(await fresh.NotificationLogs.Where(row => row.ReservationId == fixture.Id && row.EventType == NotificationEventType.PaymentSuccessful).ToListAsync());
        Assert.Equal(guestId, notification.RecipientUserId); Assert.NotEqual(fixture.Seed.AdminId, notification.RecipientUserId);
        Assert.All(await fresh.Reservations.Where(row => fixture.Ids.Skip(1).Contains(row.Id)).ToListAsync(), row => Assert.Equal(ReservationStatus.Pending, row.Status));
        Assert.Empty(await fresh.PaymentItems.Where(row => row.PaymentId == paymentId).ToListAsync()); // Existing direct-payment model; never allocate to siblings.
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_FailureAndRetry_DoNotConfirmUntilVerifiedSuccess()
    {
        var fixture = await PayableLinkAsync();
        await using var db = Open();
        var service = LinkPayments(db);
        var first = (await service.ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        Assert.Equal("failed", (await LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, first, false)).State);
        Assert.Empty(await db.ReservationFinancialSnapshots.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, (await db.Reservations.AsNoTracking().SingleAsync(row => row.Id == fixture.Id)).Status);
        var second = (await service.ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        Assert.NotEqual(first, second);
        Assert.Equal("confirmed", (await LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, second, true)).State);
        Assert.Equal(1, await db.Payments.CountAsync(row => row.ReservationId == fixture.Id && row.Status == PaymentStatus.Successful));
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_InvalidExpiredRevokedAndWrongReservation_CannotStartPayment()
    {
        foreach (var mode in new[] { "missing", "expired", "revoked", "wrong", "online-order" })
        {
            var fixture = await PayableLinkAsync();
            await using var db = Open();
            var token = await db.ReservationPaymentLinkTokens.SingleAsync(row => row.ReservationId == fixture.Id);
            if (mode == "expired") token.ExpiresAtUtc = DateTime.UtcNow.AddMinutes(-1);
            if (mode == "revoked") token.UsedAtUtc = DateTime.UtcNow;
            if (mode == "online-order") (await db.Reservations.SingleAsync(row => row.Id == fixture.Id)).Source = ReservationSource.Website;
            await db.SaveChangesAsync();
            var number = mode == "wrong" ? "another-reservation" : fixture.Number;
            var raw = mode == "missing" ? null : fixture.Token;
            var service = LinkPayments(db);
            Assert.False((await service.GetReservationPaymentPreparationAsync(number, raw)).IsValid);
            Assert.False((await service.ContinueReservationPaymentAsync(number, raw)).IsValid);
            Assert.Empty(await db.Payments.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        }
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_PendingReceiptIsNotPaidAndReviewProtectionDoesNotExtendOnlineDeadline()
    {
        var fixture = await PayableLinkAsync();
        await using var db = Open();
        await Payments(db).CreateAsync(new() { ReservationId = fixture.Id, Amount = 200, Currency = "IRR",
            Method = ManualPaymentMethod.BankTransfer, PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId);
        var before = await LinkPayments(db).GetReservationPaymentPreparationAsync(fixture.Number, fixture.Token);
        Assert.True(before.IsValid); Assert.Equal(200, before.PendingReviewAmount); Assert.Equal(0, before.PaidAmount);
        Assert.False(before.CanInitiate);
        Assert.False((await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).IsValid);
        Assert.Equal(1, await db.Payments.CountAsync(row => row.ReservationId == fixture.Id));
        var reservation = await db.Reservations.SingleAsync(row => row.Id == fixture.Id);
        reservation.PaymentExpiresAtUtc = DateTime.UtcNow.AddMinutes(-1);
        (await db.ReservationPaymentLinkTokens.SingleAsync(row => row.ReservationId == fixture.Id)).ExpiresAtUtc = reservation.PaymentExpiresAtUtc.Value;
        await db.SaveChangesAsync();
        Assert.False((await LinkPayments(db).GetReservationPaymentPreparationAsync(fixture.Number, fixture.Token)).IsValid);
        Assert.False((await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).IsValid);
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_CapacityLost_PreservesReceivedMoneyWithoutConfirmingOrIssuingVoucher()
    {
        var fixture = await PayableLinkAsync();
        await using var db = Open();
        var id = (await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        foreach (var night in await db.Availabilities.Where(row => row.RoomTypeId == fixture.Seed.RoomTypeId).ToListAsync()) night.AvailableCount = 0;
        await db.SaveChangesAsync();
        Assert.Equal("capacity_lost", (await LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, id, true)).State);
        await using var fresh = Open();
        Assert.Equal(PaymentStatus.Successful, (await fresh.Payments.SingleAsync(row => row.Id == id)).Status);
        Assert.Equal(ReservationStatus.CapacityLost, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Id)).Status);
        Assert.False(await fresh.ReservationVouchers.AnyAsync(row => row.ReservationId == fixture.Id));
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_ConcurrentInitiation_OneAttemptAndSamePaymentId()
    {
        var fixture = await PayableLinkAsync();
        var gate = new CommitGate(); var signal = new LinkQuerySignal();
        await using var firstDb = Open(gate); await using var secondDb = Open(signal);
        var first = LinkPayments(firstDb).ContinueReservationPaymentAsync(fixture.Number, fixture.Token);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var second = LinkPayments(secondDb).ContinueReservationPaymentAsync(fixture.Number, fixture.Token);
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150); Assert.False(second.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        var results = await Task.WhenAll(first, second);
        Assert.Equal(results[0].PaymentId, results[1].PaymentId);
        await using var fresh = Open();
        Assert.Equal(1, await fresh.Payments.CountAsync(row => row.ReservationId == fixture.Id));
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_CallbackRacesManualApproval_OnlyOneFinancialRecognition()
    {
        var fixture = await PayableLinkAsync(); int onlineId, manualId;
        await using (var db = Open())
        {
            onlineId = (await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
            manualId = (await Payments(db).CreateAsync(new() { ReservationId = fixture.Id, Amount = 200, Currency = "IRR",
                Method = ManualPaymentMethod.BankTransfer, PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId)).PaymentId;
        }
        var gate = new CommitGate(); var signal = new LinkQuerySignal();
        await using var manualDb = Open(gate); await using var onlineDb = Open(signal);
        var manual = Payments(manualDb).ApproveAsync(manualId, fixture.Seed.AdminId);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var online = LinkCallbacks(onlineDb).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
            LinkProvider.CreateSignedCallback(onlineId, $"race-{onlineId}", $"transaction-{onlineId}", 200, "IRR", true, DateTime.UtcNow));
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150); Assert.False(online.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        await manual;
        Assert.Equal(PaymentCallbackApplicationState.Failed, (await online).ApplicationState);
        await using var fresh = Open();
        Assert.Equal(1, await fresh.Payments.CountAsync(row => row.ReservationId == fixture.Id && row.Status == PaymentStatus.Successful));
        Assert.Equal(1, await fresh.ReservationFinancialSnapshots.CountAsync(row => row.ReservationId == fixture.Id));
        var received = await fresh.Payments.SingleAsync(row => row.Id == onlineId);
        Assert.NotNull(received.ProviderConfirmedAtUtc); Assert.Null(received.AppliedAtUtc);
        Assert.Equal(ReservationStatus.Confirmed, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Id)).Status);
        var outcome = ReservationLinkPayment.Outcome(received, ReservationStatus.Confirmed);
        Assert.Equal("financial_follow_up", outcome.State);
        Assert.DoesNotContain("رزرو تأیید نشده", outcome.Message);
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_CallbackRacesExpiration_DoesNotRestoreReleasedCapacity()
    {
        var fixture = await PayableLinkAsync(); int id;
        await using (var db = Open())
        {
            id = (await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
            (await db.Reservations.SingleAsync(row => row.Id == fixture.Id)).PaymentExpiresAtUtc = DateTime.UtcNow.AddHours(-2);
            await db.SaveChangesAsync();
        }
        var gate = new CommitGate(); var signal = new LinkQuerySignal();
        await using var expiryDb = Open(gate); await using var onlineDb = Open(signal);
        var expiry = PreparationService(expiryDb).ExpireApprovedUnpaidReservationsAsync(20);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var online = LinkCallbacks(onlineDb).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
            LinkProvider.CreateSignedCallback(id, $"expiry-{id}", $"transaction-{id}", 200, "IRR", true, DateTime.UtcNow));
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150); Assert.False(online.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        Assert.True(await expiry >= 1);
        Assert.Equal(PaymentCallbackApplicationState.Failed, (await online).ApplicationState);
        await using var fresh = Open();
        Assert.Equal(ReservationStatus.PaymentExpired, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Id)).Status);
        Assert.NotNull((await fresh.Payments.SingleAsync(row => row.Id == id)).ProviderConfirmedAtUtc);
        Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.ReservationId == fixture.Id));
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_PendingReceiptBlocksExistingAttempt_ButVerifiedMoneyIsRetainedForFollowUp()
    {
        var fixture = await PayableLinkAsync();
        await using var db = Open();
        var id = (await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        await Payments(db).CreateAsync(new() { ReservationId = fixture.Id, Amount = 200, Currency = "IRR",
            Method = ManualPaymentMethod.BankTransfer, PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId);
        await Assert.ThrowsAsync<InvalidOperationException>(() => LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, id, true));
        Assert.False(await db.PaymentCallbackReceipts.AnyAsync(row => row.PaymentId == id));
        var result = await LinkCallbacks(db).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
            LinkProvider.CreateSignedCallback(id, $"pending-{id}", $"transaction-{id}", 200, "IRR", true, DateTime.UtcNow));
        Assert.Equal(PaymentCallbackApplicationState.Failed, result.ApplicationState);
        await using var fresh = Open();
        var received = await fresh.Payments.SingleAsync(row => row.Id == id);
        Assert.NotNull(received.ProviderConfirmedAtUtc); Assert.Null(received.AppliedAtUtc);
        Assert.Single(await fresh.PaymentCallbackReceipts.Where(row => row.PaymentId == id).ToListAsync());
        Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.ReservationId == fixture.Id));
        Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Id)).Status);
        Assert.False((await LinkPayments(fresh).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).IsValid);
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_ApplicationWriteFailure_RollsBackRecognitionButRetainsVerifiedReceipt_AndRetryAppliesOnce()
    {
        var fixture = await PayableLinkAsync(); int id;
        await using (var setup = Open())
            id = (await LinkPayments(setup).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        await using (var failing = Open(new LinkApplicationCommitFailure()))
        {
            var result = await LinkCallbacks(failing).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
                LinkProvider.CreateSignedCallback(id, $"rollback-{id}", $"transaction-{id}", 200, "IRR", true, DateTime.UtcNow));
            Assert.Equal(PaymentCallbackApplicationState.Failed, result.ApplicationState);
        }
        await using (var fresh = Open())
        {
            var payment = await fresh.Payments.SingleAsync(row => row.Id == id);
            Assert.NotNull(payment.ProviderConfirmedAtUtc); Assert.Null(payment.AppliedAtUtc);
            Assert.Single(await fresh.PaymentCallbackReceipts.Where(row => row.PaymentId == id).ToListAsync());
            Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.ReservationId == fixture.Id));
            Assert.False(await fresh.ReservationVouchers.AnyAsync(row => row.ReservationId == fixture.Id));
            Assert.False(await fresh.FinancialEntries.AnyAsync(row => row.ReservationId == fixture.Id));
            Assert.False(await fresh.NotificationLogs.AnyAsync(row => row.ReservationId == fixture.Id && row.EventType == NotificationEventType.PaymentSuccessful));
            Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Id)).Status);
            Assert.All(await fresh.Availabilities.Where(row => row.RoomTypeId == fixture.Seed.RoomTypeId).ToListAsync(), row => Assert.Equal(3, row.AvailableCount));
            Assert.Equal(PaymentCallbackApplicationState.Applied, (await LinkCallbacks(fresh).RetryApplicationAsync(id)).ApplicationState);
            Assert.Equal(PaymentCallbackApplicationState.Applied, (await LinkCallbacks(fresh).RetryApplicationAsync(id)).ApplicationState);
        }
        await using var verified = Open();
        Assert.Single(await verified.ReservationFinancialSnapshots.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        Assert.Single(await verified.FinancialEntries.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        Assert.Single(await verified.ReservationVouchers.Where(row => row.ReservationId == fixture.Id).ToListAsync());
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_ChangedAmountOrCurrency_CannotExecuteOrApplyStaleAttempt()
    {
        foreach (var changeCurrency in new[] { false, true })
        {
            var fixture = await PayableLinkAsync();
            await using var db = Open();
            var id = (await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
            var reservation = await db.Reservations.SingleAsync(row => row.Id == fixture.Id);
            if (changeCurrency) reservation.Currency = "USD"; else reservation.FinalAmount += 10;
            await db.SaveChangesAsync();
            await Assert.ThrowsAsync<InvalidOperationException>(() => LinkMock(db).SimulateReservationAsync(fixture.Number, fixture.Token, id, true));
            Assert.False((await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).IsValid);
            Assert.Equal(PaymentCallbackApplicationState.Failed, (await LinkCallbacks(db).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
                LinkProvider.CreateSignedCallback(id, $"changed-{id}", $"transaction-{id}", 200, "IRR", true, DateTime.UtcNow))).ApplicationState);
            await using var fresh = Open();
            Assert.NotNull((await fresh.Payments.SingleAsync(row => row.Id == id)).ProviderConfirmedAtUtc);
            Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.ReservationId == fixture.Id));
        }
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_ConcurrentDuplicateCallbacks_ApplyOnce_AndLaterFailureCannotDemotePayment()
    {
        var fixture = await PayableLinkAsync(); int id;
        await using (var setup = Open())
            id = (await LinkPayments(setup).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        var callback = LinkProvider.CreateSignedCallback(id, $"duplicate-{id}", $"transaction-{id}", 200, "IRR", true, DateTime.UtcNow);
        var gate = new CommitGate();
        await using var firstDb = Open(gate); await using var secondDb = Open();
        var first = LinkCallbacks(firstDb).ReceiveAsync(InternalTestPaymentProvider.ProviderName, callback);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var second = LinkCallbacks(secondDb).ReceiveAsync(InternalTestPaymentProvider.ProviderName, callback);
        try { await Task.Delay(150); Assert.False(second.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        var results = await Task.WhenAll(first, second);
        Assert.Single(results, row => row.IsDuplicate);
        await using var fresh = Open();
        Assert.Single(await fresh.PaymentCallbackReceipts.Where(row => row.PaymentId == id).ToListAsync());
        Assert.Single(await fresh.ReservationFinancialSnapshots.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        Assert.Single(await fresh.ReservationVouchers.Where(row => row.ReservationId == fixture.Id).ToListAsync());
        await LinkCallbacks(fresh).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
            LinkProvider.CreateSignedCallback(id, $"late-failure-{id}", $"transaction-{id}", 200, "IRR", false, DateTime.UtcNow));
        await using var verified = Open();
        Assert.Equal(PaymentStatus.Successful, (await verified.Payments.SingleAsync(row => row.Id == id)).Status);
        Assert.Equal(ReservationStatus.Confirmed, (await verified.Reservations.SingleAsync(row => row.Id == fixture.Id)).Status);
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_OlderUnresolvedVerifiedAttempt_CannotBeHiddenByLaterFailedAttempt()
    {
        var fixture = await PayableLinkAsync();
        await using var db = Open();
        var id = (await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).PaymentId!.Value;
        (await db.Payments.SingleAsync(row => row.Id == id)).ProviderConfirmedAtUtc = DateTime.UtcNow;
        db.Payments.Add(new Payment { ReservationId = fixture.Id, Channel = PaymentChannel.Online, Amount = 200,
            Currency = "IRR", Provider = InternalTestPaymentProvider.ProviderName, Status = PaymentStatus.Failed,
            IdempotencyKey = $"{ReservationLinkPayment.KeyPrefix}later-{id}" });
        await db.SaveChangesAsync();
        var preparation = await LinkPayments(db).GetReservationPaymentPreparationAsync(fixture.Number, fixture.Token);
        Assert.Equal("financial_follow_up", preparation.PaymentState); Assert.Equal(id, preparation.PaymentId);
        Assert.False(preparation.CanInitiate);
        Assert.False((await LinkPayments(db).ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).IsValid);
        Assert.Equal(2, await db.Payments.CountAsync(row => row.ReservationId == fixture.Id));
    }

    [SqlServerWalletFact]
    public async Task PaymentLink_ProductionCannotInitiateOrSimulateEvenWithProviderInjected()
    {
        var fixture = await PayableLinkAsync();
        await using var db = Open();
        Assert.False((await LinkPayments(db, "Production").GetReservationPaymentPreparationAsync(fixture.Number, fixture.Token)).CanInitiate);
        Assert.False((await LinkPayments(db, "Production").ContinueReservationPaymentAsync(fixture.Number, fixture.Token)).IsValid);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => LinkMock(db, "Production").SimulateReservationAsync(fixture.Number, fixture.Token, 1, true));
        Assert.False(await db.Payments.AnyAsync(row => row.ReservationId == fixture.Id));
    }

    private sealed class LinkApplicationCommitFailure : DbTransactionInterceptor
    {
        private int commits;
        public override ValueTask<InterceptionResult> TransactionCommittingAsync(DbTransaction transaction,
            TransactionEventData data, InterceptionResult result, CancellationToken cancellationToken = default)
        {
            // The first transaction preserves provider evidence; fail only the financial application transaction.
            if (++commits == 2) throw new IOException("Injected link application failure after writes, before commit.");
            return ValueTask.FromResult(result);
        }
    }

    private sealed class LinkQuerySignal : DbCommandInterceptor
    {
        internal TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command, CommandEventData data,
            InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        { Entered.TrySetResult(); return ValueTask.FromResult(result); }
    }
}

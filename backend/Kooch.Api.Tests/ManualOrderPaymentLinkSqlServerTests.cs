using Kooch.Api.Dtos.Payments;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingSqlServerTests
{
    private async Task<(Seed Seed, int[] Ids)> ReadyLinkOrderAsync()
    {
        var seed = await SeedReceivedAsync();
        var ids = await PendingAvailableAsync(seed);
        await using var db = Open();
        await PreparationService(db).PrepareManualOrderPaymentAsync(ids[0], new() { ReservationIds = ids }, (seed.AdminId, UserRole.SuperAdmin));
        return (seed, ids);
    }

    private async Task<(string Number, string Token)> GroupLinkAsync(Seed seed, int id)
    {
        await using var db = Open();
        var service = PreparationService(db);
        var quote = await service.GetOrderPaymentLinkQuoteAsync(id, (seed.AdminId, UserRole.SuperAdmin));
        Assert.True(quote.CanCreate, quote.BlockingReason);
        var link = await service.GenerateOrderPaymentLinkAsync(id, new() { QuoteHash = quote.QuoteHash }, (seed.AdminId, UserRole.SuperAdmin));
        return (link.ReservationNumber, Uri.UnescapeDataString(link.PaymentLink.Split("token=")[1]));
    }

    [SqlServerWalletFact]
    public async Task OrderLink_Success_OnePaymentThreeAllocationsAndIndependentVouchers_ReplayIsIdempotent()
    {
        var fixture = await ReadyLinkOrderAsync();
        var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]);
        int paymentId;
        await using (var db = Open())
        {
            var before = await LinkPayments(db).GetReservationPaymentPreparationAsync(link.Number, link.Token);
            Assert.True(before.IsAggregate); Assert.True(before.CanInitiate); Assert.Equal(600, before.RemainingAmount);
            Assert.Equal(3, before.Members.Count(row => row.Included));
            paymentId = (await LinkPayments(db).ContinueReservationPaymentAsync(link.Number, link.Token)).PaymentId!.Value;
            var repeated = await LinkPayments(db).ContinueReservationPaymentAsync(link.Number, link.Token);
            Assert.Equal(paymentId, repeated.PaymentId); Assert.True(repeated.IsReplay);
            Assert.Equal("paid", (await LinkMock(db).SimulateReservationAsync(link.Number, link.Token, paymentId, true)).State);
            Assert.Equal("paid", (await LinkMock(db).SimulateReservationAsync(link.Number, link.Token, paymentId, true)).State);
            Assert.True((await LinkCallbacks(db).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
                LinkProvider.CreateSignedCallback(paymentId, $"mock-event-{paymentId}-success", $"mock-transaction-{paymentId}",
                    600, "IRR", true, DateTime.UtcNow))).IsDuplicate);
            var after = await LinkPayments(db).GetReservationPaymentPreparationAsync(link.Number, link.Token);
            Assert.False(after.CanInitiate); Assert.Equal(0, after.RemainingAmount);
            Assert.All(after.Members, row => Assert.Equal(ReservationStatus.Confirmed, row.Status));
        }
        await using var fresh = Open();
        var payment = await fresh.Payments.Include(row => row.Items).SingleAsync(row => row.Id == paymentId);
        Assert.Null(payment.ReservationId); Assert.Equal(600, payment.Amount); Assert.Equal(600, payment.Items.Sum(row => row.AllocatedAmount));
        Assert.Equal(3, payment.Items.Count); Assert.All(payment.Items, row => Assert.Equal(200, row.AllocatedAmount));
        Assert.Single(await fresh.PaymentCallbackReceipts.Where(row => row.PaymentId == paymentId).ToListAsync());
        Assert.Equal(3, await fresh.ReservationFinancialSnapshots.CountAsync(row => row.PaymentId == paymentId));
        var vouchers = await fresh.ReservationVouchers.Where(row => fixture.Ids.Contains(row.ReservationId)).ToListAsync();
        Assert.Equal(3, vouchers.Count); Assert.All(vouchers, row => Assert.Equal(200, row.GrossAmount));
        Assert.All(await fresh.Reservations.Where(row => fixture.Ids.Contains(row.Id)).ToListAsync(), row => Assert.Equal(ReservationStatus.Confirmed, row.Status));
        var guest = await fresh.Guests.Where(row => row.Id == fixture.Seed.GuestId).Select(row => row.UserId).SingleAsync();
        var notifications = await fresh.NotificationLogs.Where(row => row.ReservationId.HasValue && fixture.Ids.Contains(row.ReservationId.Value) && row.EventType == NotificationEventType.PaymentSuccessful).ToListAsync();
        Assert.Equal(3, notifications.Count); Assert.All(notifications, row => Assert.Equal(guest, row.RecipientUserId));
    }

    [SqlServerWalletFact]
    public async Task OrderLink_PaidCancelledRejectedExpiredAndUnpreparedMembers_AreExplicitlyExcludedAndUnchanged()
    {
        foreach (var status in new[] { ReservationStatus.Cancelled, ReservationStatus.Rejected, ReservationStatus.PaymentExpired, ReservationStatus.PendingApproval })
        {
            var fixture = await ReadyLinkOrderAsync();
            await using (var db = Open())
            {
                var paid = await Reservations(db).GeneratePaymentLinkAsync(fixture.Ids[0], (fixture.Seed.AdminId, UserRole.SuperAdmin));
                var raw = Uri.UnescapeDataString(paid.PaymentLink.Split("token=")[1]);
                var id = (await LinkPayments(db).ContinueReservationPaymentAsync(paid.ReservationNumber, raw)).PaymentId!.Value;
                await LinkMock(db).SimulateReservationAsync(paid.ReservationNumber, raw, id, true);
                (await db.Reservations.SingleAsync(row => row.Id == fixture.Ids[1])).Status = status;
                await db.SaveChangesAsync();
            }
            var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]); // The anchor itself is already paid.
            await using (var db = Open())
            {
                var preview = await LinkPayments(db).GetReservationPaymentPreparationAsync(link.Number, link.Token);
                Assert.Equal(200, preview.RemainingAmount); Assert.Equal(2, preview.Members.Count(row => !row.Included));
                Assert.All(preview.Members.Where(row => !row.Included), row => Assert.NotEmpty(row.ExclusionReason!));
                var id = (await LinkPayments(db).ContinueReservationPaymentAsync(link.Number, link.Token)).PaymentId!.Value;
                await LinkMock(db).SimulateReservationAsync(link.Number, link.Token, id, true);
            }
            await using var fresh = Open();
            Assert.Equal(ReservationStatus.Confirmed, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Ids[0])).Status);
            Assert.Equal(status, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Ids[1])).Status);
            Assert.Equal(ReservationStatus.Confirmed, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Ids[2])).Status);
        }
    }

    [SqlServerWalletFact]
    public async Task OrderLink_PendingManualReceiptOrHistoricalPartialFunding_BlocksTheEntireQuote()
    {
        foreach (var partial in new[] { false, true })
        {
            var fixture = await ReadyLinkOrderAsync();
            await using var db = Open();
            var service = PreparationService(db);
            var before = await service.GetOrderPaymentLinkQuoteAsync(fixture.Ids[0], (fixture.Seed.AdminId, UserRole.SuperAdmin));
            if (partial) db.Payments.Add(new() { ReservationId = fixture.Ids[1], Channel = PaymentChannel.Online, Status = PaymentStatus.Successful, Amount = 50, Currency = "IRR" });
            else await Payments(db).CreateAsync(new() { ReservationId = fixture.Ids[1], Amount = 200, Currency = "IRR", Method = ManualPaymentMethod.BankTransfer,
                PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId);
            await db.SaveChangesAsync();
            var quote = await service.GetOrderPaymentLinkQuoteAsync(fixture.Ids[0], (fixture.Seed.AdminId, UserRole.SuperAdmin));
            Assert.False(quote.CanCreate); Assert.Contains(quote.Members.Single(row => row.ReservationId == fixture.Ids[1]).ReservationNumber, quote.BlockingReason!);
            await Assert.ThrowsAsync<InvalidOperationException>(() => service.GenerateOrderPaymentLinkAsync(fixture.Ids[0], new() { QuoteHash = before.QuoteHash }, (fixture.Seed.AdminId, UserRole.SuperAdmin)));
            Assert.False(await db.ReservationPaymentLinkTokens.AnyAsync(row => row.ReservationId == fixture.Ids[0]));
        }
    }

    [SqlServerWalletFact]
    public async Task OrderLink_StaleAmountCurrencyMembershipOrDeadline_RequiresFreshLinkBeforeInitiation()
    {
        foreach (var mode in new[] { "amount", "currency", "membership", "deadline" })
        {
            var fixture = await ReadyLinkOrderAsync();
            var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]);
            await using var db = Open();
            var row = await db.Reservations.SingleAsync(row => row.Id == fixture.Ids[1]);
            if (mode == "amount") row.FinalAmount += 1;
            if (mode == "currency") row.Currency = "USD";
            if (mode == "membership") row.Status = ReservationStatus.PendingApproval;
            if (mode == "deadline") row.PaymentExpiresAtUtc = row.PaymentExpiresAtUtc!.Value.AddMinutes(1);
            await db.SaveChangesAsync();
            Assert.False((await LinkPayments(db).ContinueReservationPaymentAsync(link.Number, link.Token)).IsValid);
            var sessionId = await db.Reservations.Where(row => row.Id == fixture.Ids[0]).Select(row => row.BookingSessionId).SingleAsync();
            Assert.False(await db.Payments.AnyAsync(row => row.BookingSessionId == sessionId));
        }
    }

    [SqlServerWalletFact]
    public async Task OrderLink_ChangedMembersAfterInitiationOrLostCapacity_PreservesVerifiedMoneyWithoutPartialApplication()
    {
        foreach (var mode in new[] { "amount", "membership", "capacity", "expired", "manual" })
        {
            var fixture = await ReadyLinkOrderAsync();
            var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]);
            await using var db = Open();
            var id = (await LinkPayments(db).ContinueReservationPaymentAsync(link.Number, link.Token)).PaymentId!.Value;
            var row = await db.Reservations.SingleAsync(row => row.Id == fixture.Ids[1]);
            if (mode == "amount") row.FinalAmount += 1;
            if (mode == "membership") row.Status = ReservationStatus.Cancelled;
            if (mode == "expired") row.PaymentExpiresAtUtc = DateTime.UtcNow.AddMinutes(-1);
            if (mode == "capacity") foreach (var night in await db.Availabilities.Where(n => n.RoomTypeId == fixture.Seed.RoomTypeId).ToListAsync()) night.AvailableCount = 0;
            if (mode == "manual") await Payments(db).CreateAsync(new() { ReservationId = fixture.Ids[1], Amount = 200, Currency = "IRR", Method = ManualPaymentMethod.BankTransfer,
                PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId);
            await db.SaveChangesAsync();
            var callback = LinkProvider.CreateSignedCallback(id, $"order-conflict-{id}", $"transaction-{id}", 600, "IRR", true, DateTime.UtcNow);
            Assert.Equal(PaymentCallbackApplicationState.Failed, (await LinkCallbacks(db).ReceiveAsync(InternalTestPaymentProvider.ProviderName, callback)).ApplicationState);
            await using var fresh = Open();
            var payment = await fresh.Payments.SingleAsync(row => row.Id == id);
            Assert.NotNull(payment.ProviderConfirmedAtUtc); Assert.Null(payment.AppliedAtUtc);
            Assert.Equal(3, await fresh.PaymentItems.CountAsync(item => item.PaymentId == id));
            Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.PaymentId == id));
            Assert.False(await fresh.ReservationVouchers.AnyAsync(row => fixture.Ids.Contains(row.ReservationId)));
            Assert.All(await fresh.Reservations.Where(row => fixture.Ids.Contains(row.Id)).ToListAsync(), row => Assert.NotEqual(ReservationStatus.Confirmed, row.Status));
            Assert.False((await LinkPayments(fresh).GetReservationPaymentPreparationAsync(link.Number, link.Token)).CanInitiate);
        }
    }

    [SqlServerWalletFact]
    public async Task OrderLink_SingleAndAggregateInitiationsOverlap_OnlyOneCanCollect()
    {
        foreach (var groupFirst in new[] { false, true })
        {
            var fixture = await ReadyLinkOrderAsync();
            var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]);
            string number, token;
            await using (var setup = Open())
            {
                var single = await Reservations(setup).GeneratePaymentLinkAsync(fixture.Ids[1], (fixture.Seed.AdminId, UserRole.SuperAdmin));
                number = single.ReservationNumber; token = Uri.UnescapeDataString(single.PaymentLink.Split("token=")[1]);
            }
            var gate = new CommitGate(); var signal = new LinkQuerySignal();
            await using var firstDb = Open(gate); await using var secondDb = Open(signal);
            var first = LinkPayments(firstDb).ContinueReservationPaymentAsync(groupFirst ? link.Number : number, groupFirst ? link.Token : token);
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
            var second = LinkPayments(secondDb).ContinueReservationPaymentAsync(groupFirst ? number : link.Number, groupFirst ? token : link.Token);
            try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150); Assert.False(second.IsCompleted); }
            finally { gate.Release.TrySetResult(); }
            Assert.True((await first).IsValid); Assert.False((await second).IsValid);
            await using var fresh = Open();
            Assert.Equal(1, await fresh.Payments.CountAsync(row => row.ReservationId == fixture.Ids[1] || row.Items.Any(i => fixture.Ids.Contains(i.ReservationId))));
        }
    }

    [SqlServerWalletFact]
    public async Task OrderLink_CallbackReplayAndFailureBeforeCommit_KeepAtomicFinancialRecognition()
    {
        var fixture = await ReadyLinkOrderAsync();
        var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]); int id;
        await using (var setup = Open()) id = (await LinkPayments(setup).ContinueReservationPaymentAsync(link.Number, link.Token)).PaymentId!.Value;
        var callback = LinkProvider.CreateSignedCallback(id, $"rollback-order-{id}", $"transaction-{id}", 600, "IRR", true, DateTime.UtcNow);
        await using (var failing = Open(new LinkApplicationCommitFailure()))
            Assert.Equal(PaymentCallbackApplicationState.Failed, (await LinkCallbacks(failing).ReceiveAsync(InternalTestPaymentProvider.ProviderName, callback)).ApplicationState);
        await using (var fresh = Open())
        {
            Assert.NotNull((await fresh.Payments.SingleAsync(row => row.Id == id)).ProviderConfirmedAtUtc);
            Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.PaymentId == id));
            Assert.False(await fresh.FinancialEntries.AnyAsync(row => fixture.Ids.Contains(row.ReservationId!.Value)));
            Assert.False(await fresh.ReservationVouchers.AnyAsync(row => fixture.Ids.Contains(row.ReservationId)));
            Assert.All(await fresh.Reservations.Where(row => fixture.Ids.Contains(row.Id)).ToListAsync(), row => Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, row.Status));
        }
        var gate = new CommitGate();
        await using var firstDb = Open(gate); await using var secondDb = Open();
        var first = LinkCallbacks(firstDb).RetryApplicationAsync(id);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var second = LinkCallbacks(secondDb).RetryApplicationAsync(id);
        try { await Task.Delay(150); Assert.False(second.IsCompleted); } finally { gate.Release.TrySetResult(); }
        Assert.All(await Task.WhenAll(first, second), row => Assert.Equal(PaymentCallbackApplicationState.Applied, row.ApplicationState));
        await using var final = Open();
        Assert.Single(await final.PaymentCallbackReceipts.Where(row => row.PaymentId == id).ToListAsync());
        Assert.Equal(3, await final.ReservationFinancialSnapshots.CountAsync(row => row.PaymentId == id));
        Assert.Equal(600, await final.PaymentItems.Where(row => row.PaymentId == id).SumAsync(row => row.AllocatedAmount));
    }

    [SqlServerWalletFact]
    public async Task OrderLink_ActualMembershipChange_InvalidatesTokenWithoutDisclosingNewMembers()
    {
        foreach (var mode in new[] { "remove", "add", "add-pending-receipt" })
        {
            var fixture = await ReadyLinkOrderAsync();
            var other = await ReadyLinkOrderAsync();
            var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]);
            await using var db = Open();
            var own = await db.Reservations.SingleAsync(row => row.Id == fixture.Ids[0]);
            var foreign = await db.Reservations.SingleAsync(row => row.Id == other.Ids[0]);
            if (mode != "remove") foreign.BookingSessionId = own.BookingSessionId;
            else (await db.Reservations.SingleAsync(row => row.Id == fixture.Ids[1])).BookingSessionId = foreign.BookingSessionId;
            if (mode == "add-pending-receipt")
            {
                foreign.PropertyId = own.PropertyId;
                foreign.RoomTypeId = own.RoomTypeId;
                foreign.RoomId = null;
            }
            await db.SaveChangesAsync();
            if (mode == "add-pending-receipt")
                await Payments(db).CreateAsync(new() { ReservationId = foreign.Id, Amount = 200, Currency = "IRR",
                    Method = ManualPaymentMethod.BankTransfer, PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId);
            var preparation = await LinkPayments(db).GetReservationPaymentPreparationAsync(link.Number, link.Token);
            Assert.False(preparation.CanInitiate); Assert.Equal(3, preparation.Members.Count);
            Assert.DoesNotContain(preparation.Members, row => other.Ids.Contains(row.ReservationId));
            Assert.DoesNotContain(foreign.ReservationNumber!, preparation.InvalidReason!);
            Assert.False((await LinkPayments(db).ContinueReservationPaymentAsync(link.Number, link.Token)).IsValid);
        }
    }

    [SqlServerWalletFact]
    public async Task OrderLink_ManualApprovalAndCallbackOverlap_KeepConfirmedSiblingAndRequireFinancialFollowUp()
    {
        var fixture = await ReadyLinkOrderAsync();
        var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]); int id, manualId;
        await using (var setup = Open())
        {
            id = (await LinkPayments(setup).ContinueReservationPaymentAsync(link.Number, link.Token)).PaymentId!.Value;
            manualId = (await Payments(setup).CreateAsync(new() { ReservationId = fixture.Ids[1], Amount = 200, Currency = "IRR",
                Method = ManualPaymentMethod.BankTransfer, PaymentDate = DateOnly.FromDateTime(DateTime.UtcNow) }, fixture.Seed.AdminId)).PaymentId;
        }
        var gate = new CommitGate(); var signal = new LinkQuerySignal();
        await using var manualDb = Open(gate); await using var onlineDb = Open(signal);
        var first = Payments(manualDb).ApproveAsync(manualId, fixture.Seed.AdminId);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var second = LinkCallbacks(onlineDb).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
            LinkProvider.CreateSignedCallback(id, $"manual-race-{id}", $"transaction-{id}", 600, "IRR", true, DateTime.UtcNow));
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150); Assert.False(second.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        await first; Assert.Equal(PaymentCallbackApplicationState.Failed, (await second).ApplicationState);
        await using var fresh = Open();
        Assert.Equal(ReservationStatus.Confirmed, (await fresh.Reservations.SingleAsync(row => row.Id == fixture.Ids[1])).Status);
        Assert.Equal(2, await fresh.Reservations.CountAsync(row => fixture.Ids.Contains(row.Id) && row.Status == ReservationStatus.ApprovedAwaitingPayment));
        Assert.NotNull((await fresh.Payments.SingleAsync(row => row.Id == id)).ProviderConfirmedAtUtc);
        Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.PaymentId == id));
        Assert.Equal(1, await fresh.ReservationFinancialSnapshots.CountAsync(row => fixture.Ids.Contains(row.ReservationId)));
    }

    [SqlServerWalletFact]
    public async Task OrderLink_ExpirationAndCallbackOverlap_DoNotConfirmReleasedCapacityOrLoseVerifiedMoney()
    {
        var fixture = await ReadyLinkOrderAsync();
        var link = await GroupLinkAsync(fixture.Seed, fixture.Ids[0]); int id;
        await using (var setup = Open())
        {
            id = (await LinkPayments(setup).ContinueReservationPaymentAsync(link.Number, link.Token)).PaymentId!.Value;
            foreach (var row in await setup.Reservations.Where(row => fixture.Ids.Contains(row.Id)).ToListAsync()) row.PaymentExpiresAtUtc = DateTime.UtcNow.AddHours(-2);
            await setup.SaveChangesAsync();
        }
        var gate = new CommitGate(); var signal = new LinkQuerySignal();
        await using var expiryDb = Open(gate); await using var onlineDb = Open(signal);
        var first = PreparationService(expiryDb).ExpireApprovedUnpaidReservationsAsync(30);
        await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30));
        var second = LinkCallbacks(onlineDb).ReceiveAsync(InternalTestPaymentProvider.ProviderName,
            LinkProvider.CreateSignedCallback(id, $"expiry-order-{id}", $"transaction-{id}", 600, "IRR", true, DateTime.UtcNow));
        try { await signal.Entered.Task.WaitAsync(TimeSpan.FromSeconds(30)); await Task.Delay(150); Assert.False(second.IsCompleted); }
        finally { gate.Release.TrySetResult(); }
        Assert.True(await first >= 3); Assert.Equal(PaymentCallbackApplicationState.Failed, (await second).ApplicationState);
        await using var fresh = Open();
        Assert.All(await fresh.Reservations.Where(row => fixture.Ids.Contains(row.Id)).ToListAsync(), row => Assert.Equal(ReservationStatus.PaymentExpired, row.Status));
        Assert.NotNull((await fresh.Payments.SingleAsync(row => row.Id == id)).ProviderConfirmedAtUtc);
        Assert.False(await fresh.ReservationFinancialSnapshots.AnyAsync(row => row.PaymentId == id));
    }

    [SqlServerWalletFact]
    public async Task OrderLink_PermissionAndPropertyScope_AreEnforcedBeforeReadingMembersOrIssuingToken()
    {
        var fixture = await ReadyLinkOrderAsync();
        var other = await ReadyLinkOrderAsync();
        await using var db = Open();
        var service = PreparationService(db);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetOrderPaymentLinkQuoteAsync(fixture.Ids[0], (fixture.Seed.AdminId, UserRole.Client)));
        var ownerId = (await db.Properties.SingleAsync(row => row.Id == fixture.Seed.PropertyId)).OwnerId;
        (await db.Users.SingleAsync(row => row.Id == ownerId)).Role = UserRole.AdminAssistant;
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetOrderPaymentLinkQuoteAsync(fixture.Ids[0], (ownerId, UserRole.AdminAssistant)));
        if (!await db.Permissions.AnyAsync(row => row.Key == PermissionKey.ManageReservations)) db.Permissions.Add(new() { Key = PermissionKey.ManageReservations, Name = "Synthetic reservations" });
        db.UserPermissions.Add(new() { UserId = ownerId, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetOrderPaymentLinkQuoteAsync(other.Ids[0], (ownerId, UserRole.AdminAssistant)));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GenerateOrderPaymentLinkAsync(other.Ids[0], new(), (ownerId, UserRole.AdminAssistant)));
        (await db.Reservations.SingleAsync(row => row.Id == other.Ids[1])).BookingSessionId = (await db.Reservations.SingleAsync(row => row.Id == fixture.Ids[0])).BookingSessionId;
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetOrderPaymentLinkQuoteAsync(fixture.Ids[0], (ownerId, UserRole.AdminAssistant)));
    }
}

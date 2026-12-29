using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services.Wallet;

public sealed partial class WalletService
{
    private async Task CheckReconciliationFundingAsync(int userId, string currency, int? accountId,
        WalletReconciliationOptions options, List<string> truncated, List<string> limitations,
        ReconciliationFinding find, CancellationToken ct)
    {
        // All reads run inside ReconcileAsync's transaction. Query roots include reverse
        // references so a corrupt owner/currency cannot simply disappear from the report.
        var key = accountId ?? 0;
        var accountsQuery = context.WalletAccounts.IgnoreQueryFilters().AsNoTracking();
        var lotsQuery = context.WalletLots.IgnoreQueryFilters().AsNoTracking();
        var entriesQuery = context.WalletEntries.IgnoreQueryFilters().AsNoTracking();
        var holdsQuery = context.WalletHolds.IgnoreQueryFilters().AsNoTracking();
        var heldQuery = context.WalletHoldAllocations.IgnoreQueryFilters().AsNoTracking();
        var reservationsQuery = context.Reservations.IgnoreQueryFilters().AsNoTracking();
        var sessionsQuery = context.BookingSessions.IgnoreQueryFilters().AsNoTracking();
        var ownedLots = lotsQuery.Where(l => l.WalletAccountId == key).Select(l => l.Id);
        var ownedEntries = entriesQuery.Where(e => e.WalletAccountId == key || ownedLots.Contains(e.WalletLotId)).Select(e => e.Id);
        var ownedHolds = holdsQuery.Where(h => h.WalletAccountId == key).Select(h => h.Id);
        var ownedHeld = heldQuery.Where(a => a.WalletAccountId == key || ownedLots.Contains(a.WalletLotId) || ownedHolds.Contains(a.WalletHoldId)).Select(a => a.Id);
        var ownedReservations = reservationsQuery.Where(r => r.ClientId == userId && r.Currency.Trim().ToUpper() == currency).Select(r => r.Id);
        var ownedSessions = sessionsQuery.Where(s => s.ClientId == userId && s.Currency.Trim().ToUpper() == currency).Select(s => s.Id);
        var allSources = context.ReservationWalletFundingAllocations.IgnoreQueryFilters().AsNoTracking();
        var anchorSources = allSources.Where(a => a.WalletAccountId == key || ownedLots.Contains(a.WalletLotId) || ownedHeld.Contains(a.WalletHoldAllocationId));
        var snapshotsQuery = context.ReservationFinancialSnapshots.IgnoreQueryFilters().AsNoTracking()
            .Where(s => ownedReservations.Contains(s.ReservationId) || anchorSources.Select(a => a.ReservationFinancialSnapshotId).Contains(s.Id));
        var plansQuery = context.BookingFundingAttempts.IgnoreQueryFilters().AsNoTracking()
            .Where(p => ownedHolds.Contains(p.WalletHoldId) || ownedSessions.Contains(p.BookingSessionId) ||
                snapshotsQuery.Select(s => s.BookingFundingAttemptId).Contains(p.Id));
        var allDecisions = context.CancellationSourceDispositions.IgnoreQueryFilters().AsNoTracking();
        var resolutionsQuery = context.CancellationFinancialResolutions.IgnoreQueryFilters().AsNoTracking()
            .Where(r => ownedReservations.Contains(r.ReservationId) || snapshotsQuery.Select(s => s.Id).Contains(r.ReservationFinancialSnapshotId) ||
                allDecisions.Any(d => d.CancellationFinancialResolutionId == r.Id &&
                    (anchorSources.Select(a => (int?)a.Id).Contains(d.ReservationWalletFundingAllocationId) || ownedEntries.Select(id => (int?)id).Contains(d.RestoreWalletEntryId))));
        var decisionsQuery = allDecisions.Where(d => resolutionsQuery.Select(r => r.Id).Contains(d.CancellationFinancialResolutionId) ||
            anchorSources.Select(a => (int?)a.Id).Contains(d.ReservationWalletFundingAllocationId) || ownedEntries.Select(id => (int?)id).Contains(d.RestoreWalletEntryId));
        var sourcesQuery = allSources.Where(a => anchorSources.Select(x => x.Id).Contains(a.Id) ||
            snapshotsQuery.Select(s => s.Id).Contains(a.ReservationFinancialSnapshotId) || decisionsQuery.Select(d => d.ReservationWalletFundingAllocationId).Contains(a.Id));
        var giftsQuery = context.WelcomeGiftGrants.IgnoreQueryFilters().AsNoTracking().Where(g =>
            g.UserId == userId && currency == "IRR" || ownedLots.Contains(g.WalletLotId) || ownedEntries.Contains(g.WalletEntryId));
        var cashbackQuery = context.ReservationCashbackEntitlements.IgnoreQueryFilters().AsNoTracking().Where(g =>
            g.UserId == userId && g.Currency.Trim().ToUpper() == currency || ownedReservations.Contains(g.ReservationId) ||
            ownedLots.Select(id => (int?)id).Contains(g.GrantedWalletLotId) || ownedEntries.Select(id => (int?)id).Contains(g.GrantedWalletEntryId));

        Task<List<T>> Read<T>(IQueryable<T> query, string name) => ReadReconciliationSetAsync(query, $"Funding.{name}", options, truncated, ct);
        var snapshots = await Read(snapshotsQuery.OrderBy(s => s.Id).Select(s => new ReservationFinancialSnapshot
        {
            Id = s.Id, ReservationId = s.ReservationId, PropertyId = s.PropertyId, PaymentId = s.PaymentId,
            PaymentItemId = s.PaymentItemId, BookingFundingAttemptId = s.BookingFundingAttemptId,
            GrossAmount = s.GrossAmount, WalletFundingAmount = s.WalletFundingAmount, Currency = s.Currency
        }), "Snapshots");
        var sources = await Read(sourcesQuery.OrderBy(a => a.Id).Select(a => new ReservationWalletFundingAllocation
        {
            Id = a.Id, ReservationFinancialSnapshotId = a.ReservationFinancialSnapshotId, WalletHoldAllocationId = a.WalletHoldAllocationId,
            WalletAccountId = a.WalletAccountId, WalletLotId = a.WalletLotId, Amount = a.Amount
        }), "Sources");
        var plans = await Read(plansQuery.OrderBy(p => p.Id).Select(p => new BookingFundingAttempt
        {
            Id = p.Id, BookingSessionId = p.BookingSessionId, WalletHoldId = p.WalletHoldId, PaymentId = p.PaymentId,
            Currency = p.Currency, AppliedAtUtc = p.AppliedAtUtc
        }), "Plans");
        var planItems = await Read(context.BookingFundingItems.IgnoreQueryFilters().AsNoTracking()
            .Where(i => plansQuery.Select(p => p.Id).Contains(i.BookingFundingAttemptId)).OrderBy(i => i.Id)
            .Select(i => new BookingFundingItem { Id = i.Id, BookingFundingAttemptId = i.BookingFundingAttemptId,
                ReservationId = i.ReservationId, GuestPayable = i.GuestPayable, WalletAmount = i.WalletAmount }), "PlanItems");
        var holds = await Read(holdsQuery.Where(h => plansQuery.Select(p => p.WalletHoldId).Contains(h.Id) ||
            heldQuery.Where(a => sourcesQuery.Select(s => s.WalletHoldAllocationId).Contains(a.Id)).Select(a => a.WalletHoldId).Contains(h.Id))
            .OrderBy(h => h.Id).Select(h => new WalletHold { Id = h.Id, WalletAccountId = h.WalletAccountId, Amount = h.Amount, Status = h.Status }), "Holds");
        var held = await Read(heldQuery.Where(a => plansQuery.Select(p => p.WalletHoldId).Contains(a.WalletHoldId) ||
            sourcesQuery.Select(s => s.WalletHoldAllocationId).Contains(a.Id)).OrderBy(a => a.Id)
            .Select(a => new WalletHoldAllocation { Id = a.Id, WalletHoldId = a.WalletHoldId, WalletAccountId = a.WalletAccountId,
                WalletLotId = a.WalletLotId, Amount = a.Amount }), "HoldAllocations");
        var lots = await Read(lotsQuery.Where(l => sourcesQuery.Select(a => a.WalletLotId).Contains(l.Id) ||
            giftsQuery.Select(g => g.WalletLotId).Contains(l.Id) || cashbackQuery.Select(g => g.GrantedWalletLotId).Contains(l.Id))
            .OrderBy(l => l.Id).Select(l => new WalletLot { Id = l.Id, WalletAccountId = l.WalletAccountId,
                SourceType = l.SourceType, IsWithdrawable = l.IsWithdrawable, ExpiresAtUtc = l.ExpiresAtUtc, SourceReference = l.SourceReference }), "Lots");
        var lotAccountIds = lots.Select(l => l.WalletAccountId).Distinct().ToArray();
        var accounts = await Read(accountsQuery.Where(a => lotAccountIds.Contains(a.Id)).OrderBy(a => a.Id)
            .Select(a => new WalletAccount { Id = a.Id, UserId = a.UserId, Currency = a.Currency }), "Accounts");
        var entries = await Read(entriesQuery.Where(e => giftsQuery.Select(g => g.WalletEntryId).Contains(e.Id) ||
            cashbackQuery.Select(g => g.GrantedWalletEntryId).Contains(e.Id) || decisionsQuery.Select(d => d.RestoreWalletEntryId).Contains(e.Id))
            .OrderBy(e => e.Id).Select(e => new WalletEntry { Id = e.Id, WalletAccountId = e.WalletAccountId,
                WalletLotId = e.WalletLotId, Direction = e.Direction, Amount = e.Amount }), "LinkedEntries");
        var reservations = await Read(reservationsQuery.Where(r => ownedReservations.Contains(r.Id) ||
            snapshotsQuery.Select(s => s.ReservationId).Contains(r.Id) || cashbackQuery.Select(g => g.ReservationId).Contains(r.Id))
            .OrderBy(r => r.Id).Select(r => new Reservation { Id = r.Id, ClientId = r.ClientId, PropertyId = r.PropertyId,
                BookingSessionId = r.BookingSessionId, Currency = r.Currency, Status = r.Status }), "Reservations");
        var sessionIds = reservations.Select(r => r.BookingSessionId).Concat(plans.Select(p => (int?)p.BookingSessionId)).Distinct().ToArray();
        var sessions = await Read(sessionsQuery.Where(s => sessionIds.Contains(s.Id)).OrderBy(s => s.Id)
            .Select(s => new BookingSession { Id = s.Id, ClientId = s.ClientId, Currency = s.Currency }), "Sessions");
        var payments = await Read(context.Payments.IgnoreQueryFilters().AsNoTracking().Where(p =>
            snapshotsQuery.Select(s => s.PaymentId).Contains(p.Id) || plansQuery.Select(a => a.PaymentId).Contains(p.Id) || decisionsQuery.Select(d => d.PaymentId).Contains(p.Id))
            .OrderBy(p => p.Id).Select(p => new Payment { Id = p.Id, ReservationId = p.ReservationId, BookingSessionId = p.BookingSessionId,
                Currency = p.Currency, Amount = p.Amount, Status = p.Status }), "Payments");
        var paymentItems = await Read(context.PaymentItems.IgnoreQueryFilters().AsNoTracking().Where(i =>
            snapshotsQuery.Select(s => s.PaymentItemId).Contains(i.Id) || decisionsQuery.Select(d => d.PaymentItemId).Contains(i.Id))
            .OrderBy(i => i.Id).Select(i => new PaymentItem { Id = i.Id, PaymentId = i.PaymentId, ReservationId = i.ReservationId,
                Currency = i.Currency, AllocatedAmount = i.AllocatedAmount }), "PaymentItems");
        var resolutions = await Read(resolutionsQuery.OrderBy(r => r.Id).Select(r => new CancellationFinancialResolution
        {
            Id = r.Id, ReservationId = r.ReservationId, ReservationFinancialSnapshotId = r.ReservationFinancialSnapshotId,
            PropertyId = r.PropertyId, PaymentId = r.PaymentId, PaymentItemId = r.PaymentItemId, Mode = r.Mode, Currency = r.Currency,
            GrossPaidAmount = r.GrossPaidAmount, GuestRefundAmount = r.GuestRefundAmount, GuestWalletRestoreAmount = r.GuestWalletRestoreAmount,
            ForfeitedAmount = r.ForfeitedAmount, FinalPropertyShare = r.FinalPropertyShare, FinalKoochShare = r.FinalKoochShare
        }), "Resolutions");
        var decisions = await Read(decisionsQuery.OrderBy(d => d.Id).Select(d => new CancellationSourceDisposition
        {
            Id = d.Id, CancellationFinancialResolutionId = d.CancellationFinancialResolutionId,
            ReservationWalletFundingAllocationId = d.ReservationWalletFundingAllocationId, PaymentId = d.PaymentId, PaymentItemId = d.PaymentItemId,
            RestoreWalletEntryId = d.RestoreWalletEntryId, FundedAmount = d.FundedAmount, CashRefundAmount = d.CashRefundAmount,
            WalletRestoreAmount = d.WalletRestoreAmount, NotReturnedAmount = d.NotReturnedAmount
        }), "Dispositions");
        var executions = await Read(context.CancellationCashRefundExecutions.IgnoreQueryFilters().AsNoTracking()
            .Where(e => resolutionsQuery.Select(r => r.Id).Contains(e.CancellationFinancialResolutionId)).OrderBy(e => e.Id)
            .Select(e => new CancellationCashRefundExecution { Id = e.Id, CancellationFinancialResolutionId = e.CancellationFinancialResolutionId,
                Amount = e.Amount, Currency = e.Currency }), "CashExecutions");
        var gifts = await Read(giftsQuery.OrderBy(g => g.Id).Select(g => new WelcomeGiftGrant
        {
            Id = g.Id, UserId = g.UserId, CampaignId = g.CampaignId, WalletLotId = g.WalletLotId, WalletEntryId = g.WalletEntryId,
            AmountSnapshot = g.AmountSnapshot, ValidityDaysSnapshot = g.ValidityDaysSnapshot, GrantedAtUtc = g.GrantedAtUtc, ExpiresAtUtc = g.ExpiresAtUtc
        }), "WelcomeGifts");
        var cashbacks = await Read(cashbackQuery.OrderBy(g => g.Id).Select(g => new ReservationCashbackEntitlement
        {
            Id = g.Id, UserId = g.UserId, ReservationId = g.ReservationId, PropertyId = g.PropertyId, Currency = g.Currency,
            Status = g.Status, CashbackAmount = g.CashbackAmount, ExpiryDaysSnapshot = g.ExpiryDaysSnapshot,
            GrantedAtUtc = g.GrantedAtUtc, GrantedWalletLotId = g.GrantedWalletLotId, GrantedWalletEntryId = g.GrantedWalletEntryId
        }), "Cashback");
        var legacy = await Read(context.RefundRecords.IgnoreQueryFilters().AsNoTracking()
            .Where(r => ownedReservations.Contains(r.ReservationId) || snapshotsQuery.Select(s => s.ReservationId).Contains(r.ReservationId))
            .OrderBy(r => r.Id).Select(r => new { r.Id, r.ReservationId }), "LegacyRefunds");

        // Never diagnose missing relationships or aggregate mismatches from a partial graph.
        if (truncated.Any(s => s.StartsWith("Funding.", StringComparison.Ordinal))) return;
        void Fail(string code, string type, int id, string expected, string actual) =>
            find(code, expected, actual, new WalletRecordReference(type, id));
        void Limit(string code) { if (!limitations.Contains(code)) limitations.Add(code); }
        var snapshotById = snapshots.ToDictionary(s => s.Id);
        var sourceById = sources.ToDictionary(s => s.Id);
        var planById = plans.ToDictionary(p => p.Id);
        var reservationById = reservations.ToDictionary(r => r.Id);
        var sessionById = sessions.ToDictionary(s => s.Id);
        var holdById = holds.ToDictionary(h => h.Id);
        var heldById = held.ToDictionary(a => a.Id);
        var lotById = lots.ToDictionary(l => l.Id);
        var accountById = accounts.ToDictionary(a => a.Id);
        var entryById = entries.ToDictionary(e => e.Id);
        var paymentById = payments.ToDictionary(p => p.Id);
        var paymentItemById = paymentItems.ToDictionary(i => i.Id);
        var sourcesBySnapshot = sources.ToLookup(a => a.ReservationFinancialSnapshotId);
        var sourcesByHeld = sources.ToLookup(a => a.WalletHoldAllocationId);
        var itemsByPlan = planItems.ToLookup(i => i.BookingFundingAttemptId);
        var snapshotsByPlan = snapshots.ToLookup(s => s.BookingFundingAttemptId);
        var heldByHold = held.ToLookup(a => a.WalletHoldId);

        foreach (var s in snapshots)
        {
            var reservation = reservationById.GetValueOrDefault(s.ReservationId);
            if (reservation is null || reservation.ClientId != userId || reservation.Currency != currency ||
                s.Currency != currency || s.PropertyId != reservation.PropertyId)
                Fail("FundingOwnershipMismatch", "ReservationFinancialSnapshot", s.Id, "Selected owner, currency and property", "Missing or conflicting reservation identity");
            var external = s.GrossAmount - s.WalletFundingAmount; // CancellationFunding's historical source rule.
            if (!ReconciliationMoney(s.GrossAmount) || !CancellationFunding.IsMoney(s.WalletFundingAmount) ||
                !CancellationFunding.IsMoney(external))
                Fail("InvalidReservationFundingAmounts", "ReservationFinancialSnapshot", s.Id, "Positive gross; nonnegative wallet/external funding", $"{s.GrossAmount}/{s.WalletFundingAmount}/{external}");
            var payment = paymentById.GetValueOrDefault(s.PaymentId ?? 0);
            var item = paymentItemById.GetValueOrDefault(s.PaymentItemId ?? 0);
            if (external > 0 && (payment is null || payment.Status != PaymentStatus.Successful || payment.Currency != s.Currency ||
                external > payment.Amount || (s.PaymentItemId.HasValue
                    ? item is null || item.PaymentId != payment.Id || item.ReservationId != s.ReservationId || item.Currency != s.Currency ||
                        item.AllocatedAmount != external || payment.BookingSessionId != reservation?.BookingSessionId || payment.ReservationId.HasValue
                    : payment.ReservationId != s.ReservationId || payment.BookingSessionId.HasValue || payment.Amount != external)))
                Fail("ExternalFundingMismatch", "ReservationFinancialSnapshot", s.Id, ReconciliationNumber(external), "Missing or inconsistent original payment/allocation");
            if (external == 0 && s.PaymentItemId.HasValue)
                Fail("ExternalFundingMismatch", "ReservationFinancialSnapshot", s.Id, "No external item for wallet-only reservation", s.PaymentItemId.ToString()!);
            var attributed = sourcesBySnapshot[s.Id].Sum(a => a.Amount);
            if (attributed != s.WalletFundingAmount)
                Fail("ReservationWalletFundingMismatch", "ReservationFinancialSnapshot", s.Id, ReconciliationNumber(s.WalletFundingAmount), ReconciliationNumber(attributed));
            if (s.BookingFundingAttemptId is { } planId)
            {
                var plan = planById.GetValueOrDefault(planId);
                var items = itemsByPlan[planId].Where(i => i.ReservationId == s.ReservationId).ToArray();
                if (plan is null || !plan.AppliedAtUtc.HasValue || plan.PaymentId != s.PaymentId || plan.Currency != s.Currency ||
                    plan.BookingSessionId != reservation?.BookingSessionId || items.Length != 1 ||
                    items[0].GuestPayable != s.GrossAmount || items[0].WalletAmount != s.WalletFundingAmount)
                    Fail("ReservationFundingPlanMismatch", "ReservationFinancialSnapshot", s.Id, "Original applied plan and item", $"Plan {planId}");
            }
            else if (s.WalletFundingAmount != 0 || sourcesBySnapshot[s.Id].Any())
                Fail("MissingWalletFundingPlan", "ReservationFinancialSnapshot", s.Id, "Original booking funding plan", "Missing");
        }
        foreach (var a in sources)
        {
            var s = snapshotById.GetValueOrDefault(a.ReservationFinancialSnapshotId);
            var original = heldById.GetValueOrDefault(a.WalletHoldAllocationId);
            var lot = lotById.GetValueOrDefault(a.WalletLotId);
            var owner = accountById.GetValueOrDefault(a.WalletAccountId);
            var plan = planById.GetValueOrDefault(s?.BookingFundingAttemptId ?? 0);
            if (!ReconciliationMoney(a.Amount) || s is null || original is null || lot is null || owner is null ||
                plan is null || original.WalletHoldId != plan.WalletHoldId || original.WalletAccountId != a.WalletAccountId ||
                original.WalletLotId != a.WalletLotId || original.Amount < a.Amount || lot.WalletAccountId != a.WalletAccountId ||
                owner.UserId != userId || owner.Currency != currency || owner.Currency != s.Currency)
                Fail("WalletFundingProvenanceMismatch", "ReservationWalletFundingAllocation", a.Id, "Original hold/account/lot and selected owner/currency", "Missing or conflicting provenance");
        }
        foreach (var p in plans)
        {
            var hold = holdById.GetValueOrDefault(p.WalletHoldId);
            var session = sessionById.GetValueOrDefault(p.BookingSessionId);
            if (hold is null || hold.WalletAccountId != key || session is null || session.ClientId != userId || session.Currency != currency || p.Currency != currency)
                Fail("BookingFundingOwnershipMismatch", "BookingFundingAttempt", p.Id, "Selected wallet/session owner and currency", "Missing or conflicting identity");
            if (!p.AppliedAtUtc.HasValue)
            {
                if (hold?.Status == WalletHoldStatus.Consumed)
                    Fail("FundingPlanStateMismatch", "BookingFundingAttempt", p.Id, "Applied consumed plan", "Consumed but unapplied");
                continue; // Active, released and expired unsuccessful attempts are not missing payments.
            }
            Limit("ConsumedHoldLedgerEntriesHaveNoOperationLink");
            var items = itemsByPlan[p.Id].ToArray();
            var external = items.Sum(i => i.GuestPayable - i.WalletAmount);
            var payment = paymentById.GetValueOrDefault(p.PaymentId ?? 0);
            if (hold?.Status != WalletHoldStatus.Consumed || items.Length == 0 || items.Sum(i => i.WalletAmount) != hold.Amount ||
                heldByHold[p.WalletHoldId].Sum(a => a.Amount) != hold.Amount ||
                external != (payment?.Amount ?? 0) || external < 0 ||
                p.PaymentId.HasValue && (payment is null || !ReconciliationMoney(payment.Amount) || payment.Status != PaymentStatus.Successful ||
                    payment.Currency != p.Currency || payment.BookingSessionId != p.BookingSessionId || payment.ReservationId.HasValue))
                Fail("ConsumedFundingPlanMismatch", "BookingFundingAttempt", p.Id, "Consumed hold = wallet plan; external plan = payment", "Amounts, state or external payment disagree");
            foreach (var item in items)
                if (!ReconciliationMoney(item.GuestPayable) || !CancellationFunding.IsMoney(item.WalletAmount) || item.WalletAmount > item.GuestPayable ||
                    snapshotsByPlan[p.Id].Count(s => s.ReservationId == item.ReservationId) != 1)
                    Fail("FundingPlanItemMismatch", "BookingFundingItem", item.Id, "Valid amounts and one historical snapshot", "Invalid or missing recognition");
            foreach (var allocation in heldByHold[p.WalletHoldId])
                if (sourcesByHeld[allocation.Id].Sum(a => a.Amount) != allocation.Amount)
                    Fail("ConsumedAllocationProvenanceMismatch", "WalletHoldAllocation", allocation.Id,
                        ReconciliationNumber(allocation.Amount), ReconciliationNumber(sourcesByHeld[allocation.Id].Sum(a => a.Amount)));
        }

        CheckReconciliationRefunds(resolutions, decisions, executions, legacy.Select(r => r.ReservationId).ToHashSet(),
            snapshotById, sourceById, lotById, entryById, reservationById, Fail, Limit);
        CheckReconciliationGrants(userId, currency, gifts, cashbacks, lotById, accountById, entryById, reservationById, Fail);
        var linkedCredits = gifts.Select(g => (Entry: g.WalletEntryId, Reference: new WalletRecordReference("WelcomeGiftGrant", g.Id)))
            .Concat(cashbacks.Where(g => g.GrantedWalletEntryId.HasValue)
                .Select(g => (Entry: g.GrantedWalletEntryId!.Value, Reference: new WalletRecordReference("ReservationCashbackEntitlement", g.Id))))
            .Concat(decisions.Where(d => d.RestoreWalletEntryId.HasValue && resolutions.Any(r => r.Id == d.CancellationFinancialResolutionId && r.Mode == CancellationFinancialResolutionMode.ManualFundingV2))
                .Select(d => (Entry: d.RestoreWalletEntryId!.Value, Reference: new WalletRecordReference("CancellationSourceDisposition", d.Id))));
        foreach (var duplicate in linkedCredits.GroupBy(c => c.Entry).Where(g => g.Count() > 1))
            find("DuplicateLinkedWalletCredit", "One linked credit per grant/restoration", $"Entry {duplicate.Key}; {duplicate.Count()} references",
                duplicate.Select(c => c.Reference).Take(10).ToArray());
        if (legacy.Count != 0) Limit("LegacyV1RefundsHaveNoV2SourceBreakdown");
        if (reservations.Any(r => r.Status == ReservationStatus.Paid && !snapshots.Any(s => s.ReservationId == r.Id)))
            Limit("PaidReservationHasNoHistoricalFundingSnapshot");
    }
}

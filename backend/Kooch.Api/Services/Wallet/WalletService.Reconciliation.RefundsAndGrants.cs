using Kooch.Api.Entities;

namespace Kooch.Api.Services.Wallet;

public sealed partial class WalletService
{
    private static void CheckReconciliationRefunds(List<CancellationFinancialResolution> resolutions,
        List<CancellationSourceDisposition> decisions, List<CancellationCashRefundExecution> executions,
        HashSet<int> legacyReservationIds, Dictionary<int, ReservationFinancialSnapshot> snapshots,
        Dictionary<int, ReservationWalletFundingAllocation> sources, Dictionary<int, WalletLot> lots,
        Dictionary<int, WalletEntry> entries, Dictionary<int, Reservation> reservations,
        Action<string, string, int, string, string> fail, Action<string> limit)
    {
        var resolutionById = resolutions.ToDictionary(r => r.Id);
        var decisionsByResolution = decisions.ToLookup(d => d.CancellationFinancialResolutionId);
        var executionsByResolution = executions.ToLookup(e => e.CancellationFinancialResolutionId);
        var sourcesBySnapshot = sources.Values.ToLookup(s => s.ReservationFinancialSnapshotId);
        foreach (var d in decisions)
        {
            if (!resolutionById.TryGetValue(d.CancellationFinancialResolutionId, out var resolution))
                fail("RefundResolutionMissing", "CancellationSourceDisposition", d.Id, "Original resolution", "Missing");
            else if (resolution.Mode != CancellationFinancialResolutionMode.ManualFundingV2)
                limit("NonV2SourceDispositionsNotVerified");
        }
        var returnedBySource = new Dictionary<string, (decimal Original, decimal Returned, int DecisionId)>();
        foreach (var r in resolutions)
        {
            if (r.Mode != CancellationFinancialResolutionMode.ManualFundingV2)
            {
                limit("NonV2ResolutionsHaveNoV2SourceBreakdown");
                continue;
            }
            var snapshot = snapshots.GetValueOrDefault(r.ReservationFinancialSnapshotId);
            var reservation = reservations.GetValueOrDefault(r.ReservationId);
            if (snapshot is null || snapshot.ReservationId != r.ReservationId || snapshot.PropertyId != r.PropertyId ||
                snapshot.Currency != r.Currency || snapshot.GrossAmount != r.GrossPaidAmount || snapshot.PaymentId != r.PaymentId ||
                snapshot.PaymentItemId != r.PaymentItemId || reservation?.Status != ReservationStatus.Cancelled)
                fail("V2ResolutionProvenanceMismatch", "CancellationFinancialResolution", r.Id, "Original snapshot, currency and cancelled reservation", "Missing or conflicting resolution facts");
            var amounts = new[] { r.GuestRefundAmount, r.GuestWalletRestoreAmount, r.ForfeitedAmount, r.FinalPropertyShare, r.FinalKoochShare };
            if (!ReconciliationMoney(r.GrossPaidAmount) || amounts.Any(a => !CancellationFunding.IsMoney(a)) || amounts.Sum() != r.GrossPaidAmount)
                fail("V2ResolutionTotalsMismatch", "CancellationFinancialResolution", r.Id, ReconciliationNumber(r.GrossPaidAmount), ReconciliationNumber(amounts.Sum()));
            var rows = decisionsByResolution[r.Id].ToArray();
            if (rows.Sum(d => d.CashRefundAmount) != r.GuestRefundAmount || rows.Sum(d => d.WalletRestoreAmount) != r.GuestWalletRestoreAmount)
                fail("V2DispositionTotalsMismatch", "CancellationFinancialResolution", r.Id,
                    $"Cash {r.GuestRefundAmount}; restore {r.GuestWalletRestoreAmount}", $"Cash {rows.Sum(d => d.CashRefundAmount)}; restore {rows.Sum(d => d.WalletRestoreAmount)}");
            if (snapshot is not null)
            {
                var external = snapshot.GrossAmount - snapshot.WalletFundingAmount;
                var originals = sourcesBySnapshot[snapshot.Id].ToArray();
                if (rows.Length != originals.Length + (external > 0 ? 1 : 0) ||
                    originals.Any(a => rows.Count(d => d.ReservationWalletFundingAllocationId == a.Id) != 1) ||
                    external > 0 && rows.Count(d => d.ReservationWalletFundingAllocationId is null && d.PaymentId == snapshot.PaymentId && d.PaymentItemId == snapshot.PaymentItemId) != 1)
                    fail("V2SourceCoverageMismatch", "CancellationFinancialResolution", r.Id, "Exactly one disposition per original source", "Missing, duplicate or unrelated sources");
                foreach (var d in rows)
                {
                    var source = sources.GetValueOrDefault(d.ReservationWalletFundingAllocationId ?? 0);
                    var wallet = d.ReservationWalletFundingAllocationId.HasValue;
                    var validSource = wallet
                        ? source is not null && source.ReservationFinancialSnapshotId == snapshot.Id && d.PaymentId is null && d.PaymentItemId is null
                        : external > 0 && d.PaymentId == snapshot.PaymentId && d.PaymentItemId == snapshot.PaymentItemId;
                    if (!validSource)
                    {
                        fail("RefundSourceMismatch", "CancellationSourceDisposition", d.Id, "Original reservation funding source", "Missing or conflicting source reference");
                        continue;
                    }
                    var funded = wallet ? source!.Amount : external;
                    if (!CancellationFunding.IsMoney(d.CashRefundAmount) || !CancellationFunding.IsMoney(d.WalletRestoreAmount) ||
                        !CancellationFunding.IsMoney(d.NotReturnedAmount) || d.FundedAmount != funded ||
                        d.CashRefundAmount + d.WalletRestoreAmount + d.NotReturnedAmount != funded)
                        fail("RefundSourceAmountsMismatch", "CancellationSourceDisposition", d.Id, ReconciliationNumber(funded),
                            $"Funded {d.FundedAmount}; cash {d.CashRefundAmount}; restore {d.WalletRestoreAmount}; retained {d.NotReturnedAmount}");
                    var sourceKey = wallet ? $"wallet:{source!.Id}" : $"external:{snapshot.Id}:{snapshot.PaymentId}:{snapshot.PaymentItemId}";
                    var previous = returnedBySource.GetValueOrDefault(sourceKey);
                    returnedBySource[sourceKey] = (funded, previous.Returned + d.CashRefundAmount + d.WalletRestoreAmount, d.Id);
                    var lot = lots.GetValueOrDefault(source?.WalletLotId ?? 0);
                    if ((!wallet && d.WalletRestoreAmount != 0) || wallet && (lot is null || !lot.IsWithdrawable && d.CashRefundAmount != 0))
                        fail("InvalidRefundDestination", "CancellationSourceDisposition", d.Id, "Return actions permitted by the original source", "Unsupported cash/credit destination");
                    if (d.WalletRestoreAmount > 0)
                    {
                        var entry = entries.GetValueOrDefault(d.RestoreWalletEntryId ?? 0);
                        if (!wallet || entry is null || entry.Direction != WalletEntryDirection.Credit || entry.Amount != d.WalletRestoreAmount ||
                            entry.WalletAccountId != source!.WalletAccountId || entry.WalletLotId != source.WalletLotId)
                            fail("WalletRestorationMismatch", "CancellationSourceDisposition", d.Id,
                                $"Credit {d.WalletRestoreAmount} to original account {source?.WalletAccountId}/lot {source?.WalletLotId}", "Missing or conflicting linked credit");
                    }
                    else if (d.RestoreWalletEntryId.HasValue)
                        fail("UnexpectedWalletRestoration", "CancellationSourceDisposition", d.Id, "No linked credit for zero restoration", d.RestoreWalletEntryId.ToString()!);
                }
            }
            var cashExecutions = executionsByResolution[r.Id].ToArray();
            if (cashExecutions.Length > 1 || cashExecutions.Any(e => !ReconciliationMoney(e.Amount) || e.Amount != r.GuestRefundAmount || e.Currency != r.Currency))
                fail("V2CashExecutionMismatch", "CancellationFinancialResolution", r.Id,
                    $"At most one execution of {r.GuestRefundAmount} {r.Currency}", $"{cashExecutions.Length} executions; total {cashExecutions.Sum(e => e.Amount)}");
            // No execution is a legitimate pending cash entitlement, not an anomaly.
            if (legacyReservationIds.Contains(r.ReservationId))
                fail("MixedV1V2RefundHistory", "CancellationFinancialResolution", r.Id, "V2 execution without a legacy refund record", "Both formats present");
        }
        foreach (var total in returnedBySource.Values.Where(v => v.Returned > v.Original))
            fail("RefundExceedsOriginalFunding", "CancellationSourceDisposition", total.DecisionId, ReconciliationNumber(total.Original), ReconciliationNumber(total.Returned));
    }

    private static void CheckReconciliationGrants(int userId, string currency, List<WelcomeGiftGrant> gifts,
        List<ReservationCashbackEntitlement> cashbacks, Dictionary<int, WalletLot> lots,
        Dictionary<int, WalletAccount> accounts, Dictionary<int, WalletEntry> entries,
        Dictionary<int, Reservation> reservations, Action<string, string, int, string, string> fail)
    {
        bool CreditMatches(int ownerId, string expectedCurrency, int lotId, int entryId, decimal amount,
            DateTime? granted, int days, string reference)
        {
            var lot = lots.GetValueOrDefault(lotId);
            var account = accounts.GetValueOrDefault(lot?.WalletAccountId ?? 0);
            var entry = entries.GetValueOrDefault(entryId);
            return ownerId == userId && expectedCurrency == currency && account?.UserId == ownerId && account.Currency == expectedCurrency &&
                lot?.SourceType == WalletSourceType.PromotionalCredit && !lot.IsWithdrawable && lot.SourceReference == reference &&
                granted.HasValue && days > 0 && lot.ExpiresAtUtc.HasValue && (lot.ExpiresAtUtc.Value - granted.Value).TotalDays == days &&
                entry is not null && entry.WalletAccountId == account.Id && entry.WalletLotId == lotId &&
                entry.Direction == WalletEntryDirection.Credit && ReconciliationMoney(amount) && entry.Amount == amount;
        }
        foreach (var g in gifts)
        {
            if (!CreditMatches(g.UserId, "IRR", g.WalletLotId, g.WalletEntryId, g.AmountSnapshot,
                g.GrantedAtUtc, g.ValidityDaysSnapshot, $"welcome-gift:campaign:{g.CampaignId}") || lots.GetValueOrDefault(g.WalletLotId)?.ExpiresAtUtc != g.ExpiresAtUtc)
                fail("WelcomeGiftCreditMismatch", "WelcomeGiftGrant", g.Id,
                    $"Original promotional Credit {g.AmountSnapshot}; user {g.UserId}; campaign {g.CampaignId}", "Missing or inconsistent account/lot/entry/source/expiry");
        }
        foreach (var g in cashbacks)
        {
            var reservation = reservations.GetValueOrDefault(g.ReservationId);
            if (!Enum.IsDefined(g.Status) || g.UserId != userId || g.Currency != currency || reservation is null ||
                reservation.ClientId != g.UserId || reservation.PropertyId != g.PropertyId || reservation.Currency != g.Currency)
                fail("CashbackOwnershipMismatch", "ReservationCashbackEntitlement", g.Id, "Original reservation owner, property and currency", "Missing or conflicting identity/status");
            if (g.Status == CashbackEntitlementStatus.Granted)
            {
                if (!CreditMatches(g.UserId, g.Currency, g.GrantedWalletLotId ?? 0, g.GrantedWalletEntryId ?? 0, g.CashbackAmount,
                    g.GrantedAtUtc, g.ExpiryDaysSnapshot, $"cashback:entitlement:{g.Id}"))
                    fail("CashbackCreditMismatch", "ReservationCashbackEntitlement", g.Id,
                        $"Original promotional Credit {g.CashbackAmount}; entitlement {g.Id}", "Missing or inconsistent account/lot/entry/source/expiry");
            }
            else if (g.GrantedWalletLotId.HasValue || g.GrantedWalletEntryId.HasValue || g.GrantedAtUtc.HasValue)
                fail("UnexpectedCashbackGrant", "ReservationCashbackEntitlement", g.Id, "No grant links for Pending/Voided entitlement", "Grant linkage present");
            // Do not re-evaluate current policy, reservation amounts or expiry eligibility.
        }
    }
}

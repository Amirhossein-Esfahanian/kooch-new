using System.Globalization;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;

namespace Kooch.Api.Services.Wallet;

public sealed partial class WalletService
{
    private static string ReconciliationNumber(decimal value) => value.ToString("G29", CultureInfo.InvariantCulture);
    private static bool ReconciliationMoney(decimal value) => value > 0 && CancellationFunding.IsMoney(value);
    private delegate void ReconciliationFinding(string code, string expected, string actual, params WalletRecordReference[] records);

    private static void CheckReconciliationRecords(int accountId, List<ReconciliationLot> lots, List<ReconciliationHold> holds,
        List<ReconciliationWithdrawal> withdrawals, List<ReconciliationAllocation> holdAllocations,
        List<ReconciliationAllocation> withdrawalAllocations, List<ReconciliationEntry> entries,
        List<string> truncated, ReconciliationFinding find)
    {
        void Deleted(string type, int id, bool deleted)
        {
            if (deleted) find("DeletedFinancialRecord", "Undeleted financial record", "Deleted", new WalletRecordReference(type, id));
        }
        foreach (var lot in lots)
        {
            Deleted("WalletLot", lot.Id, lot.Deleted);
            if (!Enum.IsDefined(lot.Source) || lot.Withdrawable != (lot.Source == WalletSourceType.CashReceived))
                find("InvalidLotSource", "Server-defined source/withdrawability", $"{lot.Source}/{lot.Withdrawable}", new WalletRecordReference("WalletLot", lot.Id));
        }
        foreach (var entry in entries)
        {
            Deleted("WalletEntry", entry.Id, entry.Deleted);
            if (!ReconciliationMoney(entry.Amount))
                find("InvalidLedgerAmount", "Positive decimal(18,2)", ReconciliationNumber(entry.Amount), new WalletRecordReference("WalletEntry", entry.Id));
            if (!Enum.IsDefined(entry.Direction))
                find("InvalidLedgerDirection", "Credit or Debit", ((int)entry.Direction).ToString(CultureInfo.InvariantCulture), new WalletRecordReference("WalletEntry", entry.Id));
            if (entry.AccountId != accountId || entry.LotAccountId != entry.AccountId)
                find("LedgerOwnershipMismatch", "Entry and lot in selected account", $"Entry account {entry.AccountId}; lot account {entry.LotAccountId}",
                    new WalletRecordReference("WalletEntry", entry.Id), new WalletRecordReference("WalletLot", entry.LotId));
        }

        void Allocations(List<ReconciliationAllocation> allocations, bool withdrawal)
        {
            var type = withdrawal ? "WalletWithdrawalAllocation" : "WalletHoldAllocation";
            foreach (var allocation in allocations)
            {
                Deleted(type, allocation.Id, allocation.Deleted);
                if (!ReconciliationMoney(allocation.Amount))
                    find("InvalidAllocationAmount", "Positive decimal(18,2)", ReconciliationNumber(allocation.Amount), new WalletRecordReference(type, allocation.Id));
                if (allocation.AccountId != accountId || allocation.ParentAccountId != allocation.AccountId || allocation.LotAccountId != allocation.AccountId)
                    find("AllocationOwnershipMismatch", "Existing parent and lot in selected account",
                        $"Allocation {allocation.AccountId}; parent {allocation.ParentAccountId}; lot {allocation.LotAccountId}", new WalletRecordReference(type, allocation.Id), new WalletRecordReference("WalletLot", allocation.LotId));
                if (withdrawal && allocation.Withdrawable != true)
                    find("WithdrawalFromNonWithdrawableLot", "Withdrawable source", allocation.Withdrawable?.ToString() ?? "Missing lot", new WalletRecordReference(type, allocation.Id));
            }
            foreach (var duplicate in allocations.GroupBy(a => (a.ParentId, a.LotId)).Where(g => g.Count() > 1))
                find("DuplicateLotAllocation", "One allocation per parent/lot", duplicate.Count().ToString(CultureInfo.InvariantCulture),
                    duplicate.Select(a => new WalletRecordReference(type, a.Id)).ToArray());
        }
        Allocations(holdAllocations, false);
        Allocations(withdrawalAllocations, true);
        foreach (var hold in holds)
        {
            Deleted("WalletHold", hold.Id, hold.Deleted);
            if (!ReconciliationMoney(hold.Amount))
                find("InvalidHoldAmount", "Positive decimal(18,2)", ReconciliationNumber(hold.Amount), new WalletRecordReference("WalletHold", hold.Id));
            var validState = hold.Status switch
            {
                WalletHoldStatus.Active => hold.Consumed is null && hold.Released is null && hold.Expired is null,
                WalletHoldStatus.Consumed => hold.Consumed.HasValue && hold.Consumed < hold.Expiry && hold.Released is null && hold.Expired is null,
                WalletHoldStatus.Released => hold.Released.HasValue && hold.Released < hold.Expiry && hold.Consumed is null && hold.Expired is null,
                WalletHoldStatus.Expired => hold.Expired.HasValue && hold.Expired >= hold.Expiry && hold.Consumed is null && hold.Released is null,
                _ => false
            };
            if (!validState) find("InvalidHoldLifecycle", "Consistent status/timestamps", hold.Status.ToString(), new WalletRecordReference("WalletHold", hold.Id));
            if (!truncated.Contains("HoldAllocations"))
            {
                var allocations = holdAllocations.Where(a => a.ParentId == hold.Id).ToArray();
                if (allocations.Length == 0 || allocations.Sum(a => a.Amount) != hold.Amount)
                    find("HoldAllocationMismatch", ReconciliationNumber(hold.Amount), ReconciliationNumber(allocations.Sum(a => a.Amount)), new WalletRecordReference("WalletHold", hold.Id));
            }
        }
        foreach (var withdrawal in withdrawals)
        {
            Deleted("WalletWithdrawalRequest", withdrawal.Id, withdrawal.Deleted);
            if (!Enum.IsDefined(withdrawal.Status) || !ReconciliationMoney(withdrawal.Amount))
                find("InvalidWithdrawal", "Valid status and positive decimal(18,2)", $"{withdrawal.Status}/{ReconciliationNumber(withdrawal.Amount)}", new WalletRecordReference("WalletWithdrawalRequest", withdrawal.Id));
            if (withdrawal.Status == WalletWithdrawalStatus.Paid &&
                (withdrawal.PaidAt is null || withdrawal.PaidBy is null or <= 0 || withdrawal.Method is null ||
                 !Enum.IsDefined(withdrawal.Method.Value) || string.IsNullOrWhiteSpace(withdrawal.Reference)))
                find("IncompleteWithdrawalPayout", "Recorded payout facts", "Missing or invalid payout metadata", new WalletRecordReference("WalletWithdrawalRequest", withdrawal.Id));
            if (!truncated.Contains("WithdrawalAllocations"))
            {
                var allocations = withdrawalAllocations.Where(a => a.ParentId == withdrawal.Id).ToArray();
                if (allocations.Length == 0 || allocations.Sum(a => a.Amount) != withdrawal.Amount)
                    find("WithdrawalAllocationMismatch", ReconciliationNumber(withdrawal.Amount), ReconciliationNumber(allocations.Sum(a => a.Amount)), new WalletRecordReference("WalletWithdrawalRequest", withdrawal.Id));
                if (!truncated.Contains("LedgerEntries"))
                    foreach (var allocation in allocations)
                    {
                        var debits = entries.Where(e => e.WithdrawalAllocationId == allocation.Id).ToArray();
                        if (withdrawal.Status == WalletWithdrawalStatus.Paid ? debits.Length != 1 : debits.Length != 0)
                            find("WithdrawalDebitCountMismatch", withdrawal.Status == WalletWithdrawalStatus.Paid ? "1" : "0",
                                debits.Length.ToString(CultureInfo.InvariantCulture), new WalletRecordReference("WalletWithdrawalAllocation", allocation.Id));
                    }
            }
        }
        foreach (var entry in entries.Where(e => e.WithdrawalAllocationId.HasValue))
        {
            var allocation = withdrawalAllocations.SingleOrDefault(a => a.Id == entry.WithdrawalAllocationId);
            if (allocation is null)
            {
                if (!truncated.Contains("WithdrawalAllocations"))
                    find("UnresolvedWithdrawalDebit", "Allocation in selected wallet", "Missing or outside selected wallet", new WalletRecordReference("WalletEntry", entry.Id));
            }
            else if (entry.Direction != WalletEntryDirection.Debit || entry.Amount != allocation.Amount ||
                     entry.AccountId != allocation.AccountId || entry.LotId != allocation.LotId)
                find("WithdrawalDebitMismatch", $"Debit {ReconciliationNumber(allocation.Amount)} to original account/lot",
                    $"{entry.Direction} {ReconciliationNumber(entry.Amount)}; account {entry.AccountId}; lot {entry.LotId}",
                    new WalletRecordReference("WalletEntry", entry.Id), new WalletRecordReference("WalletWithdrawalAllocation", allocation.Id));
        }
    }

    private static IReadOnlyList<WalletReconciliationLot> CheckReconciliationBalances(int accountId, DateTime now,
        List<ReconciliationLot> lots, List<ReconciliationHold> holds, List<ReconciliationWithdrawal> withdrawals,
        List<ReconciliationAllocation> holdAllocations, List<ReconciliationAllocation> withdrawalAllocations,
        List<ReconciliationLedgerGroup> groups, List<string> truncated, ReconciliationFinding find)
    {
        var activeHolds = holds.Where(h => h.Status == WalletHoldStatus.Active && h.Expiry > now).Select(h => h.Id).ToHashSet();
        var activeWithdrawals = withdrawals.Where(w => w.Status is WalletWithdrawalStatus.Pending or WalletWithdrawalStatus.Approved).Select(w => w.Id).ToHashSet();
        var completeReservations = !truncated.Any(set => set is "Holds" or "Withdrawals" or "HoldAllocations" or "WithdrawalAllocations");
        return lots.Select(lot =>
        {
            var ledger = groups.Where(g => g.AccountId == accountId && g.LotId == lot.Id).ToArray();
            decimal? raw = truncated.Contains("LedgerGroups") || ledger.Any(g => g.UnknownDirections != 0) ? null : ledger.Sum(g => g.Raw);
            var held = holdAllocations.Where(a => a.AccountId == accountId && a.LotId == lot.Id && activeHolds.Contains(a.ParentId)).Sum(a => a.Amount);
            var reserved = withdrawalAllocations.Where(a => a.AccountId == accountId && a.LotId == lot.Id && activeWithdrawals.Contains(a.ParentId)).Sum(a => a.Amount);
            if (raw < 0) find("NegativeRawLotBalance", ">= 0", ReconciliationNumber(raw.Value), new WalletRecordReference("WalletLot", lot.Id));
            if (completeReservations && raw.HasValue && held + reserved > 0 && held + reserved > raw.Value)
                find("ReservedAmountExceedsRawBalance", ReconciliationNumber(raw.Value), ReconciliationNumber(held + reserved), new WalletRecordReference("WalletLot", lot.Id));
            return new WalletReconciliationLot(lot.Id, raw, held, reserved, lot.Expiry.HasValue && lot.Expiry <= now);
        }).ToArray();
    }
}

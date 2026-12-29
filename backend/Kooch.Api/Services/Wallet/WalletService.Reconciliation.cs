using System.Data;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services.Wallet;

public sealed partial class WalletService
{
    /// <summary>
    /// Persisted facts only, for one explicitly selected wallet. The caller must authorize
    /// access to the selected user (as with the existing Admin wallet reads).
    /// Does not expire holds, recognize payments, repair records, or save tracked changes.
    /// </summary>
    public async Task<WalletReconciliationResponse> ReconcileAsync(int userId, string currency,
        WalletReconciliationOptions? options = null, CancellationToken cancellationToken = default)
    {
        currency = NormalizeCurrency(currency);
        options ??= new();
        if (userId <= 0 || options.MaxRowsPerSet is < 1 or > 5000 || options.MaxFindings is < 1 or > 1000)
            throw new ArgumentException("Wallet reconciliation scope or limits are invalid.");
        if (!context.Database.IsSqlServer() && context.Database.ProviderName != "Microsoft.EntityFrameworkCore.Sqlite")
            throw new InvalidOperationException("Wallet reconciliation requires a supported relational read snapshot.");
        if (context.Database.CurrentTransaction is not null || System.Transactions.Transaction.Current is not null)
            throw new InvalidOperationException("Wallet reconciliation owns its read-only Serializable transaction.");

        // Serializable also works when SQL Server snapshot isolation has not been enabled.
        // No WalletAccountLock/UPDLOCK is used; bounded shared reads may briefly block writers.
        await using var transaction = await context.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        var now = timeProvider.GetUtcNow().UtcDateTime;
        var findings = new List<WalletReconciliationFinding>();
        var truncated = new List<string>();
        var limitations = new List<string>();
        var findingCount = 0;
        var balancesInterpretable = true;
        void Find(string code, string expected, string actual, params WalletRecordReference[] records)
        {
            findingCount++;
            if (findings.Count < options.MaxFindings)
                findings.Add(new(code, WalletFindingSeverity.Error, WalletFindingCertainty.Confirmed, records, expected, actual));
        }
        async Task<List<T>> Read<T>(IQueryable<T> query, string set)
        {
            return await ReadReconciliationSetAsync(query, set, options, truncated, cancellationToken);
        }
        WalletReconciliationResponse Result(int? accountId, decimal? raw, IReadOnlyList<WalletReconciliationLot> lots)
        {
            var complete = truncated.Count == 0 && limitations.Count == 0 && findingCount <= options.MaxFindings && balancesInterpretable;
            return new(userId, currency, accountId, now,
                !complete ? WalletReconciliationOutcome.Incomplete : findingCount > 0
                    ? WalletReconciliationOutcome.Findings : WalletReconciliationOutcome.NoFindingsInCoveredScope,
                raw, lots, findings, findingCount,
                new(complete, "Serializable", options.MaxRowsPerSet, findingCount > options.MaxFindings, truncated,
                    ["RawBalances", "LedgerValidity", "AccountAndLotOwnership", "HoldAllocations", "WithdrawalAllocations",
                     "ActiveReservations", "PaidWithdrawalDebits", "ReservationFunding", "ConsumedFundingProvenance",
                     "V2Refunds", "WalletRestoration", "WelcomeGiftCredits", "CashbackCredits"],
                    ["InitialCreditProvenance", "PerHoldDebitAttribution", "LegacyV1RefundSemantics",
                     "ReservationsWithoutFinancialSnapshot", "ExternalPayoutVerification"])
                { Limitations = limitations });
        }

        if (!await context.Users.IgnoreQueryFilters().AsNoTracking().AnyAsync(u => u.Id == userId, cancellationToken))
            throw new KeyNotFoundException("Wallet owner was not found.");
        var accounts = await context.WalletAccounts.IgnoreQueryFilters().AsNoTracking()
            .Where(a => a.UserId == userId && a.Currency.Trim().ToUpper() == currency)
            .OrderBy(a => a.Id).Select(a => new { a.Id, a.Currency, a.IsDeleted, a.DeletedAtUtc })
            .Take(2).ToListAsync(cancellationToken);
        if (accounts.Count == 0)
        {
            await CheckReconciliationFundingAsync(userId, currency, null, options, truncated, limitations, Find, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return Result(null, 0, []);
        }
        if (accounts.Count != 1)
        {
            Find("AmbiguousWalletAccount", "One account per user/currency", accounts.Count.ToString(),
                accounts.Select(a => new WalletRecordReference("WalletAccount", a.Id)).ToArray());
            truncated.Add("AmbiguousAccountScope");
            await transaction.CommitAsync(cancellationToken);
            return Result(null, null, []);
        }
        var account = accounts[0];
        var accountId = account.Id;
        if (account.Currency != currency)
            Find("NonCanonicalCurrency", currency, account.Currency, new WalletRecordReference("WalletAccount", accountId));
        if (account.IsDeleted || account.DeletedAtUtc.HasValue)
            Find("DeletedFinancialRecord", "Undeleted account", "Deleted", new WalletRecordReference("WalletAccount", accountId));

        var allLots = context.WalletLots.IgnoreQueryFilters().AsNoTracking();
        var allHolds = context.WalletHolds.IgnoreQueryFilters().AsNoTracking();
        var allWithdrawals = context.WalletWithdrawalRequests.IgnoreQueryFilters().AsNoTracking();
        var lotIds = allLots.Where(l => l.WalletAccountId == accountId).Select(l => l.Id);
        var holdIds = allHolds.Where(h => h.WalletAccountId == accountId).Select(h => h.Id);
        var withdrawalIds = allWithdrawals.Where(w => w.WalletAccountId == accountId).Select(w => w.Id);
        // Include incoming/outgoing inconsistent references, not just rows whose declared
        // account is correct. Scalar lookups retain orphan rows instead of inner-joining them away.
        var holdAllocationsQuery = context.WalletHoldAllocations.IgnoreQueryFilters().AsNoTracking()
            .Where(a => a.WalletAccountId == accountId || lotIds.Contains(a.WalletLotId) || holdIds.Contains(a.WalletHoldId));
        var withdrawalAllocationsQuery = context.WalletWithdrawalAllocations.IgnoreQueryFilters().AsNoTracking()
            .Where(a => a.WalletAccountId == accountId || lotIds.Contains(a.WalletLotId) || withdrawalIds.Contains(a.WalletWithdrawalRequestId));
        var entriesQuery = context.WalletEntries.IgnoreQueryFilters().AsNoTracking()
            .Where(e => e.WalletAccountId == accountId || lotIds.Contains(e.WalletLotId) ||
                e.WalletWithdrawalAllocationId.HasValue && withdrawalAllocationsQuery.Select(a => a.Id).Contains(e.WalletWithdrawalAllocationId.Value));

        var lots = await Read(allLots.Where(l => l.WalletAccountId == accountId).OrderBy(l => l.Id)
            .Select(l => new ReconciliationLot(l.Id, l.SourceType, l.IsWithdrawable, l.ExpiresAtUtc,
                l.IsDeleted || l.DeletedAtUtc.HasValue)), "Lots");
        var holds = await Read(allHolds.Where(h => h.WalletAccountId == accountId).OrderBy(h => h.Id)
            .Select(h => new ReconciliationHold(h.Id, h.Amount, h.Status, h.ExpiresAtUtc, h.ConsumedAtUtc,
                h.ReleasedAtUtc, h.ExpiredAtUtc, h.IsDeleted || h.DeletedAtUtc.HasValue)), "Holds");
        var withdrawals = await Read(allWithdrawals.Where(w => w.WalletAccountId == accountId).OrderBy(w => w.Id)
            .Select(w => new ReconciliationWithdrawal(w.Id, w.Amount, w.Status, w.PaidAtUtc, w.PaidByUserId,
                w.PayoutMethod, w.PayoutReferenceNumber, w.IsDeleted || w.DeletedAtUtc.HasValue)), "Withdrawals");
        var holdAllocations = await Read(holdAllocationsQuery.OrderBy(a => a.Id).Select(a => new ReconciliationAllocation(
            a.Id, a.WalletAccountId, a.WalletLotId, a.WalletHoldId, a.Amount,
            allHolds.Where(h => h.Id == a.WalletHoldId).Select(h => (int?)h.WalletAccountId).FirstOrDefault(),
            allLots.Where(l => l.Id == a.WalletLotId).Select(l => (int?)l.WalletAccountId).FirstOrDefault(),
            allLots.Where(l => l.Id == a.WalletLotId).Select(l => (bool?)l.IsWithdrawable).FirstOrDefault(),
            a.IsDeleted || a.DeletedAtUtc.HasValue)), "HoldAllocations");
        var withdrawalAllocations = await Read(withdrawalAllocationsQuery.OrderBy(a => a.Id).Select(a => new ReconciliationAllocation(
            a.Id, a.WalletAccountId, a.WalletLotId, a.WalletWithdrawalRequestId, a.Amount,
            allWithdrawals.Where(w => w.Id == a.WalletWithdrawalRequestId).Select(w => (int?)w.WalletAccountId).FirstOrDefault(),
            allLots.Where(l => l.Id == a.WalletLotId).Select(l => (int?)l.WalletAccountId).FirstOrDefault(),
            allLots.Where(l => l.Id == a.WalletLotId).Select(l => (bool?)l.IsWithdrawable).FirstOrDefault(),
            a.IsDeleted || a.DeletedAtUtc.HasValue)), "WithdrawalAllocations");
        var entries = await Read(entriesQuery.OrderBy(e => e.Id).Select(e => new ReconciliationEntry(
            e.Id, e.WalletAccountId, e.WalletLotId, e.Direction, e.Amount, e.WalletWithdrawalAllocationId,
            allLots.Where(l => l.Id == e.WalletLotId).Select(l => (int?)l.WalletAccountId).FirstOrDefault(),
            e.IsDeleted || e.DeletedAtUtc.HasValue)), "LedgerEntries");
        // Raw historical amounts, including expired lots; no Max(0), expiry filter or
        // subtraction of pending reservations. Invalid directions make totals unknown.
        var groups = await Read(entriesQuery.GroupBy(e => new { e.WalletAccountId, e.WalletLotId })
            .OrderBy(g => g.Key.WalletAccountId).ThenBy(g => g.Key.WalletLotId)
            .Select(g => new ReconciliationLedgerGroup(g.Key.WalletAccountId, g.Key.WalletLotId,
                g.Sum(e => e.Direction == WalletEntryDirection.Credit ? e.Amount :
                    e.Direction == WalletEntryDirection.Debit ? -e.Amount : 0),
                g.Count(e => e.Direction != WalletEntryDirection.Credit && e.Direction != WalletEntryDirection.Debit))), "LedgerGroups");

        CheckReconciliationRecords(accountId, lots, holds, withdrawals, holdAllocations, withdrawalAllocations, entries,
            truncated, Find);
        balancesInterpretable = groups.All(g => g.UnknownDirections == 0) && !truncated.Contains("LedgerGroups");
        decimal? rawAccount = balancesInterpretable ? groups.Where(g => g.AccountId == accountId).Sum(g => g.Raw) : null;
        if (rawAccount < 0) Find("NegativeRawAccountBalance", ">= 0", ReconciliationNumber(rawAccount.Value), new WalletRecordReference("WalletAccount", accountId));
        var lotBalances = CheckReconciliationBalances(accountId, now, lots, holds, withdrawals, holdAllocations,
            withdrawalAllocations, groups, truncated, Find);
        await CheckReconciliationFundingAsync(userId, currency, accountId, options, truncated, limitations, Find, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Result(accountId, rawAccount, lotBalances);
    }

    private static async Task<List<T>> ReadReconciliationSetAsync<T>(IQueryable<T> query, string set,
        WalletReconciliationOptions options, List<string> truncated, CancellationToken ct)
    {
        var rows = await query.Take(options.MaxRowsPerSet + 1).ToListAsync(ct);
        if (rows.Count > options.MaxRowsPerSet) { truncated.Add(set); rows.RemoveAt(rows.Count - 1); }
        return rows;
    }

    private sealed record ReconciliationLot(int Id, WalletSourceType Source, bool Withdrawable, DateTime? Expiry, bool Deleted);
    private sealed record ReconciliationHold(int Id, decimal Amount, WalletHoldStatus Status, DateTime Expiry,
        DateTime? Consumed, DateTime? Released, DateTime? Expired, bool Deleted);
    private sealed record ReconciliationWithdrawal(int Id, decimal Amount, WalletWithdrawalStatus Status, DateTime? PaidAt,
        int? PaidBy, SettlementPaymentMethod? Method, string? Reference, bool Deleted);
    private sealed record ReconciliationAllocation(int Id, int AccountId, int LotId, int ParentId, decimal Amount,
        int? ParentAccountId, int? LotAccountId, bool? Withdrawable, bool Deleted);
    private sealed record ReconciliationEntry(int Id, int AccountId, int LotId, WalletEntryDirection Direction,
        decimal Amount, int? WithdrawalAllocationId, int? LotAccountId, bool Deleted);
    private sealed record ReconciliationLedgerGroup(int AccountId, int LotId, decimal Raw, int UnknownDirections);
}

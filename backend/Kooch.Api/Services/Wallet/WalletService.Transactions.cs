using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services.Wallet;

public sealed partial class WalletService
{
    public async Task<PagedResult<WalletTransactionResponse>> ListTransactionsAsync(
        int userId, string currency = "IRR", int page = 1, int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        currency = NormalizeCurrency(currency);
        if (userId <= 0 || page < 1 || pageSize is < 1 or > 100)
            throw new ArgumentException("Wallet transaction query is out of range.");

        var query = context.WalletEntries.AsNoTracking()
            .Where(entry => entry.WalletAccount.UserId == userId &&
                entry.WalletAccount.Currency == currency);
        var totalCount = await query.CountAsync(cancellationToken);
        var pageQuery = query.OrderByDescending(entry => entry.CreatedAtUtc)
            .ThenByDescending(entry => entry.Id)
            .Skip((page - 1) * pageSize).Take(pageSize);
        // Left join: unavailable lot metadata must not remove historical ledger rows.
        var rows = await (from entry in pageQuery
            join lot in context.WalletLots.AsNoTracking() on entry.WalletLotId equals lot.Id into lots
            from lot in lots.DefaultIfEmpty()
            orderby entry.CreatedAtUtc descending, entry.Id descending
            select new TransactionEntry(entry.Id, entry.WalletAccountId, entry.WalletLotId,
                entry.WalletWithdrawalAllocationId, entry.Amount, entry.Direction, entry.WalletAccount.Currency,
                entry.CreatedAtUtc, lot == null ? null : lot.WalletAccountId,
                lot == null ? null : lot.SourceType, lot == null ? null : lot.IsWithdrawable,
                lot == null ? null : lot.ExpiresAtUtc))
            .ToListAsync(cancellationToken);
        var items = await AddTransactionContextAsync(rows, userId, currency, cancellationToken);

        return new PagedResult<WalletTransactionResponse>
        {
            Items = items, TotalCount = totalCount, Page = page, PageSize = pageSize,
            TotalPages = totalCount == 0 ? 0 : (int)Math.Ceiling(totalCount / (double)pageSize)
        };
    }

    private sealed record TransactionEntry(int Id, int AccountId, int LotId, int? WithdrawalAllocationId,
        decimal Amount, WalletEntryDirection Direction, string Currency, DateTime CreatedAtUtc,
        int? CreditAccountId, WalletSourceType? Source, bool? IsWithdrawable, DateTime? ExpiresAtUtc);

    private async Task<List<WalletTransactionResponse>> AddTransactionContextAsync(List<TransactionEntry> rows,
        int userId, string currency, CancellationToken ct)
    {
        if (rows.Count == 0) return [];
        var entries = rows.ToDictionary(e => e.Id);
        var candidates = new Dictionary<int, List<WalletTransactionContext?>>();
        var ambiguous = new HashSet<int>();
        void Add(int entryId, WalletTransactionContext? value)
        {
            if (!candidates.TryGetValue(entryId, out var values)) candidates[entryId] = values = [];
            values.Add(value);
        }

        var withdrawalIds = rows.Where(e => e.WithdrawalAllocationId.HasValue)
            .Select(e => e.WithdrawalAllocationId!.Value).Distinct().ToArray();
        if (withdrawalIds.Length > 0)
        {
            var withdrawals = await context.WalletWithdrawalAllocations.AsNoTracking()
                .Where(a => withdrawalIds.Contains(a.Id))
                .Select(a => new { a.Id, a.WalletAccountId, a.WalletLotId, a.Amount, a.WalletWithdrawalRequestId,
                    RequestAccountId = a.WalletWithdrawalRequest.WalletAccountId,
                    a.WalletWithdrawalRequest.Status, a.WalletWithdrawalRequest.PayoutReferenceNumber })
                .ToDictionaryAsync(a => a.Id, ct);
            foreach (var e in rows.Where(e => e.WithdrawalAllocationId.HasValue))
            {
                var a = withdrawals.GetValueOrDefault(e.WithdrawalAllocationId!.Value);
                var valid = a is not null && e.Direction == WalletEntryDirection.Debit && a.Amount == e.Amount &&
                    a.WalletAccountId == e.AccountId && a.RequestAccountId == e.AccountId && a.WalletLotId == e.LotId &&
                    a.Status == WalletWithdrawalStatus.Paid;
                Add(e.Id, valid ? new(WalletTransactionType.Withdrawal, WalletTransactionContextStatus.Linked,
                    WithdrawalRequestId: a!.WalletWithdrawalRequestId, WithdrawalReference: a.PayoutReferenceNumber) : null);
            }
        }

        var creditIds = rows.Where(e => e.Direction == WalletEntryDirection.Credit).Select(e => e.Id).ToArray();
        if (creditIds.Length > 0)
        {
            // Unique entry indexes bound each reward projection to the current page (at most 100).
            // National identity snapshots, campaign/admin notes and SourceReference are not selected.
            var gifts = await context.WelcomeGiftGrants.AsNoTracking().Where(g => creditIds.Contains(g.WalletEntryId))
                .Select(g => new { g.WalletEntryId, g.UserId, g.WalletLotId, g.AmountSnapshot, g.GrantedAtUtc })
                .ToListAsync(ct);
            foreach (var g in gifts)
            {
                var e = entries[g.WalletEntryId];
                var valid = currency == "IRR" && g.UserId == userId && g.WalletLotId == e.LotId && e.CreditAccountId == e.AccountId &&
                    e.Source == WalletSourceType.PromotionalCredit && e.IsWithdrawable == false && g.AmountSnapshot == e.Amount;
                Add(e.Id, valid ? new(WalletTransactionType.WelcomeGift, WalletTransactionContextStatus.Linked,
                    RewardGrantedAtUtc: g.GrantedAtUtc) : null);
            }

            var cashbacks = await context.ReservationCashbackEntitlements.AsNoTracking()
                .Where(g => g.GrantedWalletEntryId.HasValue && creditIds.Contains(g.GrantedWalletEntryId.Value))
                .Select(g => new { EntryId = g.GrantedWalletEntryId!.Value, g.UserId, g.Currency, g.Status,
                    g.GrantedWalletLotId, g.CashbackAmount, g.GrantedAtUtc,
                    ReservationUserId = g.Reservation.ClientId, ReservationCurrency = g.Reservation.Currency,
                    g.Reservation.ReservationNumber })
                .ToListAsync(ct);
            foreach (var g in cashbacks)
            {
                var e = entries[g.EntryId];
                var valid = g.UserId == userId && g.Currency == currency && g.ReservationUserId == userId &&
                    g.ReservationCurrency == currency && g.Status == CashbackEntitlementStatus.Granted && g.GrantedAtUtc.HasValue &&
                    g.GrantedWalletLotId == e.LotId && e.CreditAccountId == e.AccountId &&
                    e.Source == WalletSourceType.PromotionalCredit && e.IsWithdrawable == false && g.CashbackAmount == e.Amount;
                Add(e.Id, valid ? new(WalletTransactionType.Cashback, WalletTransactionContextStatus.Linked,
                    ReservationNumber: g.ReservationNumber, RewardGrantedAtUtc: g.GrantedAtUtc) : null);
            }

            // A restore entry is not uniquely constrained to one disposition. Aggregate first,
            // then load only unique links; an arbitrarily large corrupt group cannot enlarge the response.
            var restoreGroups = await context.CancellationSourceDispositions.AsNoTracking()
                .Where(d => d.RestoreWalletEntryId.HasValue && creditIds.Contains(d.RestoreWalletEntryId.Value))
                .GroupBy(d => d.RestoreWalletEntryId!.Value)
                .Select(g => new { EntryId = g.Key, Count = g.Count(), DispositionId = g.Min(d => d.Id) })
                .ToListAsync(ct);
            foreach (var group in restoreGroups.Where(g => g.Count > 1)) ambiguous.Add(group.EntryId);
            var restoreIds = restoreGroups.Where(g => g.Count == 1).Select(g => g.DispositionId).ToArray();
            if (restoreIds.Length > 0)
            {
                var restores = await (from d in context.CancellationSourceDispositions.AsNoTracking()
                    where restoreIds.Contains(d.Id)
                    join source in context.ReservationWalletFundingAllocations.AsNoTracking()
                        on d.ReservationWalletFundingAllocationId equals (int?)source.Id
                    join reservation in context.Reservations.AsNoTracking() on d.Resolution.ReservationId equals reservation.Id
                    select new { EntryId = d.RestoreWalletEntryId!.Value, d.WalletRestoreAmount,
                        d.Resolution.Currency, d.Resolution.Mode, d.Resolution.ReservationId,
                        source.WalletAccountId, source.WalletLotId,
                        SourceReservationId = source.ReservationFinancialSnapshot.ReservationId,
                        ReservationUserId = reservation.ClientId, ReservationCurrency = reservation.Currency,
                        reservation.ReservationNumber })
                    .ToDictionaryAsync(d => d.EntryId, ct);
                foreach (var group in restoreGroups.Where(g => g.Count == 1))
                {
                    var e = entries[group.EntryId];
                    var d = restores.GetValueOrDefault(e.Id);
                    var valid = d is not null && d.Mode == CancellationFinancialResolutionMode.ManualFundingV2 &&
                        d.Currency == currency && d.ReservationCurrency == currency && d.ReservationUserId == userId &&
                        d.SourceReservationId == d.ReservationId && d.WalletAccountId == e.AccountId && d.WalletLotId == e.LotId &&
                        e.CreditAccountId == e.AccountId && d.WalletRestoreAmount == e.Amount;
                    Add(e.Id, valid ? new(WalletTransactionType.WalletRestoration, WalletTransactionContextStatus.Linked,
                        ReservationNumber: d!.ReservationNumber) : null);
                }
            }
        }

        return rows.Select(e =>
        {
            WalletTransactionCreditContext? credit = e.CreditAccountId == e.AccountId && e.Source.HasValue && Enum.IsDefined(e.Source.Value)
                ? new(e.Source.Value, (e.Source == WalletSourceType.CashReceived && e.IsWithdrawable == true) ? WalletCreditClassification.Cash :
                    (e.Source == WalletSourceType.PromotionalCredit && e.IsWithdrawable == false) ? WalletCreditClassification.Promotional :
                    WalletCreditClassification.Unavailable, e.ExpiresAtUtc) : null;
            var values = candidates.GetValueOrDefault(e.Id);
            var status = ambiguous.Contains(e.Id) || values?.Count > 1 ? WalletTransactionContextStatus.Ambiguous :
                values?.Count == 1 ? WalletTransactionContextStatus.Inconsistent : WalletTransactionContextStatus.Unavailable;
            var operation = !ambiguous.Contains(e.Id) && values?.Count == 1 && values[0] is not null ? values[0]! :
                new WalletTransactionContext(e.Direction == WalletEntryDirection.Credit ? WalletTransactionType.Credit : WalletTransactionType.Debit, status);
            return new WalletTransactionResponse(e.Id, e.Amount, e.Direction, e.Currency, e.CreatedAtUtc, credit, operation);
        }).ToList();
    }
}

using System.Data;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Wallet;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services.Wallet;

public sealed partial class WalletService(KoochDbContext context, TimeProvider timeProvider)
{
    public Task<WalletBalanceResponse> GetBalanceAsync(int userId, string currency,
        CancellationToken cancellationToken = default) =>
        GetBalanceAtAsync(userId, NormalizeCurrency(currency), timeProvider.GetUtcNow().UtcDateTime, cancellationToken);

    private async Task<WalletBalanceResponse> GetBalanceAtAsync(int userId, string currency, DateTime now,
        CancellationToken cancellationToken)
    {
        // A single scoped projection and reference time keep all breakdown fields aligned.
        // Allocation callers retain the default unexpired-lots filter.
        var lots = await AvailableLots(userId, currency, now, includeExpired: true).ToListAsync(cancellationToken);
        decimal withdrawable = 0m, nonWithdrawable = 0m;
        decimal held = 0m, reserved = 0m, unexpired = 0m, expiredHeld = 0m, expiredReserved = 0m;
        foreach (var lot in lots)
        {
            held += lot.Held;
            reserved += lot.Reserved;
            if (lot.ExpiresAtUtc <= now)
            {
                expiredHeld += lot.Held;
                expiredReserved += lot.Reserved;
                continue;
            }
            unexpired += lot.Remaining;
            var available = Math.Max(0m, lot.Available);
            if (lot.IsWithdrawable) withdrawable += available;
            else nonWithdrawable += available;
        }
        return new(currency, withdrawable + nonWithdrawable, withdrawable, nonWithdrawable,
            held, reserved, unexpired, expiredHeld, expiredReserved);
    }

    public async Task<int> CreateCreditAsync(WalletCreditCommand command,
        CancellationToken cancellationToken = default)
    {
        var currency = NormalizeCurrency(command.Currency);
        if (command.Amount <= 0 || command.Amount > 9999999999999999.99m ||
            command.Amount != decimal.Round(command.Amount, 2))
            throw new ArgumentException("Wallet credit must be a positive decimal(18,2) amount.");
        var withdrawable = command.SourceType switch
        {
            WalletSourceType.CashReceived => true,
            WalletSourceType.PromotionalCredit => false,
            _ => throw new ArgumentException("Unsupported wallet funding source.")
        };
        if (command.ExpiresAtUtc is { } expiry &&
            (expiry.Kind != DateTimeKind.Utc || expiry <= timeProvider.GetUtcNow().UtcDateTime))
            throw new ArgumentException("New wallet funds must have a future UTC expiry or no expiry.");
        var reference = NormalizeMetadata(command.SourceReference, 200);
        var reason = NormalizeMetadata(command.Reason, 1000);
        if (context.Database.CurrentTransaction is not null || context.ChangeTracker.HasChanges())
            throw new InvalidOperationException("Wallet credit owns its transaction and requires no pending changes.");
        if (!context.Database.IsRelational())
            throw new InvalidOperationException("Wallet credit requires transactional relational storage.");

        await using var transaction = await context.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        WalletAccount? createdAccount = null;
        WalletLot? lot = null;
        WalletEntry? credit = null;
        try
        {
            if (!await context.Users.AnyAsync(user => user.Id == command.UserId, cancellationToken))
                throw new KeyNotFoundException("Wallet owner was not found.");

            var accounts = WalletAccountLock.Query(context, command.UserId, currency);
            var account = await accounts.SingleOrDefaultAsync(
                item => item.UserId == command.UserId && item.Currency == currency, cancellationToken);
            if (account is null)
            {
                account = createdAccount = new WalletAccount { UserId = command.UserId, Currency = currency };
                context.WalletAccounts.Add(account);
            }
            lot = new WalletLot
            {
                WalletAccount = account, SourceType = command.SourceType, IsWithdrawable = withdrawable,
                ExpiresAtUtc = command.ExpiresAtUtc, CreatedByUserId = command.CreatedByUserId,
                SourceReference = reference, Reason = reason
            };
            credit = new WalletEntry
            {
                WalletAccount = account, WalletLot = lot, Direction = WalletEntryDirection.Credit,
                Amount = command.Amount, CreatedByUserId = command.CreatedByUserId
            };
            context.WalletEntries.Add(credit);
            await context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return lot.Id;
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            if (credit is not null) context.Entry(credit).State = EntityState.Detached;
            if (lot is not null) context.Entry(lot).State = EntityState.Detached;
            if (createdAccount is not null) context.Entry(createdAccount).State = EntityState.Detached;
            throw;
        }
    }

    internal static string NormalizeCurrency(string currency)
    {
        var normalized = currency?.Trim().ToUpperInvariant();
        if (normalized is null || normalized.Length != 3 || normalized.Any(c => c is < 'A' or > 'Z'))
            throw new ArgumentException("Currency must be a three-letter code.");
        return normalized;
    }

    private static string? NormalizeMetadata(string? value, int maxLength)
    {
        var normalized = string.IsNullOrWhiteSpace(value) ? null : value.Trim();
        if (normalized?.Length > maxLength) throw new ArgumentException("Wallet source metadata is too long.");
        return normalized;
    }
}

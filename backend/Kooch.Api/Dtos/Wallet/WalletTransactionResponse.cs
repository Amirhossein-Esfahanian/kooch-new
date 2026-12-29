using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Wallet;

public sealed record WalletTransactionResponse(
    int Id,
    decimal Amount,
    WalletEntryDirection Direction,
    string Currency,
    DateTime CreatedAtUtc,
    WalletTransactionCreditContext? Credit = null,
    WalletTransactionContext? Context = null);

public enum WalletCreditClassification { Cash, Promotional, Unavailable }
public enum WalletTransactionType { Credit, Debit, Withdrawal, WelcomeGift, Cashback, WalletRestoration }
public enum WalletTransactionContextStatus { Linked, Unavailable, Ambiguous, Inconsistent }

// Lot provenance, not proof of the operation that created this particular ledger entry.
// Credit=null means unavailable; ExpiresAtUtc=null on a known Credit means no expiry.
public sealed record WalletTransactionCreditContext(
    WalletSourceType Source, WalletCreditClassification Classification, DateTime? ExpiresAtUtc);

// Credit/Debit with Unavailable status deliberately does not claim deposit, payment or refund.
// Missing reservation/reference/date values are never reconstructed from amount or free text.
public sealed record WalletTransactionContext(
    WalletTransactionType Type,
    WalletTransactionContextStatus Status,
    string? ReservationNumber = null,
    int? WithdrawalRequestId = null,
    string? WithdrawalReference = null,
    DateTime? RewardGrantedAtUtc = null);

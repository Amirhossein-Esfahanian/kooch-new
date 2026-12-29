namespace Kooch.Api.Dtos.Wallet;

// Balance = available withdrawable cash + available non-withdrawable credit.
// HeldBalance includes active, unexpired holds even when their source lots expired.
// ReservedBalance includes Pending/Approved withdrawals, independently of lot expiry.
// TotalUnexpiredBalance is credits minus debits on unexpired lots, before reservations.
// For consistent ledger data:
// TotalUnexpiredBalance = Balance + HeldBalance - ExpiredHeldBalance
//                        + ReservedBalance - ExpiredReservedBalance.
// Expired* fields are subsets, not additional balances. No currency conversion is applied.
public sealed record WalletBalanceResponse(
    string Currency,
    decimal Balance,
    decimal WithdrawableBalance,
    decimal NonWithdrawableBalance,
    decimal HeldBalance = 0m,
    decimal ReservedBalance = 0m,
    decimal TotalUnexpiredBalance = 0m,
    decimal ExpiredHeldBalance = 0m,
    decimal ExpiredReservedBalance = 0m);

public sealed record AdminWalletBalanceResponse(
    string Currency,
    decimal Balance,
    decimal WithdrawableBalance,
    decimal NonWithdrawableBalance,
    decimal HeldBalance,
    decimal ReservedBalance,
    decimal TotalUnexpiredBalance = 0m,
    decimal ExpiredHeldBalance = 0m,
    decimal ExpiredReservedBalance = 0m);

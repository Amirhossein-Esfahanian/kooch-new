using Kooch.Api.Data;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

// Read-only: allocations own their room share; do not also count their parent receipt.
internal static class ReservationPaymentBalance
{
    internal static async Task<decimal> PaidAsync(KoochDbContext db, int reservationId, CancellationToken ct)
    {
        var allocated = await db.PaymentItems.AsNoTracking().Where(item => item.ReservationId == reservationId &&
            item.Payment.Status == PaymentStatus.Successful && (item.Payment.Channel != PaymentChannel.Manual ||
                item.Payment.ManualDetails == null || item.Payment.ManualDetails.VerificationStatus == ManualPaymentVerificationStatus.Approved))
            .SumAsync(item => (decimal?)item.AllocatedAmount, ct) ?? 0;
        var direct = await db.Payments.AsNoTracking().Where(payment => payment.ReservationId == reservationId &&
            !payment.BookingSessionId.HasValue && payment.Status == PaymentStatus.Successful &&
            !payment.Items.Any(item => item.ReservationId == reservationId) && (payment.Channel != PaymentChannel.Manual ||
                payment.ManualDetails == null || payment.ManualDetails.VerificationStatus == ManualPaymentVerificationStatus.Approved))
            .SumAsync(payment => (decimal?)payment.Amount, ct) ?? 0;
        var wallet = await db.ReservationFinancialSnapshots.AsNoTracking().Where(row => row.ReservationId == reservationId)
            .SumAsync(row => (decimal?)row.WalletFundingAmount, ct) ?? 0;
        return allocated + direct + wallet;
    }
}

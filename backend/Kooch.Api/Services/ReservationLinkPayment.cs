using Kooch.Api.Data;
using Kooch.Api.Dtos.Payments;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;

namespace Kooch.Api.Services;

internal static class ReservationLinkPayment
{
    internal const string KeyPrefix = "reservation-link:";
    internal static bool IsAttempt(Payment payment) => payment.ReservationId.HasValue && !payment.BookingSessionId.HasValue &&
        payment.Channel == PaymentChannel.Online && payment.IdempotencyKey?.StartsWith(KeyPrefix, StringComparison.Ordinal) == true;

    internal static async Task<string?> CollectionBlockAsync(KoochDbContext db, int reservationId, CancellationToken ct)
    {
        if (await db.Payments.AnyAsync(payment => payment.Channel == PaymentChannel.Online &&
            (payment.BookingSessionId.HasValue &&
                (payment.Status == PaymentStatus.Pending || payment.ProviderConfirmedAtUtc.HasValue && !payment.AppliedAtUtc.HasValue) &&
                payment.Items.Any(item => item.ReservationId == reservationId) ||
             payment.ReservationId == reservationId && payment.IdempotencyKey != null &&
                payment.IdempotencyKey.StartsWith(KeyPrefix) && payment.ProviderConfirmedAtUtc.HasValue && !payment.AppliedAtUtc.HasValue), ct))
            return "یک پرداخت در جریان یا نیازمند پیگیری مالی وجود دارد؛ پیش از پرداخت دوباره، آن را تعیین تکلیف کنید.";
        if (await ManualPaymentReviewProtection.PendingReceipts(db).AnyAsync(payment => payment.ReservationId == reservationId, ct))
            return "رسید دستی این رزرو هنوز تعیین تکلیف نشده است؛ برای جلوگیری از دریافت دوبارهٔ وجه، ابتدا نتیجهٔ بررسی رسید را پیگیری کنید.";
        return null;
    }

    internal static Task<ReservationPaymentLinkToken?> ReadTokenAsync(KoochDbContext db, string number, string? rawToken, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(rawToken) || string.IsNullOrWhiteSpace(number)) return Task.FromResult<ReservationPaymentLinkToken?>(null);
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rawToken.Trim())));
        return db.ReservationPaymentLinkTokens.AsNoTracking().Include(row => row.Reservation).ThenInclude(row => row.Property)
            .Include(row => row.Reservation).ThenInclude(row => row.RoomType)
            .SingleOrDefaultAsync(row => row.TokenHash == hash && row.Reservation.ReservationNumber == number.Trim(), ct);
    }

    internal static async Task<ManualPaymentReviewProtection.LockTarget?> ReadLockTargetAsync(KoochDbContext db, int paymentId, CancellationToken ct)
    {
        var payment = await db.Payments.AsNoTracking().SingleOrDefaultAsync(row => row.Id == paymentId, ct);
        return payment is not null && IsAttempt(payment)
            ? await ManualPaymentReviewProtection.ReadTargetAsync(db, payment.ReservationId!.Value, ct) : null;
    }

    internal static ReservationPaymentOutcomeResponse Outcome(Payment payment, ReservationStatus status) =>
        payment.AppliedAtUtc.HasValue ? status == ReservationStatus.CapacityLost
            ? new("capacity_lost", "پرداخت دریافت شد، اما ظرفیت از دست رفته است؛ رزرو تأیید نشده و پیگیری مالی لازم است.")
            : status == ReservationStatus.Confirmed || status == ReservationStatus.Paid || status == ReservationStatus.Completed
                ? new("confirmed", "پرداخت تأیید شد و رزرو شما قطعی است.")
                : new("paid", "پرداخت ثبت شده است؛ وضعیت فعلی رزرو را در جزئیات بررسی کنید.")
        : payment.ProviderConfirmedAtUtc.HasValue ? new("financial_follow_up", "نتیجهٔ موفق این پرداخت دریافت شده، اما روی رزرو اعمال نشده است؛ دوباره پرداخت نکنید و برای پیگیری مالی با پشتیبانی تماس بگیرید.")
        : payment.Status == PaymentStatus.Failed ? new("failed", "پرداخت ناموفق بود و رزرو تأیید نشد. در صورت باقی‌بودن مهلت می‌توانید دوباره تلاش کنید.")
        : new("pending", "پرداخت هنوز نهایی نشده است.");
}

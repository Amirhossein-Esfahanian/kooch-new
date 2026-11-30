using System.Data;
using Kooch.Api.Dtos.Payments;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class PaymentService
{
    private bool LinkProviderEnabled => linkEnvironment is not null &&
        InternalTestPaymentProviderOptions.IsEnabled(linkEnvironment.EnvironmentName, true) &&
        linkProviders.Any(provider => provider.ProviderKey == InternalTestPaymentProvider.ProviderName);

    private async Task<ReservationPaymentPreparationResponse> GetLinkPreparationAsync(string number, string? rawToken, CancellationToken ct)
    {
        var token = await ReservationLinkPayment.ReadTokenAsync(dbContext, number, rawToken, ct);
        if (token is null) return Invalid(number, "لینک پرداخت معتبر نیست.");
        if (token.OrderSnapshotJson is not null) return await GetOrderLinkPreparationAsync(token, ct);
        var reservation = token.Reservation;
        if (ReservationPaymentFlow.RequiresSessionPayment(reservation))
            return Invalid(number, "این رزرو باید از مسیر پرداخت سفارش انجام شود؛ لینک تک‌رزرو قابل استفاده نیست.");
        var paid = await ReservationPaymentBalance.PaidAsync(dbContext, reservation.Id, ct);
        var response = CreateResponse(reservation, paid, Math.Max(0, reservation.FinalAmount - paid), DateTime.UtcNow);
        response.CurrencyLabel = string.IsNullOrWhiteSpace(reservation.CurrencyLabel)
            ? await BookingCurrencyLabel.ReadAsync(dbContext, ct) : reservation.CurrencyLabel;
        response.PendingReviewAmount = await ManualPaymentReviewProtection.PendingReceipts(dbContext)
            .Where(payment => payment.ReservationId == reservation.Id).SumAsync(payment => (decimal?)payment.Amount, ct) ?? 0;
        var last = await dbContext.Payments.AsNoTracking().Where(payment => payment.ReservationId == reservation.Id &&
                payment.IdempotencyKey != null && payment.IdempotencyKey.StartsWith(ReservationLinkPayment.KeyPrefix))
            .OrderByDescending(payment => payment.Id).FirstOrDefaultAsync(ct);
        if (last is not null)
        {
            response.PaymentId = last.Id;
            response.PaymentState = ReservationLinkPayment.Outcome(last, reservation.Status).State;
        }
        var unresolved = await dbContext.Payments.AsNoTracking().Where(payment => payment.ReservationId == reservation.Id &&
                payment.IdempotencyKey != null && payment.IdempotencyKey.StartsWith(ReservationLinkPayment.KeyPrefix) &&
                payment.ProviderConfirmedAtUtc.HasValue && !payment.AppliedAtUtc.HasValue)
            .OrderByDescending(payment => payment.Id).FirstOrDefaultAsync(ct);
        if (unresolved is not null)
        {
            response.PaymentId = unresolved.Id;
            response.PaymentState = "financial_follow_up";
        }
        if (response.RemainingAmount <= 0 || reservation.PaidAtUtc.HasValue)
            return MarkInvalid(response, reservation.Status == ReservationStatus.CapacityLost
                ? "وجه دریافت شده اما ظرفیت رزرو از دست رفته است؛ پیگیری مالی لازم است."
                : "این رزرو قبلاً پرداخت شده است؛ پرداخت دوباره انجام ندهید.");
        if (token.UsedAtUtc.HasValue) return MarkInvalid(response, "این لینک پرداخت لغو شده یا دیگر فعال نیست.");
        var now = DateTime.UtcNow;
        if (token.ExpiresAtUtc <= now || reservation.PaymentExpiresAtUtc is null || reservation.PaymentExpiresAtUtc <= now)
            return MarkInvalid(response, "مهلت پرداخت این رزرو تمام شده است؛ حفاظت بررسی رسید، مهلت پرداخت آنلاین را تمدید نمی‌کند.");
        if (token.ExpiresAtUtc != reservation.PaymentExpiresAtUtc)
            return MarkInvalid(response, "این لینک پرداخت با مهلت فعلی رزرو هماهنگ نیست.");
        if (reservation.Status != ReservationStatus.ApprovedAwaitingPayment)
            return MarkInvalid(response, "این رزرو در وضعیت قابل پرداخت نیست.");
        // Cancellation/voucher recognition does not support split legacy financial sources.
        if (paid > 0) return MarkInvalid(response, "این رزرو پرداخت یا تأمین مالی قبلی دارد؛ پیش از پرداخت مانده، بررسی مالی لازم است.");
        if (response.PaymentState == "financial_follow_up")
            return MarkInvalid(response, "نتیجهٔ یک پرداخت دریافت شده و نیازمند پیگیری مالی است؛ دوباره پرداخت نکنید.");
        response.IsValid = true;
        if (await dbContext.Payments.AnyAsync(payment => payment.BookingSessionId.HasValue && payment.Channel == PaymentChannel.Online &&
            (payment.Status == PaymentStatus.Pending || payment.ProviderConfirmedAtUtc.HasValue && !payment.AppliedAtUtc.HasValue) &&
            payment.Items.Any(item => item.ReservationId == reservation.Id), ct))
        {
            response.Message = "یک پرداخت سفارش شامل این رزرو در جریان است؛ برای جلوگیری از دریافت تکراری، ابتدا آن را تعیین تکلیف کنید.";
            return response;
        }
        if (await ManualPaymentReviewProtection.PendingReceipts(dbContext).AnyAsync(payment => payment.ReservationId == reservation.Id, ct))
        {
            response.Message = "رسید دستی این رزرو هنوز تعیین تکلیف نشده است؛ برای جلوگیری از دریافت دوبارهٔ وجه، ابتدا نتیجهٔ بررسی رسید را پیگیری کنید.";
            return response;
        }
        response.CanInitiate = LinkProviderEnabled;
        response.Message = response.CanInitiate ? "مبلغ پرداخت از ماندهٔ معتبر رزرو در سرور محاسبه می‌شود."
            : "درگاه پرداخت در این محیط فعال نیست. پرداخت آزمایشی فقط در محیط توسعه یا تست مجاز است.";
        return response;
    }

    private async Task<ReservationPaymentInitiationResponse> InitiateLinkPaymentAsync(string number, string? rawToken, CancellationToken ct)
    {
        var token = await ReservationLinkPayment.ReadTokenAsync(dbContext, number, rawToken, ct);
        if (token is null) return new() { Message = "لینک پرداخت معتبر نیست." };
        if (token.OrderSnapshotJson is not null) return await InitiateOrderLinkPaymentAsync(number, rawToken, token, ct);
        var target = await ManualPaymentReviewProtection.ReadTargetAsync(dbContext, token.ReservationId, ct);
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await ManualPaymentReviewProtection.LockAsync(dbContext, target, ct);
        var reservation = await LockReservationAsync(target.ReservationId, ct);
        ManualPaymentReviewProtection.EnsureTarget(reservation, target);
        var preparation = await GetLinkPreparationAsync(number, rawToken, ct);
        if (!preparation.IsValid || !preparation.CanInitiate)
            return new() { Message = preparation.InvalidReason ?? preparation.Message };
        var pending = await dbContext.Payments.AsNoTracking().Where(payment => payment.ReservationId == reservation.Id &&
            !payment.BookingSessionId.HasValue && payment.Channel == PaymentChannel.Online && payment.Status == PaymentStatus.Pending)
            .OrderByDescending(payment => payment.Id).FirstOrDefaultAsync(ct);
        if (pending is not null)
        {
            var expectedHash = ComputeInitiationRequestHash(0, InternalTestPaymentProvider.ProviderName, reservation.PaymentExpiresAtUtc!.Value,
                [new(reservation.Id, preparation.RemainingAmount, reservation.Currency)]);
            if (!ReservationLinkPayment.IsAttempt(pending) || pending.Provider != InternalTestPaymentProvider.ProviderName ||
                pending.ProviderConfirmedAtUtc.HasValue || pending.Amount != preparation.RemainingAmount || pending.Currency != reservation.Currency ||
                pending.RequestHash != expectedHash)
                return new() { Message = "یک پرداخت باز یا تغییرکرده وجود دارد؛ پیش از تلاش دوباره بررسی مالی لازم است." };
            await transaction.CommitAsync(ct);
            return new() { IsValid = true, PaymentId = pending.Id, IsReplay = true, Message = "پرداخت در حال انجام بازیابی شد." };
        }
        var attempt = await dbContext.Payments.CountAsync(payment => payment.ReservationId == reservation.Id &&
            payment.IdempotencyKey != null && payment.IdempotencyKey.StartsWith(ReservationLinkPayment.KeyPrefix), ct);
        var payment = new Payment
        {
            ReservationId = reservation.Id, Channel = PaymentChannel.Online, Amount = preparation.RemainingAmount,
            Currency = reservation.Currency, Provider = InternalTestPaymentProvider.ProviderName, Status = PaymentStatus.Pending,
            IdempotencyKey = $"{ReservationLinkPayment.KeyPrefix}{token.Id}:{attempt + 1}",
            RequestHash = ComputeInitiationRequestHash(0, InternalTestPaymentProvider.ProviderName, reservation.PaymentExpiresAtUtc!.Value,
                [new(reservation.Id, preparation.RemainingAmount, reservation.Currency)])
        };
        dbContext.Payments.Add(payment);
        await dbContext.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new() { IsValid = true, PaymentId = payment.Id, Message = "پرداخت آزمایشی آماده شد؛ هیچ اطلاعات بانکی وارد نکنید." };
    }
}

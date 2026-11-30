using System.Data;
using Kooch.Api.Dtos.Payments;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class PaymentService
{
    private async Task<ReservationPaymentPreparationResponse> GetOrderLinkPreparationAsync(ReservationPaymentLinkToken token, CancellationToken ct)
    {
        var scope = ManualOrderPaymentLink.ReadSnapshot(token);
        var prefix = $"{ManualOrderPaymentLink.KeyPrefix}{token.Id}:";
        var last = await dbContext.Payments.AsNoTracking().Where(row => row.BookingSessionId == scope.BookingSessionId &&
            row.IdempotencyKey != null && row.IdempotencyKey.StartsWith(prefix)).OrderByDescending(row => row.Id).FirstOrDefaultAsync(ct);
        var response = CreateResponse(token.Reservation, 0, scope.TotalAmount, DateTime.UtcNow);
        response.IsAggregate = true; response.OrderCode = scope.OrderCode; response.Members = scope.Members;
        response.TotalPrice = scope.TotalAmount; response.Currency = scope.Currency; response.CurrencyLabel = scope.CurrencyLabel;
        response.PaymentExpiresAtUtc = token.ExpiresAtUtc;
        response.RemainingPaymentSeconds = Math.Max(0, (int)Math.Ceiling((token.ExpiresAtUtc - DateTime.UtcNow).TotalSeconds));
        if (last is not null)
        {
            response.PaymentId = last.Id;
            response.PaymentState = ReservationLinkPayment.Outcome(last, token.Reservation.Status).State;
            if (last.AppliedAtUtc.HasValue)
            {
                response.PaymentState = "paid";
                response.PaidAmount = last.Amount; response.RemainingAmount = 0;
                // Only the originally authorized members are disclosed, never a newly added sibling.
                var ids = scope.Members.Select(row => row.ReservationId).ToArray();
                var statuses = await dbContext.Reservations.AsNoTracking().Where(row => row.BookingSessionId == scope.BookingSessionId && ids.Contains(row.Id))
                    .ToDictionaryAsync(row => row.Id, row => row.Status, ct);
                foreach (var member in scope.Members) if (statuses.TryGetValue(member.ReservationId, out var status)) member.Status = status;
                return MarkInvalid(response, "پرداخت این لینک ثبت شده است؛ وضعیت هر رزرو جداگانه نمایش داده شده است.");
            }
            if (last.ProviderConfirmedAtUtc.HasValue)
                return MarkInvalid(response, "وجه دریافت شده اما اعمال گروهی کامل نشده است؛ پیگیری مالی لازم است و نباید دوباره پرداخت کنید.");
        }
        if (token.UsedAtUtc.HasValue) return MarkInvalid(response, "این لینک سفارش لغو شده یا دیگر فعال نیست.");
        if (token.ExpiresAtUtc <= DateTime.UtcNow) return MarkInvalid(response, "مهلت این لینک سفارش پایان یافته است؛ مهلت رزروها تمدید نمی‌شود.");
        var current = await ManualOrderPaymentLink.QuoteAsync(dbContext, scope.BookingSessionId, ct);
        // Check the authorized member set before exposing any member-specific blocker.
        if (!current.Members.Select(row => row.ReservationId).Order().SequenceEqual(scope.Members.Select(row => row.ReservationId).Order()))
            return MarkInvalid(response, "اعضای سفارش تغییر کرده‌اند؛ لینک تازه پس از بررسی مجدد لازم است.");
        if (!current.CanCreate) return MarkInvalid(response, current.BlockingReason!);
        if (current.QuoteHash != scope.QuoteHash || !current.Members.Any(row => row.ReservationId == token.ReservationId))
            return MarkInvalid(response, "اعضا، مبلغ یا مهلت سفارش تغییر کرده است؛ لینک تازه پس از بررسی مجدد لازم است.");
        var included = scope.Members.Where(row => row.Included).Select(row => row.ReservationId).ToArray();
        var capacityMembers = await dbContext.Reservations.AsNoTracking().Where(row => included.Contains(row.Id)).ToListAsync(ct);
        try
        {
            await new PaymentDomainApplicationHandler(dbContext, effectiveAvailabilityService)
                .EnsureSessionCapacityIsStillHeldAsync(capacityMembers, ct);
        }
        catch (InvalidOperationException)
        {
            return MarkInvalid(response, "ظرفیت نگه‌داشته‌شدهٔ سفارش دیگر معتبر نیست؛ پیش از پرداخت دوباره بررسی کنید.");
        }
        if (await ManualOrderPaymentLink.HasOverlappingAttemptAsync(dbContext, included, last?.Id, ct))
            return MarkInvalid(response, "پرداخت دیگری شامل این رزروها در جریان است؛ ابتدا نتیجهٔ آن را بررسی کنید.");
        response.IsValid = true; response.CanInitiate = LinkProviderEnabled;
        response.Message = response.CanInitiate ? "فقط رزروهای مشخص‌شده در این لینک پرداخت می‌شوند؛ رزروهای مستثنا بدون تغییر می‌مانند."
            : "درگاه پرداخت در این محیط فعال نیست. پرداخت آزمایشی فقط در محیط توسعه یا تست مجاز است.";
        return response;
    }

    private async Task<ReservationPaymentInitiationResponse> InitiateOrderLinkPaymentAsync(string number, string? raw,
        ReservationPaymentLinkToken original, CancellationToken ct)
    {
        var scope = ManualOrderPaymentLink.ReadSnapshot(original);
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await ManualOrderPaymentLink.LockOrderAsync(dbContext, scope.BookingSessionId, ct);
        var token = await ReservationLinkPayment.ReadTokenAsync(dbContext, number, raw, ct);
        if (token is null) return new() { Message = "لینک پرداخت معتبر نیست." };
        var preparation = await GetOrderLinkPreparationAsync(token, ct);
        if (!preparation.IsValid || !preparation.CanInitiate) return new() { Message = preparation.InvalidReason ?? preparation.Message };
        var last = preparation.PaymentId.HasValue ? await dbContext.Payments.AsNoTracking()
            .SingleAsync(row => row.Id == preparation.PaymentId, ct) : null;
        if (last is { Status: PaymentStatus.Pending })
        {
            if (last.RequestHash != scope.QuoteHash || last.Provider != InternalTestPaymentProvider.ProviderName || last.Amount != scope.TotalAmount || last.Currency != scope.Currency)
                return new() { Message = "اطلاعات پرداخت باز تغییر کرده است؛ بررسی مالی لازم است." };
            await transaction.CommitAsync(ct);
            return new() { IsValid = true, IsReplay = true, PaymentId = last.Id, Message = "پرداخت سفارش بازیابی شد." };
        }
        var prefix = $"{ManualOrderPaymentLink.KeyPrefix}{token.Id}:";
        var count = await dbContext.Payments.CountAsync(row => row.BookingSessionId == scope.BookingSessionId &&
            row.IdempotencyKey != null && row.IdempotencyKey.StartsWith(prefix), ct);
        var payment = new Payment { BookingSessionId = scope.BookingSessionId, Channel = PaymentChannel.Online,
            Amount = scope.TotalAmount, Currency = scope.Currency, Provider = InternalTestPaymentProvider.ProviderName,
            Status = PaymentStatus.Pending, IdempotencyKey = $"{prefix}{count + 1}", RequestHash = scope.QuoteHash };
        foreach (var member in scope.Members.Where(row => row.Included))
            payment.Items.Add(new PaymentItem { ReservationId = member.ReservationId, AllocatedAmount = member.Amount, Currency = member.Currency });
        dbContext.Payments.Add(payment);
        await dbContext.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new() { IsValid = true, PaymentId = payment.Id, Message = "پرداخت سفارش آماده شد." };
    }
}

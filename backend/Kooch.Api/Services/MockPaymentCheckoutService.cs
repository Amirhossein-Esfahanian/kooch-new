using Kooch.Api.Data;
using Kooch.Api.Dtos.Payments;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

internal sealed class MockPaymentCheckoutService(
    KoochDbContext dbContext,
    InternalTestPaymentProvider provider,
    IPaymentCallbackService callbackService,
    IPaymentService? paymentService = null,
    IHostEnvironment? environment = null) : IMockPaymentCheckoutService
{
    public async Task<ReservationPaymentOutcomeResponse> SimulateReservationAsync(string reservationNumber, string? token,
        int paymentId, bool succeeded, CancellationToken cancellationToken = default)
    {
        if (environment is null || !InternalTestPaymentProviderOptions.IsEnabled(environment.EnvironmentName, true))
            throw new KeyNotFoundException("Mock payment is unavailable.");
        var link = await ReservationLinkPayment.ReadTokenAsync(dbContext, reservationNumber, token, cancellationToken)
            ?? throw new KeyNotFoundException("Payment link not found.");
        var payment = await dbContext.Payments.AsNoTracking().SingleOrDefaultAsync(row => row.Id == paymentId &&
            row.Provider == provider.ProviderKey, cancellationToken);
        var aggregate = link.OrderSnapshotJson is not null;
        if (payment is null || (aggregate
            ? !ManualOrderPaymentLink.IsAttempt(payment) || ManualOrderPaymentLink.TokenId(payment) != link.Id ||
                payment.BookingSessionId != ManualOrderPaymentLink.ReadSnapshot(link).BookingSessionId
            : !ReservationLinkPayment.IsAttempt(payment) || payment.ReservationId != link.ReservationId))
            throw new KeyNotFoundException("Payment not found.");
        ReservationPaymentOutcomeResponse Outcome(Entities.Payment row, Entities.ReservationStatus status) =>
            aggregate && row.AppliedAtUtc.HasValue ? new("paid", "پرداخت سفارش ثبت شد؛ وضعیت هر رزرو جداگانه نمایش داده می‌شود.")
                : ReservationLinkPayment.Outcome(row, status);
        if (payment.AppliedAtUtc.HasValue) return Outcome(payment, link.Reservation.Status);
        var preparation = await (paymentService ?? throw new InvalidOperationException("Payment service unavailable."))
            .GetReservationPaymentPreparationAsync(reservationNumber, token, cancellationToken);
        if (payment.ProviderConfirmedAtUtc.HasValue) return Outcome(payment, link.Reservation.Status);
        if (!preparation.IsValid || !preparation.CanInitiate || payment.Status != Entities.PaymentStatus.Pending ||
            payment.Amount != preparation.RemainingAmount || payment.Currency != preparation.Currency)
            throw new InvalidOperationException(!preparation.IsValid || !preparation.CanInitiate
                ? preparation.InvalidReason ?? preparation.Message
                : "پرداخت تغییر کرده یا دیگر قابل انجام نیست؛ لینک را دوباره بررسی کنید.");
        var callback = provider.CreateSignedCallback(payment.Id, $"mock-event-{payment.Id}-{(succeeded ? "success" : "failure")}",
            $"mock-transaction-{payment.Id}", payment.Amount, payment.Currency, succeeded, DateTime.UtcNow);
        await callbackService.ReceiveAsync(provider.ProviderKey, callback, cancellationToken);
        var persisted = await dbContext.Payments.AsNoTracking().SingleAsync(row => row.Id == payment.Id, cancellationToken);
        var status = await dbContext.Reservations.AsNoTracking().Where(row => row.Id == link.ReservationId)
            .Select(row => row.Status).SingleAsync(cancellationToken);
        return Outcome(persisted, status);
    }

    public async Task<MockPaymentSimulationResponse> SimulateAsync(
        int userId,
        string sessionCode,
        bool succeeded,
        CancellationToken cancellationToken = default)
    {
        var normalizedSessionCode = sessionCode?.Trim();
        if (userId <= 0 || string.IsNullOrEmpty(normalizedSessionCode))
        {
            throw new ArgumentException("A valid user and session code are required.");
        }

        var payment = await dbContext.Payments.AsNoTracking()
            .Where(candidate =>
                candidate.BookingSession != null &&
                candidate.BookingSession.ClientId == userId &&
                candidate.BookingSession.SessionCode == normalizedSessionCode &&
                candidate.Provider == InternalTestPaymentProvider.ProviderName)
            .OrderByDescending(candidate => candidate.CreatedAtUtc)
            .ThenByDescending(candidate => candidate.Id)
            .Select(candidate => new
            {
                candidate.Id,
                candidate.Amount,
                candidate.Currency
            })
            .FirstOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Mock payment was not found.");
        var callback = provider.CreateSignedCallback(
            payment.Id,
            $"mock-event-{payment.Id}-{(succeeded ? "success" : "failure")}",
            $"mock-transaction-{payment.Id}",
            payment.Amount,
            payment.Currency,
            succeeded,
            DateTime.UtcNow);
        var result = await callbackService.ReceiveAsync(
            provider.ProviderKey,
            callback,
            cancellationToken);
        var applied = result.ApplicationState == PaymentCallbackApplicationState.Applied;

        return new MockPaymentSimulationResponse
        {
            PaymentId = result.PaymentId,
            State = result.ApplicationState switch
            {
                PaymentCallbackApplicationState.Applied => "applied",
                PaymentCallbackApplicationState.ProviderRejected => "failed",
                PaymentCallbackApplicationState.Failed => "pending_reconciliation",
                _ => "received"
            },
            IsDuplicate = result.IsDuplicate,
            RedirectDestination = applied
                ? $"/booking/sessions/{Uri.EscapeDataString(normalizedSessionCode)}/success"
                : $"/booking/sessions/{Uri.EscapeDataString(normalizedSessionCode)}/payment-failure"
        };
    }
}

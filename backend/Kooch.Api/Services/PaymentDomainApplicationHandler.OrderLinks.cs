using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public sealed partial class PaymentDomainApplicationHandler
{
    private async Task ApplyManualOrderLinkAsync(Payment payment, CancellationToken ct)
    {
        // The callback transaction already holds the order and payment locks.
        var session = await LockBookingSessionAsync(payment.BookingSessionId!.Value, ct);
        var tokenId = ManualOrderPaymentLink.TokenId(payment);
        var token = await dbContext.ReservationPaymentLinkTokens.AsNoTracking().SingleOrDefaultAsync(row => row.Id == tokenId, ct)
            ?? throw new InvalidOperationException("The authorized order link scope is missing.");
        var snapshot = ManualOrderPaymentLink.ReadSnapshot(token);
        if (snapshot.BookingSessionId != session.Id) throw new InvalidOperationException("Order scope changed.");
        var ids = await dbContext.Reservations.AsNoTracking().Where(row => row.BookingSessionId == session.Id)
            .Select(row => row.Id).ToArrayAsync(ct);
        await LockCapacityResourcesAsync(await GetReservationLockTargetsAsync(ids, ct), ct);
        var all = await LockReservationsAsync(ids, ct);
        var current = await ManualOrderPaymentLink.QuoteAsync(dbContext, session.Id, ct, payment.Id);
        if (!current.CanCreate || current.QuoteHash != snapshot.QuoteHash || payment.RequestHash != snapshot.QuoteHash ||
            payment.Amount != snapshot.TotalAmount || payment.Currency != snapshot.Currency)
            throw new InvalidOperationException("The order membership, payment terms or financial state changed; financial follow-up is required.");
        var items = await LockPaymentItemsAsync(payment.Id, ct);
        ValidatePaymentItems(payment, items);
        var includedIds = snapshot.Members.Where(row => row.Included).Select(row => row.ReservationId).Order().ToArray();
        if (!items.Select(row => row.ReservationId).Order().SequenceEqual(includedIds))
            throw new InvalidOperationException("Payment allocations do not match the authorized link membership.");
        if (await ManualOrderPaymentLink.HasOverlappingAttemptAsync(dbContext, includedIds, payment.Id, ct))
            throw new InvalidOperationException("An overlapping payment requires financial follow-up.");
        var included = all.Where(row => includedIds.Contains(row.Id)).ToArray();
        var now = DateTime.UtcNow;
        foreach (var reservation in included)
        {
            ValidatePayableReservation(reservation, payment.Currency, now);
            if (items.Single(row => row.ReservationId == reservation.Id).AllocatedAmount != reservation.FinalAmount)
                throw new InvalidOperationException("Reservation allocation changed.");
        }
        await EnsureNoPreviousSuccessfulPaymentAsync(payment.Id, includedIds, ct);
        await EnsureSessionCapacityIsStillHeldAsync(included, ct);
        // Validate the complete group before any financial recognition or status change.
        foreach (var reservation in included)
            await paymentFinancializationService.ApplyAsync(reservation, payment,
                items.Single(row => row.ReservationId == reservation.Id), reservation.FinalAmount, now, ct);
        ApplySuccessfulPayment(payment, included, now);
        foreach (var reservation in included)
        {
            await reservationVoucherService.IssueAsync(reservation, payment, items.Single(row => row.ReservationId == reservation.Id), ct);
            await ReservationGuestNotifications.SendAsync(dbContext, new NotificationService(dbContext), reservation,
                NotificationEventType.PaymentSuccessful, $"پرداخت رزرو {reservation.ReservationNumber} تأیید شد و همین رزرو قطعی است.", ct, paymentId: payment.Id);
        }
        var trackedToken = await dbContext.ReservationPaymentLinkTokens.SingleAsync(row => row.Id == tokenId, ct);
        trackedToken.UsedAtUtc ??= now;
    }
}

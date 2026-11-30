using System.Data;
using System.Text.Json;
using Kooch.Api.Dtos.Payments;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    private async Task<int> AuthorizeOrderPaymentLinkAsync(int reservationId, (int UserId, UserRole Role) actor, CancellationToken ct)
    {
        var origin = await dbContext.Reservations.AsNoTracking().SingleOrDefaultAsync(row => row.Id == reservationId, ct)
            ?? throw new KeyNotFoundException("Reservation not found.");
        await EnsureAdminReservationPermissionAsync(actor, origin.PropertyId, "bookings.edit", ct);
        var session = await dbContext.BookingSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == origin.BookingSessionId, ct)
            ?? throw new InvalidOperationException("سفارش معتبر لازم است.");
        await EnsureAdminReservationPermissionAsync(actor, session.PropertyId, "bookings.view", ct);
        await EnsureAdminReservationPermissionAsync(actor, session.PropertyId, "bookings.edit", ct);
        var properties = await dbContext.Reservations.IgnoreQueryFilters().Where(row => row.BookingSessionId == session.Id)
            .Select(row => row.PropertyId).Distinct().ToListAsync(ct);
        foreach (var property in properties)
        {
            await EnsureAdminReservationPermissionAsync(actor, property, "bookings.view", ct);
            await EnsureAdminReservationPermissionAsync(actor, property, "bookings.edit", ct);
        }
        return session.Id;
    }

    public async Task<ManualOrderPaymentLinkQuote> GetOrderPaymentLinkQuoteAsync(int reservationId,
        (int UserId, UserRole Role) actor, CancellationToken ct = default)
    {
        var id = await AuthorizeOrderPaymentLinkAsync(reservationId, actor, ct);
        return await ManualOrderPaymentLink.QuoteAsync(dbContext, id, ct);
    }

    public async Task<ReservationPaymentLinkResponse> GenerateOrderPaymentLinkAsync(int reservationId,
        ManualOrderPaymentLinkRequest request, (int UserId, UserRole Role) actor, CancellationToken ct = default)
    {
        var id = await AuthorizeOrderPaymentLinkAsync(reservationId, actor, ct);
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await ManualOrderPaymentLink.LockOrderAsync(dbContext, id, ct);
        if (await AuthorizeOrderPaymentLinkAsync(reservationId, actor, ct) != id)
            throw new InvalidOperationException("عضویت رزرو تغییر کرده است؛ دوباره بررسی کنید.");
        var quote = await ManualOrderPaymentLink.QuoteAsync(dbContext, id, ct);
        if (!quote.CanCreate) throw new InvalidOperationException(quote.BlockingReason);
        if (request.QuoteHash != quote.QuoteHash) throw new InvalidOperationException("اعضا، مبلغ یا مهلت سفارش تغییر کرده است؛ دوباره بررسی و لینک تازه ایجاد کنید.");
        if (await ManualOrderPaymentLink.HasOverlappingAttemptAsync(dbContext,
            quote.Members.Where(row => row.Included).Select(row => row.ReservationId).ToArray(), null, ct))
            throw new InvalidOperationException("پرداختی شامل این رزروها در جریان است؛ ابتدا نتیجهٔ آن را بررسی کنید.");
        var anchors = quote.Members.Select(row => row.ReservationId).ToArray();
        var now = DateTime.UtcNow;
        // Reissue revokes prior aggregate scopes only; individual links keep their existing lifecycle.
        var old = await dbContext.ReservationPaymentLinkTokens.Where(row => anchors.Contains(row.ReservationId) &&
            row.OrderSnapshotJson != null && row.UsedAtUtc == null).ToListAsync(ct);
        foreach (var token in old) token.UsedAtUtc = now;
        var raw = CreateRawToken();
        var origin = quote.Members.Single(row => row.ReservationId == reservationId);
        var saved = new ReservationPaymentLinkToken { ReservationId = reservationId, TokenHash = HashToken(raw),
            ExpiresAtUtc = quote.ExpiresAtUtc!.Value, OrderSnapshotJson = JsonSerializer.Serialize(quote), CreatedByUserId = actor.UserId };
        dbContext.ReservationPaymentLinkTokens.Add(saved);
        await dbContext.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new() { ReservationId = reservationId, ReservationNumber = origin.ReservationNumber,
            PaymentLink = $"/account/reservations/{Uri.EscapeDataString(origin.ReservationNumber)}/payment?token={Uri.EscapeDataString(raw)}",
            ExpiresAtUtc = saved.ExpiresAtUtc };
    }
}

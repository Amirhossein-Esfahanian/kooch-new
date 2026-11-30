using System.Security.Cryptography;
using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Payments;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

// Only AdminCreated link payments use this scope. Guest checkout keeps its existing session policy.
internal static class ManualOrderPaymentLink
{
    internal const string KeyPrefix = "reservation-order-link:";
    internal static bool IsAttempt(Payment payment) => payment.BookingSessionId.HasValue && !payment.ReservationId.HasValue &&
        payment.Channel == PaymentChannel.Online && payment.IdempotencyKey?.StartsWith(KeyPrefix, StringComparison.Ordinal) == true;
    internal static int TokenId(Payment payment) => IsAttempt(payment) &&
        int.TryParse(payment.IdempotencyKey![KeyPrefix.Length..].Split(':')[0], out var id) ? id : 0;
    internal static ManualOrderPaymentLinkQuote ReadSnapshot(ReservationPaymentLinkToken token) =>
        JsonSerializer.Deserialize<ManualOrderPaymentLinkQuote>(token.OrderSnapshotJson!)
        ?? throw new InvalidOperationException("دامنهٔ لینک سفارش معتبر نیست.");
    internal static string Hash(ManualOrderPaymentLinkQuote quote) => Convert.ToHexString(SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(new { quote.BookingSessionId, quote.OrderCode, quote.Currency, quote.CurrencyLabel,
            quote.TotalAmount, quote.ExpiresAtUtc, quote.Members })));

    internal static async Task<ManualOrderPaymentLinkQuote> QuoteAsync(KoochDbContext db, int sessionId, CancellationToken ct,
        int? excludedPaymentId = null)
    {
        var session = await db.BookingSessions.AsNoTracking().SingleAsync(row => row.Id == sessionId, ct);
        var rows = await db.Reservations.IgnoreQueryFilters().AsNoTracking().Include(row => row.Property).Include(row => row.RoomType)
            .Where(row => row.BookingSessionId == sessionId).OrderBy(row => row.Id).ToListAsync(ct);
        var result = new ManualOrderPaymentLinkQuote { BookingSessionId = session.Id, OrderCode = session.SessionCode,
            Currency = session.Currency, CurrencyLabel = session.CurrencyLabel ?? await BookingCurrencyLabel.ReadAsync(db, ct) };
        if (rows.Count < 2 || rows.Any(row => row.IsDeleted || row.Source != ReservationSource.AdminCreated || row.PropertyId != session.PropertyId))
            result.BlockingReason = "سفارش دستی چندرزروی با عضویت معتبر لازم است.";
        var ids = rows.Select(row => row.Id).ToArray();
        var pendingManual = await ManualPaymentReviewProtection.PendingReceipts(db).Where(row => ids.Contains(row.ReservationId!.Value))
            .Select(row => row.ReservationId!.Value).Distinct().ToListAsync(ct);
        var unresolved = await db.Payments.AsNoTracking().Where(row => row.Id != excludedPaymentId && row.ProviderConfirmedAtUtc.HasValue &&
            !row.AppliedAtUtc.HasValue && (row.ReservationId.HasValue && ids.Contains(row.ReservationId.Value) ||
                row.Items.Any(item => ids.Contains(item.ReservationId))))
            .Select(row => new { row.ReservationId, Items = row.Items.Select(item => item.ReservationId).ToArray() }).ToListAsync(ct);
        var unresolvedIds = unresolved.SelectMany(row => row.Items.Concat(row.ReservationId.HasValue
            ? new[] { row.ReservationId.Value } : Array.Empty<int>())).ToHashSet();
        foreach (var row in rows)
        {
            var paid = await ReservationPaymentBalance.PaidAsync(db, row.Id, ct);
            string? reason = null;
            var conflict = false;
            if (string.IsNullOrWhiteSpace(row.ReservationNumber)) { reason = "شمارهٔ رزرو معتبر نیست."; conflict = true; }
            else if (pendingManual.Contains(row.Id)) { reason = "رسید دستی حل‌نشده دارد؛ ابتدا بررسی مالی انجام شود."; conflict = true; }
            else if (unresolvedIds.Contains(row.Id)) { reason = "وجه دریافت‌شدهٔ اعمال‌نشده دارد؛ پیگیری مالی لازم است."; conflict = true; }
            else if (row.Status is ReservationStatus.Cancelled or ReservationStatus.Rejected or ReservationStatus.PaymentExpired)
                reason = "رزرو لغوشده، ردشده یا منقضی در این پرداخت نیست.";
            else if (paid >= row.FinalAmount && row.FinalAmount > 0) reason = "این رزرو کاملاً پرداخت شده است.";
            else if (paid > 0 || row.PaidAtUtc.HasValue || row.Status is ReservationStatus.Confirmed or ReservationStatus.Paid or ReservationStatus.CapacityLost or ReservationStatus.Completed)
            { reason = "سابقهٔ مالی این رزرو با دریافت آنلاین مانده سازگار نیست؛ بررسی مالی لازم است."; conflict = true; }
            else if (row.Status != ReservationStatus.ApprovedAwaitingPayment) reason = "این رزرو هنوز برای پرداخت آماده نیست.";
            else if (row.PaymentExpiresAtUtc is null || row.PaymentExpiresAtUtc <= DateTime.UtcNow) reason = "مهلت پرداخت این رزرو پایان یافته است.";
            else if (row.FinalAmount <= 0 || row.Currency != session.Currency ||
                (row.CurrencyLabel ?? result.CurrencyLabel) != result.CurrencyLabel)
            { reason = "مبلغ یا واحد پول رزرو با سفارش سازگار نیست."; conflict = true; }
            if (conflict) result.BlockingReason ??= $"{row.ReservationNumber}: {reason}";
            result.Members.Add(new() { ReservationId = row.Id, ReservationNumber = row.ReservationNumber ?? "",
                PropertyId = row.PropertyId, RoomTypeId = row.RoomTypeId, RoomId = row.RoomId,
                PropertyName = row.Property.Name, RoomTypeName = row.RoomType.Name, CheckInDate = row.CheckInDate, CheckOutDate = row.CheckOutDate,
                Status = row.Status, Amount = row.FinalAmount, PaidAmount = paid, Currency = row.Currency,
                CurrencyLabel = row.CurrencyLabel ?? result.CurrencyLabel, PaymentExpiresAtUtc = row.PaymentExpiresAtUtc,
                Included = reason is null, ExclusionReason = reason });
        }
        var included = result.Members.Where(row => row.Included).ToList();
        result.TotalAmount = included.Sum(row => row.Amount);
        result.ExpiresAtUtc = included.Count == 0 ? null : included.Min(row => row.PaymentExpiresAtUtc);
        result.CanCreate = included.Count > 0 && result.BlockingReason is null;
        result.BlockingReason ??= included.Count == 0 ? "رزرو قابل پرداختی در این سفارش وجود ندارد." : null;
        result.QuoteHash = Hash(result);
        return result;
    }

    internal static Task<bool> HasOverlappingAttemptAsync(KoochDbContext db, int[] ids, int? exceptId, CancellationToken ct) =>
        db.Payments.AnyAsync(row => row.Id != exceptId && row.Channel == PaymentChannel.Online &&
            (row.Status == PaymentStatus.Pending || row.ProviderConfirmedAtUtc.HasValue && !row.AppliedAtUtc.HasValue) &&
            (row.ReservationId.HasValue && ids.Contains(row.ReservationId.Value) || row.Items.Any(item => ids.Contains(item.ReservationId))), ct);

    internal static async Task LockOrderAsync(KoochDbContext db, int id, CancellationToken ct)
    {
        var sessions = db.Database.IsSqlServer() ? db.BookingSessions.FromSqlInterpolated(
            $"SELECT * FROM BookingSessions WITH (UPDLOCK, HOLDLOCK) WHERE Id = {id}") : db.BookingSessions.Where(row => row.Id == id);
        await sessions.AsNoTracking().SingleAsync(ct);
        var targets = await db.Reservations.IgnoreQueryFilters().AsNoTracking().Where(row => row.BookingSessionId == id)
            .Select(row => new { row.Id, row.RoomTypeId }).OrderBy(row => row.Id).ToListAsync(ct);
        foreach (var type in targets.Select(row => row.RoomTypeId).Distinct().Order())
        {
            var types = db.Database.IsSqlServer() ? db.RoomTypes.FromSqlInterpolated(
                $"SELECT * FROM RoomTypes WITH (UPDLOCK, HOLDLOCK) WHERE Id = {type}") : db.RoomTypes.Where(row => row.Id == type);
            await types.AsNoTracking().SingleAsync(ct);
        }
        foreach (var target in targets)
        {
            var reservations = db.Database.IsSqlServer() ? db.Reservations.FromSqlInterpolated(
                $"SELECT * FROM Reservations WITH (UPDLOCK, HOLDLOCK) WHERE Id = {target.Id}").IgnoreQueryFilters()
                : db.Reservations.IgnoreQueryFilters().Where(row => row.Id == target.Id);
            await reservations.AsNoTracking().SingleAsync(ct);
        }
    }
}

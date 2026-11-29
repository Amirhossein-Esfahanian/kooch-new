using System.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    public async Task<ManualOrderPreparationResponse> GetManualOrderPreparationAsync(int reservationId,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default)
    {
        var session = await ReadPreparationOrderAsync(reservationId, currentUser, cancellationToken);
        var members = await ReservationQuery().AsNoTracking().Where(row => row.BookingSessionId == session.Id)
            .OrderBy(row => row.Id).ToListAsync(cancellationToken);
        await AuthorizePreparationMembersAsync(session, members, currentUser, cancellationToken);
        var response = await PreparationSummaryAsync(session, members, cancellationToken);
        var eligible = members.Where(row => response.Reservations.Any(item => item.ReservationId == row.Id && item.Eligible)).ToList();
        response.BlockingReason = await CombinedPreparationBlockerAsync(eligible, cancellationToken);
        response.CanPrepare = eligible.Count > 0 && response.BlockingReason is null;
        return response;
    }

    public async Task<ManualOrderPreparationResponse> PrepareManualOrderPaymentAsync(int reservationId,
        ManualOrderPreparationRequest request, (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default)
    {
        if (request.ReservationIds is not { Length: > 0 } || request.ReservationIds.Any(id => id <= 0) ||
            request.ReservationIds.Distinct().Count() != request.ReservationIds.Length)
            throw new ArgumentException("فهرست رزروهای انتخاب‌شده معتبر نیست.");
        var session = await ReadPreparationOrderAsync(reservationId, currentUser, cancellationToken);
        var targets = await dbContext.Reservations.AsNoTracking().Where(row => row.BookingSessionId == session.Id)
            .Select(row => new { row.Id, row.RoomTypeId }).ToListAsync(cancellationToken);
        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        // Same lock order as manual order settlement: order, sorted room types, sorted members.
        if (dbContext.Database.IsSqlServer())
            _ = await dbContext.BookingSessions.FromSqlInterpolated(
                $"SELECT * FROM BookingSessions WITH (UPDLOCK, HOLDLOCK) WHERE Id = {session.Id}")
                .AsNoTracking().SingleAsync(cancellationToken);
        foreach (var typeId in targets.Select(row => row.RoomTypeId).Distinct().Order())
            await LockRoomTypeAsync(typeId, cancellationToken);
        var members = await LoadLockedSessionReservationsAsync(session.Id, cancellationToken);
        foreach (var member in members) await dbContext.Entry(member).ReloadAsync(cancellationToken);
        if (!members.Select(row => (row.Id, row.RoomTypeId)).Order().SequenceEqual(targets.Select(row => (row.Id, row.RoomTypeId)).Order()) ||
            !members.Any(row => row.Id == reservationId))
            throw new InvalidOperationException("اعضای سفارش تغییر کرده‌اند؛ جزئیات را دوباره دریافت کنید.");
        await AuthorizePreparationMembersAsync(session, members, currentUser, cancellationToken);
        var selected = members.Where(row => request.ReservationIds.Contains(row.Id)).ToList();
        if (selected.Count != request.ReservationIds.Length)
            throw new ArgumentException("رزرو انتخاب‌شده عضو این سفارش نیست.");
        foreach (var member in selected)
        {
            var reason = await ManualPaymentPreparationBlockerAsync(member, cancellationToken);
            if (reason is not null) throw new InvalidOperationException($"{member.ReservationNumber}: {reason}");
            if (member.Status == ReservationStatus.ApprovedAwaitingPayment && member.PaymentExpiresAtUtc.HasValue)
                continue; // Retry: leave the existing hold and deadline untouched, even if the deadline elapsed.
            if (member.Status != ReservationStatus.Pending)
                throw new InvalidOperationException($"{member.ReservationNumber}: وضعیت رزرو تغییر کرده است؛ فهرست را دوباره بررسی کنید.");
        }
        var pending = selected.Where(row => row.Status == ReservationStatus.Pending).ToList();
        var blocker = await CombinedPreparationBlockerAsync(pending, cancellationToken);
        if (blocker is not null) throw new InvalidOperationException(blocker);
        var deadline = DateTime.UtcNow.AddMinutes(await ReservationPaymentWindowSettings.GetMinutesAsync(dbContext, cancellationToken));
        foreach (var member in pending)
            await ApplyManualPreparationAsync(member, currentUser, deadline, cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return await PreparationSummaryAsync(session, members, cancellationToken);
    }

    private async Task<BookingSession> ReadPreparationOrderAsync(int reservationId,
        (int UserId, UserRole Role) actor, CancellationToken ct)
    {
        var origin = await dbContext.Reservations.AsNoTracking().SingleOrDefaultAsync(row => row.Id == reservationId, ct)
            ?? throw new KeyNotFoundException("Reservation not found.");
        await EnsureAdminReservationPermissionAsync(actor, origin.PropertyId, "bookings.edit", ct);
        var session = await dbContext.BookingSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == origin.BookingSessionId, ct)
            ?? throw new InvalidOperationException("این رزرو سفارش معتبر ندارد.");
        await EnsureAdminReservationPermissionAsync(actor, session.PropertyId, "bookings.edit", ct);
        return session;
    }

    private async Task AuthorizePreparationMembersAsync(BookingSession session, List<Reservation> members,
        (int UserId, UserRole Role) actor, CancellationToken ct)
    {
        // Never expose a partial order as complete, or accept online/cross-property members.
        foreach (var propertyId in members.Select(row => row.PropertyId).Distinct())
        {
            await EnsureAdminReservationPermissionAsync(actor, propertyId, "bookings.view", ct);
            await EnsureAdminReservationPermissionAsync(actor, propertyId, "bookings.edit", ct);
        }
        if (members.Count < 2 || members.Any(row => row.Source != ReservationSource.AdminCreated || row.PropertyId != session.PropertyId))
            throw new InvalidOperationException("آماده‌سازی گروهی فقط برای سفارش دستی چندرزروی معتبر مجاز است.");
    }

    private async Task<ManualOrderPreparationResponse> PreparationSummaryAsync(BookingSession session,
        List<Reservation> members, CancellationToken ct)
    {
        var result = new List<ManualOrderPreparationMember>();
        foreach (var member in members)
        {
            var reason = member.Status != ReservationStatus.Pending
                ? "وضعیت این رزرو در انتظار آماده‌سازی نیست؛ بدون تغییر باقی می‌ماند."
                : await ManualPaymentPreparationBlockerAsync(member, ct);
            if (reason is null)
            {
                var range = await effectiveAvailabilityService.GetRangeAsync([member.RoomTypeId], member.CheckInDate, member.CheckOutDate, member.Id, ct);
                if (!range.TryGetValue(member.RoomTypeId, out var availability) || !HasAvailablePreparationCapacity(member, availability))
                    reason = "ظرفیت Available برای تمام شب‌ها یا اتاق انتخاب‌شده در دسترس نیست؛ مسیر OnRequest جداست.";
            }
            result.Add(new() { ReservationId = member.Id, ReservationNumber = member.ReservationNumber, Status = member.Status,
                Amount = member.FinalAmount, CurrencyLabel = member.CurrencyLabel ?? session.CurrencyLabel, Eligible = reason is null,
                ExclusionReason = reason, PaymentExpiresAtUtc = member.PaymentExpiresAtUtc });
        }
        return new() { BookingSessionId = session.Id, OrderCode = session.SessionCode, CurrencyLabel = session.CurrencyLabel,
            EligibleCount = result.Count(row => row.Eligible), EligibleAmount = result.Where(row => row.Eligible).Sum(row => row.Amount),
            Reservations = result };
    }

    private async Task<string?> CombinedPreparationBlockerAsync(List<Reservation> pending, CancellationToken ct)
    {
        // Pending members do not yet consume inventory. Check their combined demand per occupied night,
        // not N independent one-room checks against the same remaining capacity.
        foreach (var type in pending.GroupBy(row => row.RoomTypeId))
        {
            var range = await effectiveAvailabilityService.GetRangeAsync([type.Key], type.Min(row => row.CheckInDate),
                type.Max(row => row.CheckOutDate), cancellationToken: ct);
            if (!range.TryGetValue(type.Key, out var availability)) return "ظرفیت نوع اتاق در دسترس نیست.";
            foreach (var row in type)
            {
                if (row.RoomId.HasValue && availability.ClaimedRoomIds.Contains(row.RoomId.Value))
                    return $"{row.ReservationNumber}: اتاق انتخاب‌شده دیگر در دسترس نیست.";
                for (var day = row.CheckInDate; day < row.CheckOutDate; day = day.AddDays(1))
                {
                    var night = availability.Nights[day];
                    var occupants = type.Where(member => member.CheckInDate <= day && member.CheckOutDate > day).ToList();
                    if (night.IsClosed || night.EffectiveStatus != AvailabilityStatus.Available || night.RemainingCapacity < occupants.Count ||
                        occupants.Where(member => member.RoomId.HasValue).GroupBy(member => member.RoomId).Any(group => group.Count() > 1))
                        return $"{row.ReservationNumber}: ظرفیت Available برای آماده‌سازی هم‌زمان رزروهای انتخاب‌شده کافی نیست.";
                }
            }
        }
        return null;
    }
}

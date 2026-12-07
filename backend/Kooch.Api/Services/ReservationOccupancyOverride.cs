using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

// Foundation only: no booking endpoint invokes this until override creation is enabled.
internal static class ReservationOccupancyOverride
{
    internal const string Permission = "bookings.override-occupancy";
    internal sealed record Snapshot(int Version, int Adults, int[] ChildAges,
        RoomTypeOccupancyCapacity OriginalLimits, ChildOccupancyRules ChildRules,
        int FreeChildren, int ChildRateChildren, int AdultEquivalentChildren,
        int AdditionalAdultEquivalentGuests, string Reason, bool OwnerGuestSafetyConfirmed,
        int ActorUserId, DateTime CapturedAtUtc);

    internal static async Task CaptureAsync(KoochDbContext db, IPropertyAuthorizationService authorization,
        Reservation reservation, int adults, IReadOnlyList<int> childAges, string reason,
        bool ownerGuestSafetyConfirmed, int actorUserId, CancellationToken ct = default)
    {
        if (db.Entry(reservation).State != EntityState.Added || reservation.Source != ReservationSource.AdminCreated ||
            reservation.OccupancyOverrideSnapshotJson is not null)
            throw new InvalidOperationException("Occupancy overrides can only be captured once on new manual reservations.");
        if (!await authorization.HasPropertyPermissionAsync(actorUserId, reservation.PropertyId, Permission, ct))
            throw new UnauthorizedAccessException("مجوز استثنای ظرفیت این اقامتگاه را ندارید.");
        var actor = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == actorUserId && u.IsActive, ct);
        if (actor?.Role is not (UserRole.SuperAdmin or UserRole.AdminAssistant))
            throw new UnauthorizedAccessException("استثنای ظرفیت فقط برای مدیر مجاز است.");
        var type = await db.RoomTypes.AsNoTracking().Include(t => t.Property)
            .SingleOrDefaultAsync(t => t.Id == reservation.RoomTypeId && t.PropertyId == reservation.PropertyId && t.IsActive, ct)
            ?? throw new InvalidOperationException("Room type does not belong to this property.");
        var resolver = new ChildPricingRuleResolver(db);
        var rules = ChildOccupancyRules.FromResolved(resolver.Resolve(type.Property.FreeChildAgeLimit,
            type.Property.MaxFreeChildren, type.Property.ChildPrice, await resolver.GetGlobalDefaultsAsync(ct)));
        var limits = new RoomTypeOccupancyCapacity(type.MaxAdults, type.MaxChildren, type.AllowExtraGuest, type.MaxExtraGuests);
        var occupancy = ChildOccupancyEvaluator.Evaluate(rules, limits, adults, childAges);
        var snapshot = new Snapshot(1, adults, childAges.ToArray(), limits, rules, occupancy.FreeChildren,
            occupancy.ChildRateChildren, occupancy.AdultEquivalentChildren,
            checked((int)(occupancy.EffectiveAdultGuests - occupancy.AdultCapacity)), reason?.Trim() ?? "",
            ownerGuestSafetyConfirmed, actorUserId, DateTime.UtcNow);
        Validate(snapshot);
        reservation.OccupancyOverrideSnapshotJson = JsonSerializer.Serialize(snapshot);
    }

    internal static Snapshot Read(string json) => JsonSerializer.Deserialize<Snapshot>(json)
        ?? throw new InvalidOperationException("Invalid occupancy override snapshot.");

    internal static void Validate(Snapshot snapshot)
    {
        if (snapshot.Version != 1 || snapshot.Adults is < 1 or > 100 || snapshot.ChildAges is null ||
            snapshot.ChildAges.Length > 100 || snapshot.OriginalLimits is null || snapshot.ChildRules is null ||
            !snapshot.OwnerGuestSafetyConfirmed || string.IsNullOrWhiteSpace(snapshot.Reason) || snapshot.Reason.Length > 100 ||
            snapshot.ActorUserId <= 0 || snapshot.CapturedAtUtc.Kind != DateTimeKind.Utc)
            throw new InvalidOperationException("تخصیص واقعی، دلیل و تأیید هماهنگی مالک و مهمان و اقامت قانونی و ایمن لازم است.");
        var result = ChildOccupancyEvaluator.Evaluate(snapshot.ChildRules, snapshot.OriginalLimits, snapshot.Adults, snapshot.ChildAges);
        if (result.FailureReasons.Count != 1 || result.FailureReasons[0] != ChildOccupancyFailureReason.AdultCapacityExceeded ||
            result.EffectiveAdultGuests - result.AdultCapacity != 1 || snapshot.AdditionalAdultEquivalentGuests != 1 ||
            result.FreeChildren != snapshot.FreeChildren || result.ChildRateChildren != snapshot.ChildRateChildren ||
            result.AdultEquivalentChildren != snapshot.AdultEquivalentChildren)
            throw new InvalidOperationException("استثنا فقط برای یک مهمان معادل بزرگسال و بدون افزایش ظرفیت مستقل کودک مجاز است.");
    }

    internal static void AddAudit(Reservation reservation, IAuditLogService audit)
    {
        if (reservation.Id <= 0 || reservation.OccupancyOverrideSnapshotJson is null)
            throw new InvalidOperationException("Persist the captured reservation inside the creation transaction before its audit.");
        var snapshot = Read(reservation.OccupancyOverrideSnapshotJson);
        Validate(snapshot);
        audit.Add(snapshot.ActorUserId, AuditAction.ReservationOccupancyOverridden, nameof(Reservation), reservation.Id,
            reservation.PropertyId, reservation.ReservationNumber, reservation.OccupancyOverrideSnapshotJson);
    }
}

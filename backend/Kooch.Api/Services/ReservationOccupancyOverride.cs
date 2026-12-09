using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

// Admin manual booking only; public pricing and booking never use this boundary.
internal static class ReservationOccupancyOverride
{
    internal const string Permission = "bookings.override-occupancy";
    internal const string CurrentReferencePricingBasis = "BaseStayWithGuestCharges";
    internal sealed record Snapshot(int Version, int Adults, int[] ChildAges,
        RoomTypeOccupancyCapacity OriginalLimits, ChildOccupancyRules ChildRules,
        int FreeChildren, int ChildRateChildren, int AdultEquivalentChildren,
        int AdditionalAdultEquivalentGuests, string Reason, bool OwnerGuestSafetyConfirmed,
        int ActorUserId, DateTime CapturedAtUtc, string? ReferencePricingBasis = null);

    private static Task<bool> IsAdminAsync(KoochDbContext db, int userId, CancellationToken ct) =>
        db.Users.AsNoTracking().AnyAsync(u => u.Id == userId && u.IsActive &&
            (u.Role == UserRole.SuperAdmin || u.Role == UserRole.AdminAssistant), ct);

    internal static async Task<bool> IsOverrideAuthorizedAsync(KoochDbContext db,
        IPropertyAuthorizationService authorization, int propertyId, int actorUserId, CancellationToken ct) =>
        await IsAdminAsync(db, actorUserId, ct) &&
        await authorization.HasPropertyPermissionAsync(actorUserId, propertyId, Permission, ct);

    // Read-only validation boundary. Selected unit order must come from the server's resolved booking units.
    // It neither prices nor creates a reservation.
    internal static async Task<ManualGuestAllocationResult> ValidateAllocationAsync(KoochDbContext db,
        IPropertyAuthorizationService authorization, int propertyId, int actorUserId, int adults,
        IReadOnlyList<int> childAges, IReadOnlyList<int> selectedRoomTypeIds,
        IReadOnlyList<ExplicitRoomGuestAllocation>? explicitAllocations = null, CancellationToken ct = default,
        bool evaluationOnly = false, IReadOnlyList<ManualOccupancyGroupSelection>? groups = null)
    {
        if (!await IsAdminAsync(db, actorUserId, ct) ||
            !await authorization.HasPropertyPermissionAsync(actorUserId, propertyId, "bookings.create", ct))
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.PermissionDenied);
        if (selectedRoomTypeIds is null || selectedRoomTypeIds.Count is < 1 or > 100)
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.InvalidInput);
        var ids = selectedRoomTypeIds.Distinct().ToArray();
        if (groups is not null && (explicitAllocations is not null || groups.Count > ids.Length ||
            groups.Any(group => group is null || !ids.Contains(group.RoomTypeId)) ||
            groups.Select(group => group.RoomTypeId).Distinct().Count() != groups.Count))
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.InvalidInput);
        var types = await db.RoomTypes.AsNoTracking().Include(t => t.Property)
            .Where(t => ids.Contains(t.Id) && t.PropertyId == propertyId && t.IsActive).ToDictionaryAsync(t => t.Id, ct);
        if (types.Count != ids.Length)
            return ManualGuestAllocationResult.Invalid(ManualAllocationFailure.UnitMismatch);
        var property = types.Values.First().Property;
        var resolver = new ChildPricingRuleResolver(db);
        var rules = ChildOccupancyRules.FromResolved(resolver.Resolve(property.FreeChildAgeLimit,
            property.MaxFreeChildren, property.ChildPrice, await resolver.GetGlobalDefaultsAsync(ct)));
        var selections = selectedRoomTypeIds.Select(id => types[id]).Select(t => new GuestRoomTypeSelection(t.Id,
            new(t.MaxAdults, t.MaxChildren, t.AllowExtraGuest, t.MaxExtraGuests), 1)).ToArray();
        var authorized = (evaluationOnly || groups is { Count: > 0 } || explicitAllocations?.Any(a => a?.ApproveOverride == true) == true) &&
            await IsOverrideAuthorizedAsync(db, authorization, propertyId, actorUserId, ct);
        // Preserve selected-unit order (including interleaved NamedRooms), while enabling
        // the existing automatic allocator for every unit of an explicitly selected type.
        var approvals = groups is null ? null : selectedRoomTypeIds.Select((id, index) => new {
            Index = index, Group = groups.SingleOrDefault(group => group.RoomTypeId == id)
        }).Where(item => item.Group is not null).Select(item => new ManualRoomGroupOverride(
            item.Index, item.Group!.Reason, item.Group.OwnerGuestSafetyConfirmed)).ToArray();
        var result = GuestRoomAllocator.ValidateManualAllocation(rules, adults, childAges, selections, explicitAllocations,
            authorized, evaluationOnly, approvals);
        if (!evaluationOnly) return result;
        var contributors = GuestRoomAllocator.FindOverrideContributors(rules, adults, childAges, selections, authorized);
        if (contributors.Count > 0 && result.IsValid)
            contributors = contributors.Concat(result.Units.Where(unit => unit.Occupancy.Status == OccupancyAllocationStatus.Exceptional)
                .Select(unit => selectedRoomTypeIds[unit.SelectedRoomIndex])).Distinct().ToArray();
        return result with { OverrideContributingRoomTypeIds = contributors };
    }

    internal static async Task EnsureAccessAsync(KoochDbContext db, IPropertyAuthorizationService authorization,
        int propertyId, int actorUserId, bool requiresOverride, CancellationToken ct)
    {
        if (!await IsAdminAsync(db, actorUserId, ct) ||
            !await authorization.HasPropertyPermissionAsync(actorUserId, propertyId, "bookings.create", ct) ||
            requiresOverride && !await IsOverrideAuthorizedAsync(db, authorization, propertyId, actorUserId, ct))
            throw new UnauthorizedAccessException("مجوز تخصیص یا استثنای ظرفیت این اقامتگاه را ندارید.");
    }

    internal static async Task CaptureAsync(KoochDbContext db, IPropertyAuthorizationService authorization,
        Reservation reservation, int adults, IReadOnlyList<int> childAges, string reason,
        bool ownerGuestSafetyConfirmed, int actorUserId, CancellationToken ct = default,
        string? referencePricingBasis = null)
    {
        if (db.Entry(reservation).State != EntityState.Added || reservation.Source != ReservationSource.AdminCreated ||
            reservation.OccupancyOverrideSnapshotJson is not null)
            throw new InvalidOperationException("Occupancy overrides can only be captured once on new manual reservations.");
        if (!await IsOverrideAuthorizedAsync(db, authorization, reservation.PropertyId, actorUserId, ct))
            throw new UnauthorizedAccessException("مجوز استثنای ظرفیت این اقامتگاه را ندارید.");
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
            ownerGuestSafetyConfirmed, actorUserId, DateTime.UtcNow, referencePricingBasis);
        Validate(snapshot);
        reservation.OccupancyOverrideSnapshotJson = JsonSerializer.Serialize(snapshot);
    }

    internal static Snapshot Read(string json) => JsonSerializer.Deserialize<Snapshot>(json)
        ?? throw new InvalidOperationException("Invalid occupancy override snapshot.");

    internal static ReservationOccupancyResponse? ToOperational(string? json)
    {
        if (json is null) return null;
        var saved = Read(json);
        return new(saved.Adults, saved.ChildAges.Length, new(saved.OriginalLimits.MaxAdults,
            saved.OriginalLimits.MaxChildren, saved.OriginalLimits.AllowExtraGuest, saved.OriginalLimits.MaxExtraGuests),
            saved.AdditionalAdultEquivalentGuests);
    }

    internal static ReservationOccupancyResponse? ToGuest(string? json)
    {
        if (json is null) return null;
        var saved = Read(json);
        return new(saved.Adults, saved.ChildAges.Length);
    }

    internal static ReservationOccupancyAdminResponse? ToAdmin(string? json, decimal referenceAmount, decimal finalAmount)
    {
        if (json is null) return null;
        var saved = Read(json);
        // Older snapshots used base-only pricing. Never relabel their saved reference.
        return new(saved.Reason, saved.ActorUserId, saved.CapturedAtUtc, saved.OwnerGuestSafetyConfirmed,
            saved.ReferencePricingBasis ?? "BaseStayRate", referenceAmount, finalAmount);
    }

    internal static void Validate(Snapshot snapshot)
    {
        if (snapshot.Version != 1 || snapshot.Adults is < 1 or > 100 || snapshot.ChildAges is null ||
            snapshot.ChildAges.Length > 100 || snapshot.OriginalLimits is null || snapshot.ChildRules is null ||
            !snapshot.OwnerGuestSafetyConfirmed || string.IsNullOrWhiteSpace(snapshot.Reason) || snapshot.Reason.Length > 100 ||
            snapshot.ActorUserId <= 0 || snapshot.CapturedAtUtc.Kind != DateTimeKind.Utc)
            throw new InvalidOperationException("تخصیص واقعی، دلیل و تأیید هماهنگی مالک و مهمان و اقامت قانونی و ایمن لازم است.");
        var evaluation = ChildOccupancyEvaluator.EvaluateManualUnit(snapshot.ChildRules, snapshot.OriginalLimits,
            snapshot.Adults, snapshot.ChildAges, approvedOverride: true);
        var result = evaluation.StandardResult;
        if (evaluation.Status != OccupancyAllocationStatus.Exceptional || snapshot.AdditionalAdultEquivalentGuests != 1 ||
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

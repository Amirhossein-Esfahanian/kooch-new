using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ReservationOccupancyOverrideTests
{
    [Fact]
    public async Task AllocationValidation_IsReadOnly_AdminPropertyScoped_AndRequiresExplicitOverrideGrant()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var db = h.DbContext;
        var type = await db.RoomTypes.SingleAsync(t => t.Id == 20);
        type.MaxAdults = 2; type.AllowExtraGuest = false;
        db.Users.Add(new User { Id = 8, Role = UserRole.AdminAssistant, FirstName = "Test", LastName = "Admin", IsActive = true });
        var access = new UserPropertyAccess { UserId = 8, PropertyId = 10,
            PropertyRole = PropertyUserRole.Manager, PermissionMatrixJson = Matrix(false) };
        db.UserPropertyAccesses.Add(access);
        db.UserPermissions.Add(new UserPermission { UserId = 8, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        await db.SaveChangesAsync();
        var authorization = new PropertyAccessService(db);
        ExplicitRoomGuestAllocation[] allocations = [new(0, 20, 3, [], true, "هماهنگی", true)];
        async Task<ManualGuestAllocationResult> Validate(int actor = 8, int property = 10, int roomType = 20) =>
            await ReservationOccupancyOverride.ValidateAllocationAsync(db, authorization, property, actor, 3, [], [roomType], allocations);
        var denied = await Validate();
        Assert.Contains(denied.Errors, e => e.Reason == ManualAllocationFailure.PermissionDenied);
        Assert.Equal(OccupancyAllocationStatus.Normal, (await ReservationOccupancyOverride.ValidateAllocationAsync(
            db, authorization, 10, 8, 2, [], [20])).Status);
        access.PermissionMatrixJson = Matrix(true);
        await db.SaveChangesAsync();
        var approved = await Validate();
        Assert.Equal(OccupancyAllocationStatus.Exceptional, approved.Status);
        Assert.Equal(3, Assert.Single(approved.Rooms).Adults);
        Assert.False((await Validate(property: 11)).IsValid);
        Assert.Equal(ManualAllocationFailure.UnitMismatch, Assert.Single((await Validate(roomType: 999)).Errors).Reason);
        Assert.False((await Validate(actor: 2)).IsValid);
        access.IsActive = false;
        await db.SaveChangesAsync();
        Assert.False((await Validate()).IsValid);
        Assert.DoesNotContain(db.ChangeTracker.Entries(), e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted);
        Assert.Empty(await db.Reservations.ToListAsync());

        static string Matrix(bool allow) => JsonSerializer.Serialize(new PermissionMatrixDto {
            ["Bookings"] = new() { Create = true, OverrideOccupancy = allow } });
    }

    private static ReservationOccupancyOverride.Snapshot Valid() => new(1, 2, [3, 10, 16],
        new(2, 2, false, 0), new(4, 5, 12, 1), 1, 1, 1, 1, "هماهنگی انجام شد", true, 1, DateTime.UtcNow);

    [Fact]
    public void Snapshot_ReferencePricingPreservesHistoricalBaseOnlyMeaning()
    {
        // A historical JSON payload has no pricing-basis marker.
        var historical = JsonSerializer.SerializeToNode(Valid())!;
        historical.AsObject().Remove("ReferencePricingBasis");
        Assert.Equal("BaseStayRate", ReservationOccupancyOverride.ToAdmin(historical.ToJsonString(), 200, 150)!.ReferencePricingBasis);
        var current = Valid() with { ReferencePricingBasis = ReservationOccupancyOverride.CurrentReferencePricingBasis };
        Assert.Equal("BaseStayWithGuestCharges", ReservationOccupancyOverride.ToAdmin(JsonSerializer.Serialize(current), 300, 250)!.ReferencePricingBasis);
    }

    [Fact]
    public void Snapshot_PreservesActualAgesClassificationsAndLimits_IndependentlyOfPrice()
    {
        var snapshot = Valid();
        ReservationOccupancyOverride.Validate(snapshot);
        var read = ReservationOccupancyOverride.Read(JsonSerializer.Serialize(snapshot));
        Assert.Equal(snapshot.ChildAges, read.ChildAges);
        Assert.Equal(2, read.Adults);
        Assert.Equal(1, read.AdultEquivalentChildren);
        Assert.Equal(1, read.FreeChildren);
        Assert.Equal(1, read.ChildRateChildren);
        Assert.Equal(snapshot.OriginalLimits, read.OriginalLimits);
        Assert.DoesNotContain("FinalAmount", JsonSerializer.Serialize(read));
        Assert.DoesNotContain("ManualAdjustment", JsonSerializer.Serialize(read));
    }

    [Fact]
    public void Snapshot_RejectsTwoExtraGuests_ChildCapacityIncrease_AndMissingConsentOrReason()
    {
        var value = Valid();
        foreach (var invalid in new[] {
            value with { Adults = 3, AdditionalAdultEquivalentGuests = 2 },
            value with { OriginalLimits = new(2, 1, false, 0) },
            value with { OwnerGuestSafetyConfirmed = false }, value with { Reason = " " },
            value with { Reason = new string('x', 101) }, value with { Adults = 1 },
            value with { ChildAges = [18] }, value with { FreeChildren = 0 } })
            Assert.Throws<InvalidOperationException>(() => ReservationOccupancyOverride.Validate(invalid));
    }

    [Fact]
    public async Task Capture_IsNewManualOnly_Immutable_AndUsesExistingAudit()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var type = await h.DbContext.RoomTypes.SingleAsync(t => t.Id == 20);
        type.MaxAdults = 2; type.AllowExtraGuest = false;
        await h.DbContext.SaveChangesAsync();
        var reservation = new Reservation { PropertyId = 10, RoomTypeId = 20, ClientId = 1,
            Source = ReservationSource.AdminCreated, AdultCount = 3, Currency = "IRR" };
        h.DbContext.Reservations.Add(reservation);
        await ReservationOccupancyOverride.CaptureAsync(h.DbContext, new PropertyAccessService(h.DbContext),
            reservation, 3, [], " هماهنگی ", true, 1);
        var original = reservation.OccupancyOverrideSnapshotJson;
        await Assert.ThrowsAsync<InvalidOperationException>(() => ReservationOccupancyOverride.CaptureAsync(
            h.DbContext, new PropertyAccessService(h.DbContext), reservation, 3, [], "دوباره", true, 1));
        await h.DbContext.SaveChangesAsync();
        ReservationOccupancyOverride.AddAudit(reservation, new AuditLogService(h.DbContext,
            new PermissionService(h.DbContext, new PropertyAccessService(h.DbContext))));
        await h.DbContext.SaveChangesAsync();
        Assert.Equal(AuditAction.ReservationOccupancyOverridden,
            (await h.DbContext.AuditLogs.SingleAsync()).Action);
        type.MaxAdults = 8;
        await h.DbContext.SaveChangesAsync();
        Assert.Equal(original, reservation.OccupancyOverrideSnapshotJson);
        reservation.OccupancyOverrideSnapshotJson = null;
        await Assert.ThrowsAsync<InvalidOperationException>(() => h.DbContext.SaveChangesAsync());
    }

    [Fact]
    public async Task MissingHistoricalSnapshot_RemainsNull_AndCannotBeAddedLater()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var reservation = await h.AddReservationAsync(ReservationStatus.Pending);
        Assert.Null(reservation.OccupancyOverrideSnapshotJson);
        reservation.OccupancyOverrideSnapshotJson = JsonSerializer.Serialize(Valid());
        await Assert.ThrowsAsync<InvalidOperationException>(() => h.DbContext.SaveChangesAsync());
    }

    [Fact]
    public async Task Foundation_DoesNotEnableOverCapacityQuotes_OrOnlineSnapshots()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var type = await h.DbContext.RoomTypes.SingleAsync(t => t.Id == 20);
        type.MaxAdults = 2; type.AllowExtraGuest = false;
        await h.DbContext.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => h.Service.PreviewManualBookingPriceAsync(new()
        {
            PropertyId = 10, RoomTypeId = 20, RoomIds = [30], RoomCount = 1,
            ForManualCreation = true, Adults = 3, CheckInDate = h.CheckIn, CheckOutDate = h.CheckOut
        }));
        h.DbContext.Reservations.Add(new Reservation { Source = ReservationSource.Website,
            OccupancyOverrideSnapshotJson = JsonSerializer.Serialize(Valid()) });
        await Assert.ThrowsAsync<InvalidOperationException>(() => h.DbContext.SaveChangesAsync());
    }

    [Fact]
    public void MigrationModel_IsConsistent_WithoutDatabaseAccess()
    {
        using var db = new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
            .UseSqlServer("Server=127.0.0.1,1;Database=DesignOnly;Integrated Security=true;TrustServerCertificate=true").Options);
        Assert.False(db.Database.HasPendingModelChanges());
        var property = db.Model.FindEntityType(typeof(Reservation))!.FindProperty(nameof(Reservation.OccupancyOverrideSnapshotJson))!;
        Assert.True(property.IsNullable);
        Assert.Equal(4000, property.GetMaxLength());
    }
}

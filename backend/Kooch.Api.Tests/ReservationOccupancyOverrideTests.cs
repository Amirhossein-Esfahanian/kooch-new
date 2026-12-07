using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ReservationOccupancyOverrideTests
{
    private static ReservationOccupancyOverride.Snapshot Valid() => new(1, 2, [3, 10, 16],
        new(2, 2, false, 0), new(4, 5, 12, 1), 1, 1, 1, 1, "هماهنگی انجام شد", true, 1, DateTime.UtcNow);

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

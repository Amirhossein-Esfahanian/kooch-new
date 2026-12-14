using System.Text.Json;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class InventoryReservationSummaryTests
{
    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)]
    [InlineData(InventoryMode.NamedRooms)]
    public async Task RelevantUnitsAreUniqueAndMatchEffectiveClaims(InventoryMode mode)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        (await h.DbContext.RoomTypes.FindAsync(20))!.InventoryMode = mode;
        if (mode == InventoryMode.NamedRooms)
            h.DbContext.Rooms.Add(new Room { Id = 32, RoomTypeId = 20, Name = "Second named room", IsActive = true });
        var first = await h.AddReservationAsync(ReservationStatus.Confirmed);
        var second = await h.AddReservationAsync(ReservationStatus.Paid, roomId: mode == InventoryMode.NamedRooms ? 32 : null);
        var sibling = await h.AddReservationAsync(ReservationStatus.Confirmed, roomId: 31, roomTypeId: 21);
        var order = new BookingSession { SessionCode = "O-CLAIMS", PropertyId = 10, ClientId = 1,
            Currency = "IRR", Reservations = [first, second, sibling] };
        h.DbContext.BookingSessions.Add(order);
        await h.DbContext.SaveChangesAsync();
        await h.AddReservationAsync(ReservationStatus.Cancelled);
        await h.AddReservationAsync(ReservationStatus.PendingApproval);
        await h.AddReservationAsync(ReservationStatus.PaymentExpired);
        await h.AddReservationAsync(ReservationStatus.Rejected);
        await h.AddReservationAsync(ReservationStatus.CapacityLost);
        var result = await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, h.Owner);
        Assert.Equal(new[] { first.Id, second.Id }, result.Reservations.Select(row => row.ReservationId));
        Assert.All(result.Reservations, row => {
            Assert.Equal(1, row.ClaimedQuantity);
            Assert.Equal("Test Guest", row.GuestDisplayName);
            Assert.Equal(h.CheckIn, row.CheckInDate);
            Assert.Equal(h.CheckOut, row.CheckOutDate);
        });
        var effective = (await h.EffectiveAvailability.GetRangeAsync([20], h.CheckIn, h.CheckOut))[20];
        Assert.Equal(effective.Nights[h.CheckIn].ClaimedCapacity, result.ClaimedCapacity);
        Assert.Equal(result.Reservations.Select(row => row.ReservationId).Distinct().Count(), effective.Nights[h.CheckIn].ReservationCount);
        if (mode == InventoryMode.NamedRooms)
            Assert.Equal(new[] { 30, 32 }, effective.ClaimedRoomIds.Order().ToArray());
        Assert.Equal(2, result.ClaimedCapacity);
        Assert.Equal(0, (await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckOut, h.Owner)).ClaimedCapacity);
        Assert.Empty((await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn.AddDays(-1), h.Owner)).Reservations);
    }

    [Fact]
    public async Task PendingReviewDoesNotDuplicateClaimsOrTriggerExpiration()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var deadline = DateTime.UtcNow.AddHours(1);
        var reservation = await h.AddReservationAsync(ReservationStatus.ApprovedAwaitingPayment, paymentExpiresAtUtc: deadline);
        for (var index = 0; index < 2; index++)
            h.DbContext.Payments.Add(new Payment { ReservationId = reservation.Id, Amount = 100,
                Currency = "IRR", Channel = PaymentChannel.Manual, Status = PaymentStatus.Pending,
                ManualDetails = new ManualPaymentDetails { VerificationStatus = ManualPaymentVerificationStatus.PendingVerification } });
        await h.DbContext.SaveChangesAsync();
        Assert.All(await h.DbContext.Payments.Include(payment => payment.ManualDetails).ToListAsync(),
            payment => Assert.True(ManualPaymentReviewProtection.Protects(reservation, payment, payment.ManualDetails!, deadline.AddHours(1))));
        var result = await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, h.SuperAdmin);
        Assert.Single(result.Reservations);
        Assert.Equal(1, result.ClaimedCapacity);
        // Even a stale awaiting-payment row must be read exactly as the inventory service reads it.
        reservation.PaymentExpiresAtUtc = DateTime.UtcNow.AddDays(-2);
        await h.DbContext.SaveChangesAsync();
        Assert.Single((await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, h.SuperAdmin)).Reservations);
        Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, reservation.Status);
        Assert.DoesNotContain(h.DbContext.ChangeTracker.Entries(), entry => entry.State != EntityState.Unchanged);
    }

    [Fact]
    public async Task NamesUseSavedTravelerAndNeverCreatingAdmin()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var reservation = await h.AddReservationAsync(ReservationStatus.Confirmed);
        reservation.TravelerSnapshotKind = 1;
        reservation.TravelerFirstNameSnapshot = "Saved";
        reservation.TravelerLastNameSnapshot = "Traveler";
        await h.DbContext.SaveChangesAsync();
        Assert.Equal("Saved Traveler", Assert.Single((await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, h.Owner)).Reservations).GuestDisplayName);
        reservation.TravelerFirstNameSnapshot = null;
        reservation.TravelerLastNameSnapshot = null;
        await h.DbContext.SaveChangesAsync();
        Assert.Null(Assert.Single((await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, h.Owner)).Reservations).GuestDisplayName);
        reservation.TravelerSnapshotKind = null;
        reservation.GuestId = null;
        reservation.Guest = null;
        await h.DbContext.SaveChangesAsync();
        Assert.Null(Assert.Single((await h.Service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, h.Owner)).Reservations).GuestDisplayName);
        Assert.Equal(new[] { "CheckInDate", "CheckOutDate", "ClaimedQuantity", "GuestDisplayName", "ReservationId", "ReservationNumber", "Status" },
            typeof(InventoryReservationSummary).GetProperties().Select(property => property.Name).Order().ToArray());
    }

    [Theory]
    [InlineData(UserRole.Client, true, true, true)]
    [InlineData(UserRole.Client, false, true, false)]
    [InlineData(UserRole.AdminAssistant, true, true, true)]
    [InlineData(UserRole.AdminAssistant, false, true, false)]
    [InlineData(UserRole.AdminAssistant, true, false, false)]
    [InlineData(UserRole.SuperAdmin, false, false, true)]
    public async Task RealPropertyPermissionsRestrictReservationReads(UserRole role, bool bookingsView, bool platformPermission, bool allowed)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var owner = role == UserRole.Client && bookingsView;
        var actor = (UserId: role == UserRole.SuperAdmin ? 1 : owner ? 2 : 3, Role: role);
        (await h.DbContext.Users.FindAsync(actor.UserId))!.Role = role;
        h.DbContext.Properties.Add(new Property { Id = 11, OwnerId = 1, DestinationId = 1,
            Name = "Other property", Slug = "other-property", Description = "Other", Address = "Other",
            City = "Kashan", Country = "Iran", Status = PropertyStatus.Approved });
        var matrix = PropertyPermissionMatrixDefaults.CreateEmpty();
        matrix["Bookings"].View = bookingsView;
        matrix["Inventory"].Edit = true;
        h.DbContext.UserPropertyAccesses.Add(new UserPropertyAccess { UserId = actor.UserId, PropertyId = 10,
            PropertyRole = owner ? PropertyUserRole.PropertyOwner : PropertyUserRole.Reception,
            PermissionMatrixJson = JsonSerializer.Serialize(owner ? PropertyPermissionMatrixDefaults.CreateOwner() : matrix) });
        if (role == UserRole.AdminAssistant && platformPermission)
            h.DbContext.UserPermissions.AddRange(
                new UserPermission { UserId = actor.UserId, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true },
                new UserPermission { UserId = actor.UserId, PermissionKey = PermissionKey.ManageAvailability, IsAllowed = true });
        await h.AddReservationAsync(ReservationStatus.Confirmed);
        var access = new PropertyAccessService(h.DbContext);
        var service = new ReservationService(h.DbContext, new StubReservationAvailabilityService(), new StubReservationPricingService(),
            new StubReservationNumberGenerator(), h.Notifications, new RecordingReservationNotificationDispatcher(), h.AuditLogService,
            new PermissionService(h.DbContext, access), access, new ReservationStatusWorkflow(), h.EffectiveAvailability, new TestHostEnvironment());
        if (allowed)
            Assert.Single((await service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, actor)).Reservations);
        else
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetInventoryReservationSummariesAsync(10, 20, h.CheckIn, actor));
        if (role != UserRole.SuperAdmin)
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetInventoryReservationSummariesAsync(11, 20, h.CheckIn, actor));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => service.GetInventoryReservationSummariesAsync(10, 999, h.CheckIn, h.SuperAdmin));
    }

    [Fact]
    public async Task RoomTypeCannotBeReadThroughAnotherProperty()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        await Assert.ThrowsAsync<KeyNotFoundException>(() => h.Service.GetInventoryReservationSummariesAsync(11, 20, h.CheckIn, h.SuperAdmin));
    }
}

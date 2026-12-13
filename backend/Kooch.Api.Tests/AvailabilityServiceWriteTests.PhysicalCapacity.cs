using Kooch.Api.Data;
using Kooch.Api.Dtos.Properties;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;
using System.Text.Json;
using Kooch.Api.Filters;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;

namespace Kooch.Api.Tests;

public sealed partial class AvailabilityServiceWriteTests
{
    private static RoomTypeService PhysicalWriter(KoochDbContext db, bool allowed = true) => new(db,
        new Access(allowed), new AuditLogService(db, null!), new EffectiveAvailabilityService(db));
    private static UpdateRoomTypeRequest PhysicalRequest(int count) => new()
        { Name = "Room", RoomKind = RoomKind.Double, MaxAdults = 2, TotalInventory = count, IsActive = false };
    private static async Task<RoomPhysicalCapacityConflictException> PhysicalPreview(KoochDbContext db, UpdateRoomTypeRequest request) =>
        await Assert.ThrowsAsync<RoomPhysicalCapacityConflictException>(() => PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, request));

    [Theory]
    [InlineData(6, 1)] [InlineData(2, 1)] [InlineData(4, 1)]
    public async Task PhysicalCapacity_IncreaseOrSafeReductionNeverExpandsDailyInventory(int target, int configured)
    {
        await using var db = Open(); await Seed(db, configured: configured);
        var result = await PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, PhysicalRequest(target));
        Assert.Equal(target, result.TotalInventory);
        Assert.Equal(configured, (await db.Availabilities.SingleAsync()).AvailableCount);
        Assert.Single(db.Reservations); Assert.Single(db.Availabilities);
    }

    [Theory]
    [InlineData(ReservationStatus.ApprovedAwaitingPayment)]
    [InlineData(ReservationStatus.Confirmed)] [InlineData(ReservationStatus.Paid)]
    public async Task PhysicalCapacity_ReductionBelowPerNightClaimsIsNotConfirmable(ReservationStatus status)
    {
        await using var db = Open(); await Seed(db, configured: 4, claims: 2);
        foreach (var row in db.Reservations) row.Status = status;
        await db.SaveChangesAsync();
        var error = await PhysicalPreview(db, PhysicalRequest(1));
        Assert.False(error.Preview.CanApply);
        Assert.Equal("PhysicalCapacityClaimsConflict", error.Code);
        Assert.Equal(2, error.Preview.MinimumRequiredPhysicalCapacity);
        Assert.Null(Assert.Single(error.Preview.Items).PermittedConfiguredCapacity);
        Assert.Equal(4, (await db.RoomTypes.SingleAsync()).TotalInventory);
        Assert.Empty(db.AuditLogs);
    }

    [Fact]
    public async Task PhysicalCapacity_ClaimsOnDifferentDatesAreIndependentAndMissingDaysStayMissing()
    {
        await using var db = Open(); await Seed(db, configured: 1);
        db.Reservations.Add(Reservation(2, Day.AddDays(1)));
        await db.SaveChangesAsync();
        await PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, PhysicalRequest(1));
        Assert.Single(db.Availabilities); Assert.Equal(2, await db.Reservations.CountAsync());
    }

    [Fact]
    public async Task PhysicalCapacity_ConfirmedReductionPreservesHistoryLowerAllocationsSalesModesAndReservations()
    {
        await using var db = Open(); await Seed(db, configured: 4);
        var row = await db.Availabilities.SingleAsync(); row.Status = AvailabilityStatus.OnRequest; row.IsClosed = true;
        var past = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-2));
        db.Availabilities.AddRange(new Availability { RoomTypeId = 20, Date = past, AvailableCount = 4, Status = AvailabilityStatus.Available },
            new Availability { RoomTypeId = 20, Date = Day.AddDays(1), AvailableCount = 1, Status = AvailabilityStatus.OnRequest });
        await db.SaveChangesAsync();
        var before = db.Reservations.Local.Select(item => (item.Id, item.Status, item.FinalAmount, item.CheckInDate)).ToArray();
        var request = PhysicalRequest(2);
        var error = await PhysicalPreview(db, request);
        Assert.Equal(2, Assert.Single(error.Preview.Items).PermittedConfiguredCapacity);
        Assert.Equal(4, row.AvailableCount); Assert.Empty(db.AuditLogs); // Cancelled review has written nothing.
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = error.Preview.ReviewHash;
        await PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, request);
        Assert.Equal(2, row.AvailableCount); Assert.True(row.IsClosed); Assert.Equal(AvailabilityStatus.OnRequest, row.Status);
        Assert.Equal(4, (await db.Availabilities.SingleAsync(item => item.Date == past)).AvailableCount);
        Assert.Equal(1, (await db.Availabilities.SingleAsync(item => item.Date == Day.AddDays(1))).AvailableCount);
        Assert.Equal(before, db.Reservations.Local.Select(item => (item.Id, item.Status, item.FinalAmount, item.CheckInDate)).ToArray());
        Assert.Single(db.AuditLogs.Where(item => item.Action == AuditAction.InventoryChanged));
        Assert.Single(db.AuditLogs.Where(item => item.Action == AuditAction.RoomCapacityChanged));
    }

    [Fact]
    public async Task PhysicalCapacity_ProtectedPendingReviewStillClaimsCapacityWithoutDoubleCounting()
    {
        await using var db = Open(); await Seed(db, configured: 2, claims: 1);
        var reservation = await db.Reservations.SingleAsync();
        var reviewTime = DateTime.UtcNow.AddHours(2);
        reservation.PaymentExpiresAtUtc = reviewTime.AddHours(-1);
        db.Payments.Add(new Payment { Id = 50, ReservationId = reservation.Id, Channel = PaymentChannel.Manual,
            Amount = 100, Status = PaymentStatus.Pending,
            ManualDetails = new ManualPaymentDetails { VerificationStatus = ManualPaymentVerificationStatus.PendingVerification,
                SubmittedAtUtc = DateTime.UtcNow.AddHours(-2) } });
        // Expiration/review policy retains ApprovedAwaitingPayment while protected; its hold is the same claim.
        await db.SaveChangesAsync();
        var error = await PhysicalPreview(db, PhysicalRequest(0));
        var payment = await db.Payments.Include(item => item.ManualDetails).SingleAsync();
        Assert.True(ManualPaymentReviewProtection.Protects(reservation, payment, payment.ManualDetails!, reviewTime));
        Assert.Equal(1, error.Preview.MinimumRequiredPhysicalCapacity);
        Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, reservation.Status);
    }

    [Fact]
    public async Task PhysicalCapacity_ChangedClaimsOrIntentRequireFreshConfirmationAndReplayCannotReadjust()
    {
        await using var db = Open(); await Seed(db, configured: 4);
        var request = PhysicalRequest(2); var preview = await PhysicalPreview(db, request);
        request.ConfirmAdjustedCapacity = true; request.AdjustmentReviewHash = preview.Preview.ReviewHash;
        db.Reservations.Add(Reservation(2, Day)); await db.SaveChangesAsync();
        var stale = await PhysicalPreview(db, request);
        Assert.True(stale.IsStale); Assert.Equal(4, (await db.Availabilities.SingleAsync()).AvailableCount);
        request.AdjustmentReviewHash = stale.Preview.ReviewHash;
        request.Name = "Changed intent";
        Assert.True((await PhysicalPreview(db, request)).IsStale);
        request.Name = "Room";
        await PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, request);
        Assert.True((await PhysicalPreview(db, request)).IsStale);
        Assert.Single(db.AuditLogs.Where(item => item.Action == AuditAction.InventoryChanged));
    }

    [Theory]
    [InlineData(InventoryMode.NamedRooms)] [InlineData(InventoryMode.TypeBasedInventory)]
    public async Task PhysicalCapacity_PreservesInventoryModelAndNamedRooms(InventoryMode mode)
    {
        await using var db = Open(); await Seed(db, mode: mode);
        db.Rooms.Add(new Room { Id = 50, RoomTypeId = 20, Name = "A", IsActive = true }); await db.SaveChangesAsync();
        await PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, PhysicalRequest(2));
        Assert.Equal(mode, (await db.RoomTypes.SingleAsync()).InventoryMode); Assert.Single(db.Rooms);
        if (mode == InventoryMode.NamedRooms)
            await Assert.ThrowsAsync<ArgumentException>(() => PhysicalWriter(db).UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 20, PhysicalRequest(0)));
        Assert.Single(db.Rooms);
    }

    [Fact]
    public async Task PhysicalCapacity_RequiresPropertyPermissionBeforePreviewOrWrites()
    {
        await using var db = Open(); await Seed(db, configured: 4);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => PhysicalWriter(db, false)
            .UpdateRoomTypeAsync(1, UserRole.AdminAssistant, 20, PhysicalRequest(2)));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => PhysicalWriter(db)
            .UpdateRoomTypeAsync(1, UserRole.SuperAdmin, 999, PhysicalRequest(2)));
        Assert.Empty(db.AuditLogs); Assert.Equal(4, (await db.RoomTypes.SingleAsync()).TotalInventory);
    }

    [Fact]
    public async Task PhysicalCapacity_RealMembershipCannotCrossPropertiesOrBypassInventoryPermission()
    {
        await using var db = Open();
        var own = await PropertyApprovalTestData.SeedAsync(db);
        var other = await PropertyApprovalTestData.SeedAsync(db);
        var access = new PropertyAccessService(db);
        var writer = new RoomTypeService(db, access, new AuditLogService(db, null!));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => writer.UpdateRoomTypeAsync(own.OwnerId,
            UserRole.Client, other.RoomTypeId, PhysicalRequest(1)));
        var staff = new User { FirstName = "Staff", LastName = "Rooms", IsActive = true, Role = UserRole.Client };
        var matrix = PropertyPermissionMatrixDefaults.CreateEmpty(); matrix["Rooms"].View = true; matrix["Rooms"].Edit = true;
        db.UserPropertyAccesses.Add(new UserPropertyAccess { User = staff, PropertyId = own.PropertyId,
            PropertyRole = PropertyUserRole.Custom, Status = PropertyUserStatus.Active, IsActive = true,
            PermissionMatrixJson = JsonSerializer.Serialize(matrix) });
        db.Availabilities.Add(new() { RoomTypeId = own.RoomTypeId, Date = Day, AvailableCount = 2, Status = AvailabilityStatus.Available });
        await db.SaveChangesAsync();
        Assert.True(await access.CanManageRoomsAsync(staff.Id, UserRole.Client, own.PropertyId));
        Assert.False(await access.CanManageAvailabilityAsync(staff.Id, UserRole.Client, own.PropertyId));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => writer.UpdateRoomTypeAsync(staff.Id,
            UserRole.Client, own.RoomTypeId, PhysicalRequest(1)));
        Assert.Empty(db.AuditLogs);
        Assert.All(await db.RoomTypes.ToArrayAsync(), room => Assert.Equal(2, room.TotalInventory));
    }

    [Theory]
    [InlineData(false, 400, "PhysicalCapacityAdjustmentRequired")]
    [InlineData(true, 409, "PhysicalCapacityAdjustmentChanged")]
    public void PhysicalCapacity_ErrorContractReturnsStructuredFreshPreview(bool stale, int status, string code)
    {
        var preview = new RoomPhysicalCapacityPreview { PropertyId = 10, RoomTypeId = 20, CanApply = true };
        var context = new ExceptionContext(new ActionContext(new DefaultHttpContext(), new RouteData(), new ActionDescriptor()), [])
            { Exception = new RoomPhysicalCapacityConflictException(preview, stale) };
        new ApiExceptionFilter().OnException(context);
        var response = Assert.IsType<ObjectResult>(context.Result);
        Assert.Equal(status, response.StatusCode);
        var body = JsonSerializer.SerializeToElement(response.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Equal(code, body.GetProperty("code").GetString());
        Assert.Equal(20, body.GetProperty("preview").GetProperty("roomTypeId").GetInt32());
    }
}

using Kooch.Api.Data;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AvailabilityServiceWriteTests
{
    private static readonly DateOnly Day = new(2035, 4, 1);
    private static KoochDbContext Open() => new(new DbContextOptionsBuilder<KoochDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
    private static AvailabilityService Service(KoochDbContext db, bool allowed = true) => new(db,
        new Access(allowed), new AuditLogService(db, null!), new EffectiveAvailabilityService(db));

    private static async Task Seed(KoochDbContext db, int physical = 4, int configured = 1, int claims = 1,
        InventoryMode mode = InventoryMode.TypeBasedInventory)
    {
        db.Properties.Add(new Property { Id = 10, Name = "Property", Slug = "property" });
        db.RoomTypes.Add(new RoomType { Id = 20, PropertyId = 10, Name = "Room", Slug = "room",
            TotalInventory = physical, InventoryMode = mode, IsActive = true, MaxAdults = 2 });
        db.Availabilities.Add(new Availability { Id = 30, RoomTypeId = 20, Date = Day,
            AvailableCount = configured, Status = AvailabilityStatus.Available });
        for (var index = 0; index < claims; index++) db.Reservations.Add(Reservation(index + 1, Day));
        await db.SaveChangesAsync();
    }
    private static Reservation Reservation(int id, DateOnly day) => new()
    {
        Id = id, RoomTypeId = 20, PropertyId = 10, ClientId = 1, ReservationNumber = $"R-{id}",
        CheckInDate = day, CheckOutDate = day.AddDays(1), AdultCount = 1,
        Status = ReservationStatus.ApprovedAwaitingPayment, TotalPrice = 100, FinalAmount = 100
    };
    private static UpsertInventoryRequest Update(int remaining, bool? closed = null) => new()
        { RoomTypeId = 20, Date = Day, RemainingCapacity = remaining, IsClosed = closed };

    [Theory]
    [InlineData(4, 1, 1, 3, 4)]
    [InlineData(10, 2, 2, 2, 4)]
    [InlineData(4, 4, 1, 0, 1)]
    public async Task SellableIsAddedToAuthoritativeClaimsAndAudited(int physical, int configured, int claims, int sellable, int result)
    {
        await using var db = Open(); await Seed(db, physical, configured, claims);
        var before = db.Reservations.Local.Select(row => (row.Id, row.Status, row.CheckInDate, row.FinalAmount)).ToArray();
        var response = await Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(sellable));
        Assert.Equal(result, response.ConfiguredCapacity);
        Assert.Equal(claims, response.ClaimedCapacity);
        Assert.Equal(sellable, response.AvailableCount);
        Assert.False(response.IsClosed);
        Assert.Equal(AvailabilityStatus.Available, response.ConfiguredStatus);
        Assert.Equal(before, db.Reservations.Local.Select(row => (row.Id, row.Status, row.CheckInDate, row.FinalAmount)).ToArray());
        var audit = Assert.Single(db.AuditLogs);
        Assert.Equal(AuditAction.InventoryChanged, audit.Action);
        Assert.Equal(10, audit.PropertyId);
        Assert.Contains("AvailableCount", audit.NewValuesJson);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(4)]
    public async Task NegativeOrOverflowSellableDoesNotMutate(int remaining)
    {
        await using var db = Open(); await Seed(db);
        var operation = () => Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(remaining));
        ArgumentException error = remaining < 0
            ? await Assert.ThrowsAsync<ArgumentException>(operation)
            : await Assert.ThrowsAsync<InventoryDateValidationException>(operation);
        Assert.Contains(remaining < 0 ? "منفی" : "بیشتر", error.Message);
        Assert.Equal(1, (await db.Availabilities.SingleAsync()).AvailableCount);
        Assert.Empty(db.AuditLogs);
    }

    [Theory]
    [InlineData(0)] [InlineData(1)] [InlineData(2)] [InlineData(3)] [InlineData(4)]
    public async Task EveryLegacyWriteRouteRejectsReductionBelowClaims(int route)
    {
        await using var db = Open(); await Seed(db, configured: 3, claims: 2);
        var service = Service(db);
        var error = await Assert.ThrowsAsync<InventoryDateValidationException>(async () =>
        {
            switch (route)
            {
                case 0: await service.UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, new() { RoomTypeId = 20, Date = Day, AvailableCount = 1 }); break;
                case 1: await service.UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, 1); break;
                case 2: await service.BulkUpdateInventoryAsync(1, UserRole.SuperAdmin, 10, new() { RoomTypeId = 20, StartDate = Day, EndDate = Day, AvailableCount = 1 }); break;
                case 3: await service.BulkUpdateInventoryCellsAsync(1, UserRole.SuperAdmin, 10, new() { Items = [new() { RoomTypeId = 20, Date = Day }], AvailableCount = 1 }); break;
                default: await service.SetAsync(1, UserRole.SuperAdmin, 20, new() { StartDate = Day, EndDate = Day, AvailableCount = 1, Price = 999 }); break;
            }
        });
        Assert.Equal("InventoryBelowClaims", error.Code);
        Assert.Equal(3, (await db.Availabilities.SingleAsync()).AvailableCount);
        Assert.Equal(0, (await db.Availabilities.SingleAsync()).Price);
        Assert.Empty(db.AuditLogs);
    }

    [Fact]
    public async Task ExplicitClosurePreservesCapacityAndReopeningRecalculatesClaims()
    {
        await using var db = Open(); await Seed(db, configured: 4);
        (await db.Availabilities.SingleAsync()).Status = AvailabilityStatus.OnRequest;
        await db.SaveChangesAsync();
        var service = Service(db);
        var closed = await service.UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, new UpsertInventoryRequest { IsClosed = true });
        Assert.True(closed.IsClosed); Assert.Equal(4, closed.ConfiguredCapacity);
        Assert.Equal(AvailabilityStatus.Unavailable, closed.Status);
        Assert.Equal(AvailabilityStatus.OnRequest, closed.ConfiguredStatus);
        Assert.False((await new EffectiveAvailabilityService(db).GetRangeAsync([20], Day, Day.AddDays(1)))[20].HasCapacityForFullRange(1));
        Assert.Empty(await new ReservationAvailabilityService(db, new EffectiveAvailabilityService(db)).GetAvailableRoomsAsync(10, Day, Day.AddDays(1)));
        db.Reservations.Add(Reservation(2, Day)); await db.SaveChangesAsync();
        var opened = await service.UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30,
            new UpsertInventoryRequest { IsClosed = false });
        Assert.False(opened.IsClosed); Assert.Equal(4, opened.ConfiguredCapacity);
        Assert.Equal(2, opened.AvailableCount); Assert.Equal(AvailabilityStatus.OnRequest, opened.Status);
        Assert.Equal(2, await db.Reservations.CountAsync());
    }

    [Fact]
    public async Task CapacityChangeDoesNotImplicitlyReopenClosedSalesOrMissingDates()
    {
        await using var db = Open(); await Seed(db);
        var row = await db.Availabilities.SingleAsync(); row.IsClosed = true; row.Status = AvailabilityStatus.Unavailable;
        await db.SaveChangesAsync();
        Assert.True((await Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(2))).IsClosed);
        var missing = Update(2); missing.Date = Day.AddDays(2);
        var result = await Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, missing);
        Assert.True(result.IsClosed); Assert.Equal(AvailabilityStatus.Unavailable, result.Status);
        var closureOnly = new UpsertInventoryRequest { RoomTypeId = 20, Date = Day.AddDays(3), IsClosed = false };
        await Assert.ThrowsAsync<ArgumentException>(() => Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, closureOnly));
        Assert.Equal(2, await db.Availabilities.CountAsync());
    }

    [Fact]
    public async Task BulkUsesEachDatesClaimsAndRejectsWholeScopeBeforeMutation()
    {
        await using var db = Open(); await Seed(db, configured: 2);
        db.Availabilities.Add(new() { RoomTypeId = 20, Date = Day.AddDays(1), AvailableCount = 3, Status = AvailabilityStatus.Available });
        db.Reservations.AddRange(Reservation(2, Day.AddDays(1)), Reservation(3, Day.AddDays(1)));
        await db.SaveChangesAsync();
        var request = new BulkInventoryRequest { RoomTypeId = 20, StartDate = Day, EndDate = Day.AddDays(1), RemainingCapacity = 1 };
        await Service(db).BulkUpdateInventoryAsync(1, UserRole.SuperAdmin, 10, request);
        var rows = await db.Availabilities.OrderBy(row => row.Date).ToArrayAsync();
        Assert.Equal(new[] { 2, 3 }, rows.Select(row => row.AvailableCount));
        var audits = await db.AuditLogs.CountAsync();
        request.RemainingCapacity = 3; // First date fits, second exceeds physical capacity.
        var conflict = await Assert.ThrowsAsync<InventoryAdjustmentConflictException>(() => Service(db).BulkUpdateInventoryAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.False(conflict.IsStale);
        Assert.Equal(Day.AddDays(1), Assert.Single(conflict.Preview.Conflicts).Date);
        Assert.Equal(new[] { 2, 3 }, rows.Select(row => row.AvailableCount));
        Assert.Equal(audits, await db.AuditLogs.CountAsync());
        Assert.DoesNotContain(db.ChangeTracker.Entries<Availability>(), entry => entry.State != EntityState.Unchanged);
    }

    [Theory]
    [InlineData(0, 2)] [InlineData(5, 1)]
    public async Task InconsistentExistingInventoryIsRejectedWithoutRepair(int configured, int claims)
    {
        await using var db = Open(); await Seed(db, configured: configured, claims: claims);
        var error = await Assert.ThrowsAsync<InventoryDateValidationException>(() => Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(0)));
        Assert.Equal("InventoryInconsistentState", error.Code);
        Assert.Contains("بررسی دستی", error.Message);
        Assert.Equal(configured, (await db.Availabilities.SingleAsync()).AvailableCount);
        Assert.Empty(db.AuditLogs);
    }

    [Theory]
    [InlineData(0)] [InlineData(1)] [InlineData(2)] [InlineData(3)]
    public async Task AmbiguousIntentIsRejected(int variant)
    {
        await using var db = Open(); await Seed(db);
        var request = Update(1);
        if (variant == 0) request.AvailableCount = 2;
        if (variant == 1) { request.RemainingCapacity = null; request.Status = AvailabilityStatus.Available; }
        if (variant == 2) request.Status = AvailabilityStatus.Unavailable;
        if (variant == 3) { request.IsClosed = true; request.Status = AvailabilityStatus.Available; }
        await Assert.ThrowsAsync<ArgumentException>(() => Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, request));
        Assert.Empty(db.AuditLogs);
    }

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)] [InlineData(InventoryMode.NamedRooms)]
    public async Task ProtectedReservationIsCountedOnceAndNamedRoomRemainsOccupied(InventoryMode mode)
    {
        await using var db = Open(); await Seed(db, mode: mode);
        db.Rooms.AddRange(new Room { Id = 40, RoomTypeId = 20, Name = "A", IsActive = true },
            new Room { Id = 41, RoomTypeId = 20, Name = "B", IsActive = true });
        var reservation = await db.Reservations.SingleAsync(); reservation.RoomId = 40;
        var reviewTime = DateTime.UtcNow.AddHours(2); reservation.PaymentExpiresAtUtc = reviewTime.AddHours(-1);
        db.Payments.Add(new() { ReservationId = reservation.Id, Amount = 100, Channel = PaymentChannel.Manual,
            Status = PaymentStatus.Pending, ManualDetails = new() { VerificationStatus = ManualPaymentVerificationStatus.PendingVerification } });
        await db.SaveChangesAsync();
        var payment = await db.Payments.SingleAsync();
        Assert.True(ManualPaymentReviewProtection.Protects(reservation, payment, payment.ManualDetails!, reviewTime));
        var result = await Service(db).UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, Update(3));
        Assert.Equal(1, result.ClaimedCapacity); Assert.Equal(4, result.ConfiguredCapacity);
        var available = await new ReservationAvailabilityService(db, new EffectiveAvailabilityService(db))
            .GetAvailableRoomsAsync(10, Day, Day.AddDays(1));
        Assert.DoesNotContain(available, room => room.Id == 40);
        Assert.Contains(available, room => room.Id == 41);
    }

    [Fact]
    public async Task LegacyConfiguredCountsRemainAbsoluteAndZeroKeepsLegacyClosure()
    {
        await using var db = Open(); await Seed(db, claims: 0);
        var service = Service(db);
        await service.UpsertInventoryDayAsync(1, UserRole.SuperAdmin, 10, new() { RoomTypeId = 20, Date = Day, AvailableCount = 3 });
        Assert.Equal(3, (await db.Availabilities.SingleAsync()).AvailableCount);
        var result = await service.UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, 0);
        Assert.Equal(0, result.ConfiguredCapacity); Assert.True(result.IsClosed);
    }

    [Fact]
    public async Task AuthorizationAndPropertyScopeAreRequiredBeforeWriting()
    {
        await using var db = Open(); await Seed(db);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => Service(db, false).UpsertInventoryDayAsync(1, UserRole.AdminAssistant, 10, Update(1)));
        db.Properties.Add(new() { Id = 11, Name = "Other", Slug = "other" }); await db.SaveChangesAsync();
        await Assert.ThrowsAsync<KeyNotFoundException>(() => Service(db).UpsertInventoryDayAsync(1, UserRole.Owner, 11, Update(1)));
        Assert.Empty(db.AuditLogs);
        Assert.Equal(1, (await db.Availabilities.SingleAsync()).AvailableCount);
    }

    [Theory]
    [InlineData(true)] [InlineData(false)]
    public async Task LegacyRoutesThatAllowInactiveTypesKeepThatBehavior(bool byId)
    {
        await using var db = Open(); await Seed(db);
        (await db.RoomTypes.SingleAsync()).IsActive = false;
        await db.SaveChangesAsync();
        if (byId) await Service(db).UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, new UpsertInventoryRequest { RemainingCapacity = 2 });
        else await Service(db).SetAsync(1, UserRole.SuperAdmin, 20, new SetAvailabilityRequest
            { StartDate = Day, EndDate = Day, RemainingCapacity = 2, Price = 100 });
        Assert.Equal(3, (await db.Availabilities.SingleAsync()).AvailableCount);
    }

    [Fact]
    public async Task CombinedCapacityAndClosureIsExplicitAndUpdatesTheIdRoute()
    {
        await using var db = Open(); await Seed(db);
        var closed = await Service(db).UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, Update(2, true));
        Assert.Equal(3, closed.ConfiguredCapacity); Assert.True(closed.IsClosed);
        var reopened = await Service(db).UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, Update(1, false));
        Assert.Equal(2, reopened.ConfiguredCapacity); Assert.False(reopened.IsClosed);
        Assert.Equal(1, reopened.RemainingCapacity);
        var mismatched = Update(1); mismatched.RoomTypeId = 21;
        await Assert.ThrowsAsync<ArgumentException>(() => Service(db).UpdateInventoryDayAsync(1, UserRole.SuperAdmin, 30, mismatched));
    }

    private sealed class Access(bool allowed) : IPropertyAccessService
    {
        public Task<bool> CanManageAvailabilityAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(allowed);
        public Task<bool> CanViewAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(allowed);
        public Task<bool> CanManagePropertyAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(allowed);
        public Task<bool> CanManageRoomsAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(allowed);
        public Task<bool> CanManagePricingAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(allowed);
    }
}

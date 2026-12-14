using Kooch.Api.Data;
using Kooch.Api.Dtos.Availability;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class AvailabilityServiceMultiInventoryTests
{
    private static readonly DateOnly StartDate = new(2026, 8, 10);

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(4)]
    [InlineData(7)]
    [InlineData(10)]
    public async Task BulkUpdateStoresAnyCapacityWithinTotalInventory(int availableCapacity)
    {
        await using var dbContext = CreateContext();
        AddPropertyAndRoomType(dbContext, totalInventory: 10, roomTypeName: "دابل دلوکس");
        await dbContext.SaveChangesAsync();
        var service = CreateService(dbContext);

        var result = await service.BulkUpdateInventoryAsync(
            1,
            UserRole.SuperAdmin,
            10,
            new BulkInventoryRequest
            {
                RoomTypeId = 20,
                StartDate = StartDate,
                EndDate = StartDate.AddDays(2),
                AvailableCount = availableCapacity
            });

        var stored = await dbContext.Availabilities
            .Where(item => item.RoomTypeId == 20)
            .OrderBy(item => item.Date)
            .ToListAsync();
        Assert.Equal(3, stored.Count);
        Assert.All(stored, item => Assert.Equal(availableCapacity, item.AvailableCount));
        Assert.Equal("دابل دلوکس", Assert.Single(result.RoomTypes).Name);
        Assert.All(Assert.Single(result.RoomTypes).Days.Where(day => day.Date >= StartDate && day.Date <= StartDate.AddDays(2)), day =>
        {
            Assert.Equal(availableCapacity, day.ConfiguredCapacity);
            Assert.Equal(availableCapacity, day.AvailableCount);
            Assert.Equal(day.AvailableCount, day.RemainingCapacity);
            Assert.Equal(0, day.ClaimedCapacity);
        });
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(11)]
    public async Task BulkUpdateRejectsCapacityOutsideRoomTypeInventory(int availableCapacity)
    {
        await using var dbContext = CreateContext();
        AddPropertyAndRoomType(dbContext, totalInventory: 10);
        await dbContext.SaveChangesAsync();
        var service = CreateService(dbContext);

        var operation = () => service.BulkUpdateInventoryAsync(
            1,
            UserRole.SuperAdmin,
            10,
            new BulkInventoryRequest
            {
                RoomTypeId = 20,
                StartDate = StartDate,
                EndDate = StartDate.AddDays(1),
                AvailableCount = availableCapacity
            });
        if (availableCapacity < 0) await Assert.ThrowsAsync<ArgumentException>(operation);
        else
        {
            var error = await Assert.ThrowsAsync<InventoryDateValidationException>(operation);
            Assert.Equal("InventoryConfiguredAbovePhysical", error.Code);
        }

        Assert.Empty(dbContext.Availabilities);
    }

    [Fact]
    public async Task BulkCellUpdateValidatesEverySelectedRoomType()
    {
        await using var dbContext = CreateContext();
        AddPropertyAndRoomType(dbContext, totalInventory: 10);
        dbContext.RoomTypes.Add(CreateRoomType(21, 10, "سوئیت", totalInventory: 3));
        await dbContext.SaveChangesAsync();
        var service = CreateService(dbContext);

        var error = await Assert.ThrowsAsync<InventoryDateValidationException>(() => service.BulkUpdateInventoryCellsAsync(
            1,
            UserRole.SuperAdmin,
            10,
            new BulkInventoryCellsRequest
            {
                AvailableCount = 4,
                Items =
                [
                    new BulkInventoryCellItem { RoomTypeId = 20, Date = StartDate },
                    new BulkInventoryCellItem { RoomTypeId = 21, Date = StartDate.AddDays(1) }
                ]
            }));
        Assert.Equal("InventoryConfiguredAbovePhysical", error.Code);

        Assert.Empty(dbContext.Availabilities);
    }

    [Fact]
    public async Task InventoryProjectionSubtractsHoldsFromConfiguredDailyCapacity()
    {
        await using var dbContext = CreateContext();
        AddPropertyAndRoomType(dbContext, totalInventory: 10, roomTypeName: "زنبق");
        dbContext.Availabilities.Add(new Availability
        {
            RoomTypeId = 20,
            Date = StartDate,
            AvailableCount = 7,
            Status = AvailabilityStatus.Available
        });
        dbContext.Reservations.AddRange(
            CreateReservation(100, ReservationStatus.ApprovedAwaitingPayment),
            CreateReservation(101, ReservationStatus.Confirmed),
            CreateReservation(102, ReservationStatus.PendingApproval),
            CreateReservation(103, ReservationStatus.Cancelled));
        await dbContext.SaveChangesAsync();

        var result = await CreateService(dbContext).GetPropertyInventoryAsync(
            1,
            UserRole.SuperAdmin,
            10,
            StartDate,
            StartDate);

        var roomType = Assert.Single(result.RoomTypes);
        Assert.Equal("زنبق", roomType.Name);
        Assert.Equal(5, Assert.Single(roomType.Days).AvailableCount);
        Assert.Equal(10, roomType.TotalInventory);
        Assert.Equal(7, (await dbContext.Availabilities.SingleAsync()).AvailableCount);
    }

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)]
    [InlineData(InventoryMode.NamedRooms)]
    public async Task ManagementReadSeparatesConfiguredClaimedAndRemainingInventory(InventoryMode mode)
    {
        await using var db = CreateContext();
        AddPropertyAndRoomType(db, 4);
        db.RoomTypes.Local.Single().InventoryMode = mode;
        db.Availabilities.Add(new Availability { RoomTypeId = 20, Date = StartDate,
            AvailableCount = 1, Status = AvailabilityStatus.Available });
        db.Reservations.Add(CreateReservation(100, ReservationStatus.Confirmed));
        await db.SaveChangesAsync();

        var result = await CreateService(db).GetPropertyInventoryAsync(1, UserRole.SuperAdmin, 10, StartDate, StartDate);
        var room = Assert.Single(result.RoomTypes);
        var day = Assert.Single(room.Days);
        Assert.Equal(4, room.TotalInventory);
        Assert.Equal(mode, room.InventoryMode);
        Assert.Equal(1, day.ConfiguredCapacity);
        Assert.Equal(1, day.ClaimedCapacity);
        Assert.Equal(0, day.RemainingCapacity);
        Assert.Equal(day.RemainingCapacity, day.AvailableCount);
        Assert.Equal(AvailabilityStatus.Available, day.ConfiguredStatus);
        Assert.Equal(AvailabilityStatus.Unavailable, day.Status);
        Assert.False(day.IsClosed);
        Assert.NotNull(day.AvailabilityId);
        Assert.Equal(1, (await db.Availabilities.SingleAsync()).AvailableCount);
        Assert.Equal(ReservationStatus.Confirmed, (await db.Reservations.SingleAsync()).Status);
    }

    [Theory]
    [InlineData(4, false, true, 3, AvailabilityStatus.Available)]
    [InlineData(4, true, true, 3, AvailabilityStatus.Unavailable)]
    [InlineData(0, false, true, 0, AvailabilityStatus.Unavailable)]
    [InlineData(0, false, false, 0, AvailabilityStatus.Unavailable)]
    public async Task ManagementReadDistinguishesPartialAllocationClosureZeroAndMissing(
        int configured, bool closed, bool exists, int remaining, AvailabilityStatus effectiveStatus)
    {
        await using var db = CreateContext();
        AddPropertyAndRoomType(db, 10);
        if (exists) db.Availabilities.Add(new Availability { RoomTypeId = 20, Date = StartDate,
            AvailableCount = configured, IsClosed = closed,
            Status = closed ? AvailabilityStatus.Unavailable : AvailabilityStatus.Available });
        db.Reservations.Add(CreateReservation(100, ReservationStatus.Paid));
        await db.SaveChangesAsync();
        var room = Assert.Single((await CreateService(db).GetPropertyInventoryAsync(
            1, UserRole.SuperAdmin, 10, StartDate, StartDate)).RoomTypes);
        var day = Assert.Single(room.Days);
        Assert.Equal(10, room.TotalInventory);
        Assert.Equal(exists, day.AvailabilityId.HasValue);
        Assert.Equal(configured, day.ConfiguredCapacity);
        Assert.Equal(1, day.ClaimedCapacity);
        Assert.Equal(remaining, day.RemainingCapacity);
        Assert.Equal(remaining, day.AvailableCount);
        Assert.Equal(effectiveStatus, day.Status);
        Assert.Equal(closed, day.IsClosed);
        Assert.Equal(exists && !closed ? AvailabilityStatus.Available : AvailabilityStatus.Unavailable, day.ConfiguredStatus);
    }

    [Fact]
    public async Task PendingReceiptsDoNotDoubleCountTheProtectedReservation()
    {
        await using var db = CreateContext();
        AddPropertyAndRoomType(db, 4);
        db.Availabilities.Add(new Availability { RoomTypeId = 20, Date = StartDate,
            AvailableCount = 4, Status = AvailabilityStatus.Available });
        var reservation = CreateReservation(100, ReservationStatus.ApprovedAwaitingPayment);
        var reviewTime = DateTime.UtcNow.AddHours(2);
        reservation.PaymentExpiresAtUtc = reviewTime.AddHours(-1);
        db.Reservations.Add(reservation);
        for (var id = 1; id <= 2; id++) db.Payments.Add(new Payment { Id = id,
            Reservation = reservation, Amount = 100, Channel = PaymentChannel.Manual, Status = PaymentStatus.Pending,
            ManualDetails = new ManualPaymentDetails { VerificationStatus = ManualPaymentVerificationStatus.PendingVerification } });
        await db.SaveChangesAsync();
        Assert.All(db.Payments.Local, payment => Assert.True(ManualPaymentReviewProtection.Protects(
            reservation, payment, payment.ManualDetails!, reviewTime)));
        var day = Assert.Single(Assert.Single((await CreateService(db).GetPropertyInventoryAsync(
            1, UserRole.SuperAdmin, 10, StartDate, StartDate)).RoomTypes).Days);
        Assert.Equal(1, day.ClaimedCapacity);
        Assert.Equal(3, day.RemainingCapacity);
    }

    [Theory]
    [InlineData(UserRole.Owner)]
    [InlineData(UserRole.AdminAssistant)]
    public async Task ManagementReadRequiresPermissionAndDoesNotIncludeOtherProperties(UserRole role)
    {
        await using var db = CreateContext();
        AddPropertyAndRoomType(db, 4);
        db.Properties.Add(new Property { Id = 11, Name = "Other", Slug = "other", Description = "Test",
            Address = "Test", City = "Test", Country = "IR" });
        db.RoomTypes.Add(CreateRoomType(21, 11, "Other", 10));
        await db.SaveChangesAsync();
        var service = new AvailabilityService(db, new ScopedInventoryAccess(), new NoOpAuditLogService(), new EffectiveAvailabilityService(db));
        var result = await service.GetPropertyInventoryAsync(1, role, 10, StartDate, StartDate);
        Assert.Equal(20, Assert.Single(result.RoomTypes).RoomTypeId);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetPropertyInventoryAsync(1, role, 11, StartDate, StartDate));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetPropertyInventoryAsync(2, role, 10, StartDate, StartDate));
    }

    [Fact]
    public void InternalInventoryFieldsAreNotAddedToPublicCalendarContract()
    {
        var publicType = typeof(Kooch.Api.Dtos.Properties.PublicRoomTypeCalendarDayResponse);
        foreach (var name in new[] { "ConfiguredCapacity", "ConfiguredStatus", "ClaimedCapacity", "IsClosed" })
            Assert.Null(publicType.GetProperty(name));
    }

    private sealed class ScopedInventoryAccess : IPropertyAccessService
    {
        public Task<bool> CanManageAvailabilityAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(userId == 1 && propertyId == 10);
        public Task<bool> CanViewAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(true);
        public Task<bool> CanManagePropertyAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(true);
        public Task<bool> CanManageRoomsAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(true);
        public Task<bool> CanManagePricingAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) => Task.FromResult(true);
    }

    private static AvailabilityService CreateService(KoochDbContext dbContext) =>
        new(
            dbContext,
            new AllowAllPropertyAccessService(),
            new NoOpAuditLogService(),
            new EffectiveAvailabilityService(dbContext));

    private static KoochDbContext CreateContext()
    {
        var options = new DbContextOptionsBuilder<KoochDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        return new KoochDbContext(options);
    }

    private static void AddPropertyAndRoomType(
        KoochDbContext dbContext,
        int totalInventory,
        string roomTypeName = "دابل")
    {
        dbContext.Properties.Add(new Property
        {
            Id = 10,
            Name = "اقامتگاه تست",
            Slug = "test-property",
            Description = "Test",
            Address = "Test",
            City = "کاشان",
            Country = "IR"
        });
        dbContext.RoomTypes.Add(CreateRoomType(20, 10, roomTypeName, totalInventory));
    }

    private static RoomType CreateRoomType(int id, int propertyId, string name, int totalInventory) =>
        new()
        {
            Id = id,
            PropertyId = propertyId,
            Name = name,
            Slug = $"room-type-{id}",
            Description = "Test",
            TotalInventory = totalInventory,
            IsActive = true
        };

    private static Reservation CreateReservation(int id, ReservationStatus status) =>
        new()
        {
            Id = id,
            ReservationNumber = $"KCH-TEST-{id}",
            ClientId = 1,
            PropertyId = 10,
            RoomTypeId = 20,
            CheckInDate = StartDate,
            CheckOutDate = StartDate.AddDays(1),
            AdultCount = 1,
            FinalAmount = 100,
            TotalPrice = 100,
            Status = status
        };
}

internal sealed class AllowAllPropertyAccessService : IPropertyAccessService
{
    public Task<bool> CanViewAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) =>
        Task.FromResult(true);

    public Task<bool> CanManagePropertyAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) =>
        Task.FromResult(true);

    public Task<bool> CanManageRoomsAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) =>
        Task.FromResult(true);

    public Task<bool> CanManageAvailabilityAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) =>
        Task.FromResult(true);

    public Task<bool> CanManagePricingAsync(int userId, UserRole role, int propertyId, CancellationToken cancellationToken = default) =>
        Task.FromResult(true);
}

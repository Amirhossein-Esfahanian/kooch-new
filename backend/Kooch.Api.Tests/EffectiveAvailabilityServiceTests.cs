using Kooch.Api.Data;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class EffectiveAvailabilityServiceTests
{
    [Theory]
    [InlineData(ReservationStatus.PendingApproval, 0)]
    [InlineData(ReservationStatus.ApprovedAwaitingPayment, 1)]
    [InlineData(ReservationStatus.Confirmed, 1)]
    [InlineData(ReservationStatus.Paid, 1)]
    [InlineData(ReservationStatus.Cancelled, 0)]
    [InlineData(ReservationStatus.Rejected, 0)]
    [InlineData(ReservationStatus.PaymentExpired, 0)]
    [InlineData(ReservationStatus.CapacityLost, 0)]
    public async Task OnlyCapacityHoldingStatusesConsumeInventory(
        ReservationStatus status,
        int expectedClaimedCapacity)
    {
        await using var dbContext = CreateContext();
        var checkIn = new DateOnly(2026, 8, 1);
        var checkOut = checkIn.AddDays(2);
        dbContext.RoomTypes.Add(new RoomType
        {
            Id = 20,
            PropertyId = 10,
            Name = "Double room",
            Slug = "double-room",
            Description = "Test",
            TotalInventory = 2,
            IsActive = true
        });
        dbContext.Reservations.Add(new Reservation
        {
            Id = 100,
            ReservationNumber = "KCH-TEST-100",
            ClientId = 1,
            PropertyId = 10,
            RoomTypeId = 20,
            CheckInDate = checkIn,
            CheckOutDate = checkOut,
            AdultCount = 1,
            FinalAmount = 100,
            TotalPrice = 100,
            Status = status
        });
        foreach (var date in new[] { checkIn, checkIn.AddDays(1) })
            dbContext.Availabilities.Add(new Availability { RoomTypeId = 20, Date = date,
                AvailableCount = 2, Status = AvailabilityStatus.Available });
        await dbContext.SaveChangesAsync();

        var availability = await new EffectiveAvailabilityService(dbContext)
            .GetRangeAsync([20], checkIn, checkOut);

        Assert.All(
            availability[20].Nights.Values,
            night =>
            {
                Assert.Equal(expectedClaimedCapacity, night.ClaimedCapacity);
                Assert.Equal(expectedClaimedCapacity, night.ReservationCount);
                Assert.Equal(2 - expectedClaimedCapacity, night.RemainingCapacity);
            });
    }

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)]
    [InlineData(InventoryMode.NamedRooms)]
    public async Task MissingDatesRemainZeroAfterApprovalAndPhysicalInventoryIncrease(InventoryMode mode)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var type = await h.DbContext.RoomTypes.SingleAsync(row => row.Id == 20);
        type.InventoryMode = mode;
        type.TotalInventory = 3;
        var property = await h.DbContext.Properties.SingleAsync();
        property.Status = PropertyStatus.Draft;
        await h.DbContext.SaveChangesAsync();
        Assert.False((await h.EffectiveAvailability.GetRangeAsync([20], h.CheckIn, h.CheckOut))[20].HasCapacityForFullRange(1));
        property.Status = PropertyStatus.Approved;
        type.TotalInventory = 10;
        await h.DbContext.SaveChangesAsync();
        var range = (await h.EffectiveAvailability.GetRangeAsync([20], h.CheckIn, h.CheckOut))[20];
        Assert.All(range.Nights.Values, night => {
            Assert.Equal(0, night.ConfiguredCapacity); Assert.Equal(0, night.RemainingCapacity);
            Assert.Equal(AvailabilityStatus.Unavailable, night.EffectiveStatus);
        });
        var calendar = new AvailabilityService(h.DbContext, new AllowAllPropertyAccessService(),
            new NoOpAuditLogService(), h.EffectiveAvailability);
        foreach (var actor in new[] { h.Owner, h.SuperAdmin })
        {
            var result = await calendar.GetPropertyInventoryAsync(actor.UserId, actor.Role, 10, h.CheckIn, h.CheckOut.AddDays(-1));
            Assert.All(result.RoomTypes.Single(row => row.RoomTypeId == 20).Days, day => Assert.Equal(0, day.AvailableCount));
        }
        var booking = new ReservationAvailabilityService(h.DbContext, h.EffectiveAvailability);
        await Assert.ThrowsAsync<InvalidOperationException>(() => booking.ValidateAsync(10, 20, h.CheckIn, h.CheckOut, 1));
        var childRules = new ChildPricingRuleResolver(h.DbContext);
        var pricing = new ReservationPricingService(h.DbContext, new PricingService(), childRules,
            new ReservationRulesResolver(h.DbContext, childRules));
        var manual = await new ManualBookingAvailabilityService(h.DbContext, h.EffectiveAvailability, pricing)
            .GetAsync(10, h.CheckIn, h.CheckOut, PricingGuestType.Iranian);
        Assert.DoesNotContain(manual.Options, option => option.RoomTypeId == 20);
        Assert.Contains(manual.Excluded, option => option.RoomTypeId == 20 && option.Reason == Kooch.Api.Dtos.Reservations.ManualBookingExclusionReason.NoAvailability);
        Assert.Empty(h.DbContext.Availabilities);
    }

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)]
    [InlineData(InventoryMode.NamedRooms)]
    public async Task ExplicitDailyCapacityIsIndependentOfPhysicalInventoryIncrease(InventoryMode mode)
    {
        await using var db = CreateContext();
        var date = new DateOnly(2035, 2, 1);
        var type = new RoomType { Id = 20, PropertyId = 10, Name = "Room", Slug = "room", TotalInventory = 3, InventoryMode = mode };
        db.RoomTypes.Add(type);
        db.Availabilities.Add(new Availability { RoomTypeId = 20, Date = date, AvailableCount = 2, Status = AvailabilityStatus.OnRequest });
        await db.SaveChangesAsync();
        type.TotalInventory = 10;
        await db.SaveChangesAsync();
        var range = (await new EffectiveAvailabilityService(db).GetRangeAsync([20], date, date.AddDays(2)))[20];
        Assert.Equal(2, range.Nights[date].RemainingCapacity);
        Assert.Equal(AvailabilityStatus.OnRequest, range.Nights[date].EffectiveStatus);
        Assert.Equal(0, range.Nights[date.AddDays(1)].RemainingCapacity);
        Assert.Equal(2, (await db.Availabilities.SingleAsync()).AvailableCount);
    }

    private static KoochDbContext CreateContext()
    {
        var options = new DbContextOptionsBuilder<KoochDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        return new KoochDbContext(options);
    }
}

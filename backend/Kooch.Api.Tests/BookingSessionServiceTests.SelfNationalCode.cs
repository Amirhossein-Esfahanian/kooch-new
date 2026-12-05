using Kooch.Api.Dtos.BookingSessions;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class BookingSessionServiceTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData(" ۰۰۱۲۳۴۵۶۷۹ ")]
    [InlineData("٠٠١٢٣٤٥٦٧٩")]
    public async Task SelfNationalCode_UsesLinkedAccountIdentityAndReplays(string? submitted)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await ConfigureGuestIdentityInventoryAsync(harness);
        await using (var setup = harness.CreateContext())
        {
            (await setup.Guests.SingleAsync()).NationalCode = "0012345679";
            await setup.SaveChangesAsync();
        }
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest { NationalCode = submitted };
        await using var scope = harness.CreateService();
        var first = await scope.Service.CreateForAccountAsync(1, request);
        await using var retry = harness.CreateService();
        Assert.Equal(first.BookingSessionId, (await retry.Service.CreateForAccountAsync(1, request)).BookingSessionId);
        await using var verify = harness.CreateContext();
        Assert.Equal("0012345679", (await verify.Guests.SingleAsync()).NationalCode);
        Assert.Equal("0012345679", (await verify.BookingSessions.SingleAsync()).TravelerNationalCodeSnapshot);
        Assert.Equal("0012345679", (await verify.Reservations.SingleAsync()).TravelerNationalCodeSnapshot);
    }

    [Fact]
    public async Task SelfNationalCode_RejectsChangingLinkedIdentityWithoutCreatingBooking()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await ConfigureGuestIdentityInventoryAsync(harness);
        await using (var setup = harness.CreateContext())
        {
            (await setup.Guests.SingleAsync()).NationalCode = "0012345679";
            await setup.SaveChangesAsync();
        }
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest { NationalCode = "1234567891", FirstName = "Changed" };
        await using var scope = harness.CreateService();
        var error = await Assert.ThrowsAsync<ArgumentException>(() => scope.Service.CreateForAccountAsync(1, request));
        Assert.Contains("کد ملی", error.Message);
        await using var verify = harness.CreateContext();
        var guest = await verify.Guests.SingleAsync();
        Assert.Equal("0012345679", guest.NationalCode);
        Assert.Equal("Booking", guest.FirstName);
        Assert.Empty(await verify.BookingSessions.ToListAsync());
        Assert.Empty(await verify.Reservations.ToListAsync());
    }

    private static async Task ConfigureGuestIdentityInventoryAsync(BookingSessionTestHarness harness)
    {
        await using var setup = harness.CreateContext();
        foreach (var roomTypeId in new[] { 10, 20 })
        foreach (var day in new[] { 1, 2 })
            setup.Availabilities.Add(new Availability { RoomTypeId = roomTypeId, Date = new(2035, 2, day),
                AvailableCount = 2, Status = AvailabilityStatus.Available });
        await setup.SaveChangesAsync();
    }
}

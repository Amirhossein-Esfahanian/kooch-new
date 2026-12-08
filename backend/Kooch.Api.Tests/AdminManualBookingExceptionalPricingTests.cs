using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ExceptionalPricing_TariffChangeRequiresReview_EvenWhenNullBecomesExplicitZero(bool zero)
    {
        await using var h = await Setup();
        var request = await OccupancyRequest(h);
        var property = (await h.DbContext.Properties.FindAsync(10))!;
        property.ExtraGuestPrice = null;
        await h.DbContext.SaveChangesAsync();
        var service = NegotiatedService(h);
        var old = await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        var warning = Assert.Single(old.PricingWarnings!);
        Assert.Equal(0, warning.SelectedRoomIndex);
        Assert.Equal(20, warning.RoomTypeId);
        Assert.Equal(0m, old.ExceptionalGuestAmount);
        property.ExtraGuestPrice = zero ? 0 : 50;
        await h.DbContext.SaveChangesAsync();
        await Assert.ThrowsAsync<ManualBookingReviewChangedException>(() => service.CreateAsync(request, h.SuperAdmin));
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
        Assert.Empty(await h.DbContext.BookingSessions.ToListAsync());
        var fresh = await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        Assert.NotEqual(old.OccupancyReviewHash, fresh.OccupancyReviewHash);
        Assert.Null(fresh.PricingWarnings);
        if (zero) Assert.Equal(old.FinalAmount, fresh.FinalAmount);
        var created = await service.CreateAsync(request, h.SuperAdmin);
        Assert.Equal(fresh.FinalAmount, created.TotalAmount);
    }
}

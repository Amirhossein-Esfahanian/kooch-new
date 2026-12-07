using System.Text.Json;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class GuestReservationPropertyTests
{
    [Fact]
    public async Task GuestList_UsesSameCoverAsDetail_WithOwnershipAndPaginationPreserved()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var first = await h.AddReservationAsync(ReservationStatus.Confirmed);
        await h.AddReservationAsync(ReservationStatus.Confirmed);
        var foreign = await h.AddReservationAsync(ReservationStatus.Confirmed);
        foreign.ClientId = 2;
        foreign.GuestId = null;
        h.DbContext.PropertyImages.AddRange(
            Image("/uploads/first.jpg"), Image("/uploads/cover.jpg", cover: true, sort: 1),
            Image("/uploads/later-cover.jpg", cover: true, sort: 2),
            Image("/uploads/room.jpg", cover: true, sort: -2, room: 30),
            Image("/uploads/type.jpg", cover: true, sort: -3, roomType: 20),
            Image("/uploads/deleted.jpg", cover: true, sort: -4, deleted: true),
            Image("/uploads/other.jpg", cover: true, sort: -5, property: 11));
        await h.DbContext.SaveChangesAsync();
        var page = await h.Service.SearchByGuestUserAsync(3, new() { Page = 1, PageSize = 1 });
        Assert.Equal(2, page.TotalCount);
        Assert.Equal("/uploads/cover.jpg", Assert.Single(page.Items).PropertyCoverImageUrl);
        Assert.DoesNotContain(page.Items, row => row.ReservationId == foreign.Id);
        var secondPage = await h.Service.SearchByGuestUserAsync(3, new() { Page = 2, PageSize = 1 });
        Assert.Equal("/uploads/cover.jpg", Assert.Single(secondPage.Items).PropertyCoverImageUrl);
        Assert.NotEqual(page.Items[0].ReservationId, secondPage.Items[0].ReservationId);
        Assert.Equal((await h.Service.GetByIdForGuestUserAsync(3, first.Id)).PropertyCoverImageUrl,
            page.Items[0].PropertyCoverImageUrl);
        Assert.DoesNotContain("PRIVATE IMAGE METADATA", JsonSerializer.Serialize(page));
    }

    [Fact]
    public async Task GuestList_UsesOrderedFallback_AndNullWhenNoImageExists()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        await h.AddReservationAsync(ReservationStatus.Confirmed);
        Assert.Null(Assert.Single((await h.Service.SearchByGuestUserAsync(3, new())).Items).PropertyCoverImageUrl);
        h.DbContext.PropertyImages.AddRange(Image("/uploads/later.jpg", sort: 5), Image("/uploads/first.jpg", sort: 1));
        await h.DbContext.SaveChangesAsync();
        Assert.Equal("/uploads/first.jpg", Assert.Single((await h.Service.SearchByGuestUserAsync(3, new())).Items).PropertyCoverImageUrl);
        Assert.Empty((await h.Service.SearchByGuestUserAsync(99, new())).Items);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GuestDetail_UsesPublicCoverOrdering_WithoutRoomDeletedOrOtherPropertyImages(bool byNumber)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Confirmed);
        h.DbContext.PropertyImages.AddRange(
            Image("/uploads/first.jpg", sort: 0),
            Image("/uploads/cover-later.jpg", cover: true, sort: 3),
            Image("/uploads/cover.jpg", cover: true, sort: 1),
            Image("/uploads/room-type.jpg", cover: true, sort: -1, roomType: 20),
            Image("/uploads/room.jpg", cover: true, sort: -2, room: 30),
            Image("/uploads/deleted.jpg", cover: true, sort: -3, deleted: true),
            Image("/uploads/other-property.jpg", cover: true, sort: -4, property: 11));
        await h.DbContext.SaveChangesAsync();
        var detail = byNumber
            ? await h.Service.GetByNumberForGuestUserAsync(3, row.ReservationNumber!)
            : await h.Service.GetByIdForGuestUserAsync(3, row.Id);
        Assert.Equal("/uploads/cover.jpg", detail.PropertyCoverImageUrl);
        Assert.Equal("test-property", detail.PropertySlug);
        Assert.DoesNotContain("PRIVATE IMAGE METADATA", JsonSerializer.Serialize(detail));
    }

    [Fact]
    public async Task NoCover_UsesFirstOrderedPropertyImage_AndEmptyHistoryHasNoInventedPhoto()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Confirmed);
        Assert.Null((await h.Service.GetByIdForGuestUserAsync(3, row.Id)).PropertyCoverImageUrl);
        h.DbContext.PropertyImages.AddRange(Image("/uploads/later.jpg", sort: 5), Image("/uploads/first.jpg", sort: 2));
        await h.DbContext.SaveChangesAsync();
        Assert.Equal("/uploads/first.jpg", (await h.Service.GetByIdForGuestUserAsync(3, row.Id)).PropertyCoverImageUrl);
    }

    [Fact]
    public async Task PropertyImage_RemainsGuestScoped_AndUnpublishedPropertyHasNoPublicLink()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Confirmed);
        h.DbContext.PropertyImages.Add(Image("/uploads/cover.jpg", cover: true));
        var property = await h.DbContext.Properties.SingleAsync(p => p.Id == 10);
        property.Status = PropertyStatus.Draft;
        await h.DbContext.SaveChangesAsync();
        Assert.Null((await h.Service.GetByIdForGuestUserAsync(3, row.Id)).PropertySlug);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => h.Service.GetByIdForGuestUserAsync(2, row.Id));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => h.Service.GetByNumberForGuestUserAsync(2, row.ReservationNumber!));
    }

    [Fact]
    public async Task MutableRatePlanCancellationPolicy_IsNotExposedAsBookingSpecificTerms()
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var row = await h.AddReservationAsync(ReservationStatus.Confirmed);
        var policy = new CancellationPolicy { PropertyId = 10, Name = "CURRENT POLICY", Description = "CURRENT TERMS",
            FreeCancellationDays = 2, PenaltyPercentage = 10 };
        var plan = new RatePlan { RoomTypeId = 20, Name = "Plan", CancellationPolicy = policy,
            PriceModifierType = PriceModifierType.FixedAmount };
        h.DbContext.RatePlans.Add(plan);
        await h.DbContext.SaveChangesAsync();
        row.RatePlanId = plan.Id;
        await h.DbContext.SaveChangesAsync();
        Assert.DoesNotContain("CURRENT TERMS", JsonSerializer.Serialize(await h.Service.GetByIdForGuestUserAsync(3, row.Id)));
        policy.Description = "CHANGED CURRENT TERMS";
        policy.PenaltyPercentage = 90;
        await h.DbContext.SaveChangesAsync();
        var json = JsonSerializer.Serialize(await h.Service.GetByNumberForGuestUserAsync(3, row.ReservationNumber!));
        Assert.DoesNotContain("CURRENT TERMS", json);
        Assert.DoesNotContain("CancellationPolicy", json);
    }

    private static PropertyImage Image(string url, bool cover = false, int sort = 0, int? roomType = null,
        int? room = null, bool deleted = false, int property = 10) => new()
    {
        PropertyId = property, Url = url, IsCover = cover, SortOrder = sort, RoomTypeId = roomType,
        RoomId = room, IsDeleted = deleted, Caption = "PRIVATE IMAGE METADATA", Tag = "PRIVATE IMAGE METADATA"
    };
}

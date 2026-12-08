using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingTests
{
    [Theory]
    [InlineData(4, "Normal", 0, 400)]
    [InlineData(5, "Exceptional", 1, 500)]
    [InlineData(6, "Exceptional", 2, 600)]
    [InlineData(7, "Invalid", 0, 0)]
    public async Task GroupSelection_ServerAllocatesOnlyNecessaryExceptions_AndReusesCreationReview(
        int adults, string status, int extras, int total)
    {
        await using var h = await Setup();
        var type = (await h.DbContext.RoomTypes.FindAsync(20))!;
        type.InventoryMode = InventoryMode.TypeBasedInventory;
        type.MaxAdults = 2; type.AllowExtraGuest = false;
        (await h.DbContext.Properties.FindAsync(10))!.ExtraGuestPrice = 50;
        await h.DbContext.SaveChangesAsync();
        var request = Request(h, 2);
        request.RoomIds = []; request.RoomId = 0;
        request.RoomTypeSelections = [new() { RoomTypeId = 20, Quantity = 2 }];
        request.Adults = adults;
        request.IdempotencyKey = Guid.NewGuid().ToString("N");
        var preview = new ReservationPricePreviewRequest { ForManualCreation = true, PropertyId = 10,
            RoomTypeId = 20, RoomCount = 2, RoomTypeSelections = request.RoomTypeSelections,
            Adults = adults, CheckInDate = h.CheckIn, CheckOutDate = h.CheckOut, EvaluateOccupancyOnly = true,
            OccupancyGroups = [new(20)] };
        var service = NegotiatedService(h);
        var evaluated = await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin);
        Assert.Equal(status, evaluated.OccupancyEvaluation!.Status);
        Assert.True(evaluated.OccupancyEvaluation.CanOverrideOccupancy);
        Assert.Equal(extras, evaluated.OccupancyEvaluation.Units.Sum(unit => unit.AdditionalAdultEquivalentGuests));
        Assert.Null(evaluated.OccupancyReviewHash);
        if (status == "Invalid") { Assert.Null(evaluated.RoomPrices); return; }
        Assert.Equal(total, evaluated.FinalAmount);
        Assert.Equal(adults, evaluated.OccupancyEvaluation.Allocations.Sum(unit => unit.Adults));
        Assert.All(evaluated.OccupancyEvaluation.Allocations, unit => Assert.InRange(unit.Adults, 1, 3));
        Assert.Equal(extras, evaluated.OccupancyEvaluation.Allocations.Count(unit => unit.ApproveOverride));
        preview.EvaluateOccupancyOnly = false;
        preview.OccupancyGroups = [new(20, "هماهنگی ایمن", true)];
        var reviewed = await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin);
        request.UnitGuestAllocations = reviewed.OccupancyEvaluation!.Allocations;
        request.OccupancyReviewHash = reviewed.OccupancyReviewHash;
        request.ReviewedRoomAmounts = reviewed.RoomPrices!.Select(price => price.FinalAmount).ToArray();
        var created = await service.CreateAsync(request, h.SuperAdmin);
        Assert.Equal(total, created.TotalAmount);
        Assert.Equal(2, created.Reservations.Count);
        Assert.Equal(extras, await h.DbContext.Reservations.CountAsync(row => row.OccupancyOverrideSnapshotJson != null));
        Assert.Equal(created.BookingSessionId, (await service.CreateAsync(request, h.SuperAdmin)).BookingSessionId);
        Assert.Equal(2, await h.DbContext.Reservations.CountAsync());
    }

    [Fact]
    public async Task GroupSelection_RejectsUnselectedDuplicateOrMixedContracts_AndRequiresConsent()
    {
        await using var h = await Setup();
        var create = await OccupancyRequest(h);
        (await h.DbContext.RoomTypes.FindAsync(20))!.AllowExtraGuest = false;
        await h.DbContext.SaveChangesAsync();
        var service = NegotiatedService(h);
        var preview = ManualOccupancyTestData.Preview(create);
        preview.UnitGuestAllocations = null;
        preview.EvaluateOccupancyOnly = true;
        foreach (var groups in new ManualOccupancyGroupSelection[][] { [new(999)], [new(20), new(20)] })
        {
            preview.OccupancyGroups = groups;
            Assert.Equal("Invalid", (await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin)).OccupancyEvaluation!.Status);
        }
        preview.OccupancyGroups = [new(20)];
        preview.EvaluateOccupancyOnly = false;
        var missingConsent = await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin);
        Assert.Equal("Invalid", missingConsent.OccupancyEvaluation!.Status);
        Assert.Contains("OverrideConfirmationRequired", missingConsent.OccupancyEvaluation.Errors);
        preview.UnitGuestAllocations = create.UnitGuestAllocations;
        Assert.Equal("Invalid", (await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin)).OccupancyEvaluation!.Status);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.PreviewManualBookingPriceAsync(preview, default, h.Owner));
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
    }

    [Fact]
    public async Task GroupSelection_RequiresDedicatedPropertyPermission_AndKeepsChildClassifications()
    {
        await using var h = await Setup();
        var create = await OccupancyRequest(h);
        (await h.DbContext.RoomTypes.FindAsync(20))!.AllowExtraGuest = false;
        h.DbContext.Users.Add(new User { Id = 8, Role = UserRole.AdminAssistant, FirstName = "Test", LastName = "Admin" });
        var access = new UserPropertyAccess { UserId = 8, PropertyId = 10, PropertyRole = PropertyUserRole.Manager,
            PermissionMatrixJson = "{\"Bookings\":{\"Create\":true,\"OverrideOccupancy\":false}}" };
        h.DbContext.UserPropertyAccesses.Add(access);
        h.DbContext.UserPermissions.Add(new UserPermission { UserId = 8,
            PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        await h.DbContext.SaveChangesAsync();
        var service = NegotiatedService(h, authorization: new PropertyAccessService(h.DbContext));
        var preview = ManualOccupancyTestData.Preview(create);
        preview.UnitGuestAllocations = null; preview.OccupancyGroups = [new(20)]; preview.EvaluateOccupancyOnly = true;
        var denied = await service.PreviewManualBookingPriceAsync(preview, default, (8, UserRole.AdminAssistant));
        Assert.False(denied.OccupancyEvaluation!.CanOverrideOccupancy);
        Assert.Equal("Invalid", denied.OccupancyEvaluation.Status);
        Assert.Null(denied.OccupancyReviewHash);
        access.PermissionMatrixJson = "{\"Bookings\":{\"Create\":true,\"OverrideOccupancy\":true}}";
        await h.DbContext.SaveChangesAsync();
        var allowed = await service.PreviewManualBookingPriceAsync(preview, default, (8, UserRole.AdminAssistant));
        Assert.True(allowed.OccupancyEvaluation!.CanOverrideOccupancy);
        Assert.Equal("Exceptional", allowed.OccupancyEvaluation.Status);
        Assert.Equal(5, allowed.OccupancyEvaluation.Allocations.Sum(unit => unit.Adults));
        Assert.Equal(new[] { 8, 13 }, allowed.OccupancyEvaluation.Allocations.SelectMany(unit => unit.ChildAges).Order());
        Assert.Equal(1, allowed.OccupancyEvaluation.Units.Sum(unit => unit.ChildRateChildren));
        Assert.Equal(1, allowed.OccupancyEvaluation.Units.Sum(unit => unit.AdultEquivalentChildren));
        Assert.Equal(2, allowed.OccupancyEvaluation.Units.Sum(unit => unit.AdditionalAdultEquivalentGuests));
    }

    [Fact]
    public async Task GroupSelection_MixedNamedAndTypeBasedGroups_UseStandardCapacityBeforeSelectedExceptions()
    {
        await using var h = await Setup();
        var type = (await h.DbContext.RoomTypes.FindAsync(20))!;
        type.MaxAdults = 2; type.AllowExtraGuest = false;
        (await h.DbContext.Properties.FindAsync(10))!.ExtraGuestPrice = 50;
        h.DbContext.RoomTypes.Add(new RoomType { Id = 99, PropertyId = 10, Name = "Single", Slug = "single",
            InventoryMode = InventoryMode.TypeBasedInventory, TotalInventory = 1,
            MaxAdults = 1, MaxChildren = 1, BasePrice = 100, IsActive = true });
        await h.DbContext.SaveChangesAsync();
        var quote = await NegotiatedService(h).PreviewManualBookingPriceAsync(new ReservationPricePreviewRequest {
            ForManualCreation = true, PropertyId = 10, RoomTypeId = 20, RoomIds = [30, 32],
            RoomTypeSelections = [new() { RoomTypeId = 99, Quantity = 1 }], RoomCount = 3,
            Adults = 6, CheckInDate = h.CheckIn, CheckOutDate = h.CheckOut,
            EvaluateOccupancyOnly = true, OccupancyGroups = [new(20)] }, default, h.SuperAdmin);
        Assert.Equal("Exceptional", quote.OccupancyEvaluation!.Status);
        Assert.Equal(new[] { 20, 20, 99 }, quote.OccupancyEvaluation.Allocations.Select(unit => unit.RoomTypeId));
        Assert.Equal(new[] { 3, 2, 1 }, quote.OccupancyEvaluation.Allocations.Select(unit => unit.Adults));
        Assert.False(quote.OccupancyEvaluation.Allocations[2].ApproveOverride);
        Assert.Equal(1, quote.OccupancyEvaluation.Units.Sum(unit => unit.AdditionalAdultEquivalentGuests));
        Assert.Equal(100m, quote.ExceptionalGuestAmount);
        Assert.Equal(700m, quote.FinalAmount);
        Assert.Equal(quote.FinalAmount, quote.RoomPrices!.Sum(price => price.FinalAmount));
    }
}

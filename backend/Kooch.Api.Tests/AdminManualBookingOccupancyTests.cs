using System.Text.Json;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingTests
{
    [Theory]
    [InlineData(2, "Normal", false)]
    [InlineData(3, "Invalid", true)]
    [InlineData(4, "Invalid", false)]
    public async Task Occupancy_PreviewOnlyOffersContributorsForResolvableDeficits(int adults, string status, bool contributes)
    {
        await using var h = await Setup();
        var type = (await h.DbContext.RoomTypes.FindAsync(20))!;
        type.MaxAdults = 2; type.AllowExtraGuest = false; type.MaxExtraGuests = 0;
        await h.DbContext.SaveChangesAsync();
        var quote = await NegotiatedService(h).PreviewManualBookingPriceAsync(new() {
            PropertyId = 10, RoomTypeId = 20, RoomIds = [30], RoomCount = 1,
            Adults = adults, CheckInDate = h.CheckIn, CheckOutDate = h.CheckOut,
            ForManualCreation = true, EvaluateOccupancyOnly = true, OccupancyGroups = []
        }, default, h.SuperAdmin);
        Assert.Equal(status, quote.OccupancyEvaluation!.Status);
        Assert.Equal(contributes ? new[] { 20 } : [], quote.OccupancyEvaluation.OverrideContributingRoomTypeIds);
        Assert.Empty(h.DbContext.Reservations);
    }

    [Fact]
    public async Task Occupancy_TooFewActualAdultsReturnsPersianValidation_WithoutWrites()
    {
        await using var h = await Setup();
        var request = Request(h, 2);
        request.Adults = 1;
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => h.Service.CreateAsync(request, h.SuperAdmin));
        Assert.Equal("تعداد بزرگسالان نباید کمتر از تعداد اتاق‌ها باشد.", error.Message);
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
        Assert.Empty(await h.DbContext.BookingSessions.ToListAsync());
    }

    [Fact]
    public async Task Occupancy_ExplicitAllocationReturnsPersianValidation_WithoutRawErrorCodes()
    {
        await using var h = await Setup();
        var request = await OccupancyRequest(h);
        request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { Adults = 0 },
            request.UnitGuestAllocations[1] with { Adults = 5 }];
        var error = await Assert.ThrowsAsync<ArgumentException>(() => NegotiatedService(h).CreateAsync(request, h.SuperAdmin));
        Assert.Contains("هر اتاق باید حداقل یک بزرگسال واقعی داشته باشد.", error.Message);
        Assert.DoesNotContain("Reason", error.Message);
        Assert.DoesNotContain("SelectedRoomIndex", error.Message);
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
    }

    [Fact]
    public async Task Occupancy_ChangedValidAllocationRequiresRenewedReview_ThenCreatesUpdatedUnits()
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        var original = await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        request.UnitGuestAllocations = [new(0, 20, 1, [13]), new(1, 20, 4, [8], true, "هماهنگی جدید", true)];

        await Assert.ThrowsAsync<ManualBookingReviewChangedException>(() => service.CreateAsync(request, h.SuperAdmin));
        Assert.Empty(await h.DbContext.BookingSessions.ToListAsync());
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
        Assert.Empty(await h.DbContext.AuditLogs.ToListAsync());

        var reviewed = await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        Assert.NotEqual(original.OccupancyReviewHash, reviewed.OccupancyReviewHash);
        Assert.Equal(new[] { "Normal", "Exceptional" }, reviewed.OccupancyEvaluation!.Units.Select(unit => unit.Status));
        var result = await service.CreateAsync(request, h.SuperAdmin);
        Assert.Equal(reviewed.FinalAmount, result.TotalAmount);
        var rows = await h.DbContext.Reservations.OrderBy(row => row.Id).ToListAsync();
        Assert.Equal(new[] { 1, 4 }, rows.Select(row => row.AdultCount));
        Assert.Equal(new[] { 1, 1 }, rows.Select(row => row.ChildCount));
        Assert.Null(rows[0].OccupancyOverrideSnapshotJson);
        Assert.Equal(4, ReservationOccupancyOverride.Read(rows[1].OccupancyOverrideSnapshotJson!).Adults);
        Assert.Equal(result.TotalAmount, rows.Sum(row => row.FinalAmount));
    }

    [Theory]
    [InlineData("two-extra")]
    [InlineData("unavailable-night")]
    public async Task Occupancy_FinalCreationRejectsExcessOrUnavailableNight_WithoutWrites(string failure)
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        if (failure == "two-extra")
        {
            request.Adults++;
            request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { Adults = 4 }, request.UnitGuestAllocations[1]];
        }
        else
        {
            var night = await h.DbContext.Availabilities.SingleAsync(row => row.RoomTypeId == 20 && row.Date == h.CheckIn);
            night.AvailableCount = 0;
            night.Status = AvailabilityStatus.Unavailable;
            await h.DbContext.SaveChangesAsync();
        }
        var inventory = await h.DbContext.Availabilities.OrderBy(row => row.Date)
            .Select(row => new { row.Date, row.AvailableCount, row.Status }).ToListAsync();
        if (failure == "two-extra")
            await Assert.ThrowsAsync<ArgumentException>(() => service.CreateAsync(request, h.SuperAdmin));
        else
            await Assert.ThrowsAsync<InvalidOperationException>(() => service.CreateAsync(request, h.SuperAdmin));
        Assert.Empty(await h.DbContext.BookingSessions.ToListAsync());
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
        Assert.Empty(await h.DbContext.Payments.ToListAsync());
        Assert.Empty(await h.DbContext.PaymentItems.ToListAsync());
        Assert.Empty(await h.DbContext.AuditLogs.ToListAsync());
        Assert.Empty(await h.DbContext.ReservationFinancialSnapshots.ToListAsync());
        Assert.Empty(await h.DbContext.ReservationVouchers.ToListAsync());
        Assert.Equal(inventory, await h.DbContext.Availabilities.OrderBy(row => row.Date)
            .Select(row => new { row.Date, row.AvailableCount, row.Status }).ToListAsync());
    }

    [Fact]
    public async Task Occupancy_DetailsUseSavedLimitsAndRedactInternalMetadataByAudience()
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        var created = await service.CreateAsync(request, h.SuperAdmin);
        var id = created.Reservations[0].ReservationId;
        var admin = await service.GetByIdAsync(id);
        Assert.Null(admin.OccupancyOverrideAdmin);
        await service.ApplyAdminOccupancyDetailsAsync(admin, h.SuperAdmin);
        Assert.Equal("BaseStayWithGuestCharges", admin.OccupancyOverrideAdmin!.ReferencePricingBasis);
        Assert.Equal(400, admin.OccupancyOverrideAdmin.ReferenceAmount);
        Assert.Equal(3, admin.OccupancyOverride!.Adults);
        var owner = await service.GetByIdAsync(id, request.PropertyId);
        Assert.Equal(2, owner.OccupancyOverride!.OriginalLimits!.MaxAdults);
        Assert.Null(owner.OccupancyOverrideAdmin);
        await service.ApplyAdminOccupancyDetailsAsync(owner, h.Owner);
        Assert.Null(owner.OccupancyOverrideAdmin);
        var guestUser = await h.DbContext.Guests.Where(g => g.Id == request.GuestId).Select(g => g.UserId).SingleAsync();
        var guest = await service.GetByIdForGuestUserAsync(guestUser!.Value, id);
        Assert.Equal(3, guest.Adults);
        Assert.Equal(1, guest.Children);
        Assert.Null(guest.OccupancyOverride!.OriginalLimits);
        Assert.Null(guest.OccupancyOverrideAdmin);
        var json = JsonSerializer.Serialize(guest.OccupancyOverride);
        Assert.DoesNotContain("Reason", json);
        Assert.DoesNotContain("Actor", json);
        (await h.DbContext.RoomTypes.FindAsync(20))!.MaxAdults = 99;
        await h.DbContext.SaveChangesAsync();
        Assert.Equal(2, (await service.GetByIdAsync(id, request.PropertyId)).OccupancyOverride!.OriginalLimits!.MaxAdults);
        Assert.Null((await service.GetByIdAsync(created.Reservations[1].ReservationId)).OccupancyOverride);
        var deniedService = NegotiatedService(h, authorization: new StubPropertyAuthorizationService(false));
        await deniedService.ApplyAdminOccupancyDetailsAsync(admin, h.SuperAdmin);
        Assert.Null(admin.OccupancyOverrideAdmin);
    }

    [Fact]
    public async Task Occupancy_EvaluationClassifiesWithoutConsentButCannotAuthorizeCreation()
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        request.UnitGuestAllocations = request.UnitGuestAllocations!.Select(unit => unit with {
            ApproveOverride = false, Reason = null, OwnerGuestSafetyConfirmed = false }).ToArray();
        var preview = ManualOccupancyTestData.Preview(request);
        preview.EvaluateOccupancyOnly = true;
        var evaluated = await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin);
        Assert.Equal("Exceptional", evaluated.OccupancyEvaluation!.Status);
        Assert.Equal(new[] { "Exceptional", "Normal" }, evaluated.OccupancyEvaluation.Units.Select(unit => unit.Status));
        Assert.Equal(2, evaluated.OccupancyEvaluation.Units[0].MaxAdults);
        Assert.Equal(3, evaluated.OccupancyEvaluation.Units[0].AdultCapacity);
        Assert.Equal(1, evaluated.OccupancyEvaluation.Units[0].AdultEquivalentChildren);
        Assert.Equal(650m, evaluated.FinalAmount);
        Assert.Null(evaluated.OccupancyReviewHash);
        await Assert.ThrowsAsync<ArgumentException>(() => service.CreateAsync(request, h.SuperAdmin));
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
    }

    [Fact]
    public async Task Occupancy_EvaluationKeepsInvalidUnitsUnbookableAndRejectsOwner()
    {
        await using var h = await Setup();
        var request = await OccupancyRequest(h);
        request.Adults++;
        request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { Adults = 4 }, request.UnitGuestAllocations[1]];
        var preview = ManualOccupancyTestData.Preview(request);
        preview.EvaluateOccupancyOnly = true;
        var service = NegotiatedService(h);
        var evaluated = await service.PreviewManualBookingPriceAsync(preview, default, h.SuperAdmin);
        Assert.Equal("Invalid", evaluated.OccupancyEvaluation!.Status);
        Assert.Equal("Invalid", evaluated.OccupancyEvaluation.Units[0].Status);
        Assert.Null(evaluated.RoomPrices);
        Assert.Null(evaluated.OccupancyReviewHash);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.PreviewManualBookingPriceAsync(preview, default, h.Owner));
    }

    private static async Task<ReservationCreateRequest> OccupancyRequest(ReservationTestHarness h)
    {
        var type = await h.DbContext.RoomTypes.FindAsync(20);
        type!.MaxAdults = 2; type.AllowExtraGuest = true; type.MaxExtraGuests = 1;
        var property = await h.DbContext.Properties.FindAsync(10);
        property!.FreeChildAgeLimit = 5; property.ChildPrice = 25; property.ExtraGuestPrice = 50;
        h.DbContext.SiteSettings.Add(new SiteSetting { Key = ChildPricingRuleResolver.HalfPriceChildMaxAgeKey,
            Value = "12", IsActive = true });
        await h.DbContext.SaveChangesAsync();
        var request = Request(h, 2);
        request.Adults = 5; request.Children = 2; request.ChildAges = [13, 8];
        request.IdempotencyKey = Guid.NewGuid().ToString("N");
        request.UnitGuestAllocations = [new(0, 20, 3, [13], true, "هماهنگی مالک و مهمان", true), new(1, 20, 2, [8])];
        return request;
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Occupancy_DefaultBaseReferenceOrOptionalNegotiation_MixedOrderKeepsActualGuests(bool negotiate)
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        var quote = await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        Assert.Equal(650m, quote.FinalAmount);
        Assert.Equal(100m, quote.ExceptionalGuestAmount);
        Assert.Equal(200m, quote.ExtraGuestAmount);
        Assert.Equal(new decimal?[] { 100m, null }, quote.RoomPrices!.Select(p => p.ExceptionalGuestAmount));
        Assert.Equal(new[] { 400m, 250m }, quote.RoomPrices!.Select(p => p.FinalAmount));
        Assert.Equal(new[] { "BaseStayWithGuestCharges", "Standard" }, quote.RoomPrices!.Select(p => p.ReferencePricing));
        Assert.Equal(3, quote.RoomPrices![0].ActualAdults);
        if (negotiate) request.NegotiatedPrices = [new() { UnitIndex = 0, RoomTypeId = 20, RoomId = 30,
            OriginalAmount = 400, FinalAmount = 150, Currency = "IRR", Reason = "توافق نرخ", Confirmed = true }];
        var result = await service.CreateAsync(request, h.SuperAdmin);
        Assert.Equal(negotiate ? 400m : 650m, result.TotalAmount);
        var rows = await h.DbContext.Reservations.OrderBy(r => r.Id).ToListAsync();
        Assert.Equal(new[] { 3, 2 }, rows.Select(r => r.AdultCount));
        Assert.Equal(new[] { 1, 1 }, rows.Select(r => r.ChildCount));
        Assert.Equal(400, rows[0].TotalPrice);
        Assert.Equal(200, rows[0].ExtraGuestAmount);
        Assert.Equal(negotiate ? -250m : 0m, rows[0].ManualAdjustment);
        Assert.Equal(negotiate ? 150m : 400m, rows[0].FinalAmount);
        Assert.Equal(250, rows[1].FinalAmount);
        var snapshot = ReservationOccupancyOverride.Read(rows[0].OccupancyOverrideSnapshotJson!);
        Assert.Equal(new[] { 13 }, snapshot.ChildAges);
        Assert.Equal(1, snapshot.AdultEquivalentChildren);
        Assert.Null(rows[1].OccupancyOverrideSnapshotJson);
        Assert.Equal(1, await h.DbContext.AuditLogs.CountAsync(a => a.Action == AuditAction.ReservationOccupancyOverridden));
        Assert.Equal(negotiate ? 1 : 0, await h.DbContext.AuditLogs.CountAsync(a => a.Action == AuditAction.PriceChanged));
        foreach (var price in h.DbContext.RoomDailyPrices) price.BasePrice = 999;
        await h.DbContext.SaveChangesAsync();
        Assert.Equal(result.BookingSessionId, (await service.CreateAsync(request, h.SuperAdmin)).BookingSessionId);
        Assert.Equal(2, await h.DbContext.Reservations.CountAsync());
        request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { Reason = "دلیل جدید" }, request.UnitGuestAllocations[1]];
        await Assert.ThrowsAsync<InvalidOperationException>(() => service.CreateAsync(request, h.SuperAdmin));
    }

    [Theory]
    [InlineData("price")][InlineData("reason")][InlineData("age")][InlineData("limits")]
    [InlineData("review")][InlineData("confirmation")][InlineData("idempotency")]
    public async Task Occupancy_ChangedOrUnreviewedTermsCreateNothing(string changed)
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        await ManualOccupancyTestData.Review(service, request, h.SuperAdmin);
        switch (changed)
        {
            case "price": foreach (var price in h.DbContext.RoomDailyPrices) price.BasePrice += 10; break;
            case "limits": (await h.DbContext.RoomTypes.FindAsync(20))!.MaxExtraGuests = 2; break;
            case "review": request.OccupancyReviewHash = null; break;
            case "idempotency": request.IdempotencyKey = null; break;
            case "reason": request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { Reason = "تغییر" }, request.UnitGuestAllocations[1]]; break;
            case "age": request.ChildAges = [14, 8]; request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { ChildAges = [14] }, request.UnitGuestAllocations[1]]; break;
            case "confirmation": request.UnitGuestAllocations = [request.UnitGuestAllocations![0] with { OwnerGuestSafetyConfirmed = false }, request.UnitGuestAllocations[1]]; break;
        }
        await h.DbContext.SaveChangesAsync();
        await Assert.ThrowsAnyAsync<Exception>(() => service.CreateAsync(request, h.SuperAdmin));
        Assert.Empty(await h.DbContext.BookingSessions.ToListAsync());
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
        Assert.Empty(await h.DbContext.Payments.ToListAsync());
        Assert.Empty(await h.DbContext.AuditLogs.ToListAsync());
    }

    [Fact]
    public async Task Occupancy_QuoteRequiresAdminBoundary_AndStandardPricingStillRejectsExcess()
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = await OccupancyRequest(h);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.PreviewManualBookingPriceAsync(ManualOccupancyTestData.Preview(request)));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => ManualOccupancyTestData.Review(service, request, h.Owner));
        var db = h.DbContext;
        var rules = new ChildPricingRuleResolver(db);
        var pricing = new ReservationPricingService(db, new PricingService(), rules, new ReservationRulesResolver(db, rules));
        var standard = new ReservationPricePreviewRequest { PropertyId = 10, RoomTypeId = 20, Adults = 4,
            CheckInDate = h.CheckIn, CheckOutDate = h.CheckOut, RoomCount = 1 };
        await Assert.ThrowsAsync<InvalidOperationException>(() => pricing.PreviewPublicBookingPriceAsync(standard));
        await Assert.ThrowsAsync<InvalidOperationException>(() => pricing.PreviewManualCreationPriceAsync(standard));
    }

    [Fact]
    public async Task Occupancy_RechecksDedicatedPermissionBeforeCreationAndReplay()
    {
        await using var h = await Setup();
        var db = h.DbContext;
        var request = await OccupancyRequest(h);
        db.Users.Add(new User { Id = 8, FirstName = "Test", LastName = "Admin", Role = UserRole.AdminAssistant });
        var access = new UserPropertyAccess { UserId = 8, PropertyId = 10, PropertyRole = PropertyUserRole.Manager,
            PermissionMatrixJson = Matrix(true) };
        db.UserPropertyAccesses.Add(access);
        db.UserPermissions.Add(new UserPermission { UserId = 8, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        await db.SaveChangesAsync();
        var service = NegotiatedService(h, authorization: new PropertyAccessService(db));
        var actor = (UserId: 8, Role: UserRole.AdminAssistant);
        await ManualOccupancyTestData.Review(service, request, actor);
        access.PermissionMatrixJson = Matrix(false);
        await db.SaveChangesAsync();
        var evaluationRequest = ManualOccupancyTestData.Preview(request);
        evaluationRequest.EvaluateOccupancyOnly = true;
        var deniedEvaluation = await service.PreviewManualBookingPriceAsync(evaluationRequest, default, actor);
        Assert.Equal("Invalid", deniedEvaluation.OccupancyEvaluation!.Status);
        Assert.Null(deniedEvaluation.OccupancyReviewHash);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.CreateAsync(request, actor));
        Assert.Empty(await db.Reservations.ToListAsync());
        access.PermissionMatrixJson = Matrix(true);
        await db.SaveChangesAsync();
        await service.CreateAsync(request, actor);
        access.PermissionMatrixJson = Matrix(false);
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.CreateAsync(request, actor));
        Assert.Equal(2, await db.Reservations.CountAsync());
        static string Matrix(bool allow) => JsonSerializer.Serialize(new {
            Bookings = new { Create = true, OverrideOccupancy = allow }
        });
    }
}

internal static class ManualOccupancyTestData
{
    internal static ReservationPricePreviewRequest Preview(ReservationCreateRequest request) => new() {
        ForManualCreation = true, PropertyId = request.PropertyId, RoomTypeId = request.RoomTypeId,
        RoomIds = request.RoomIds, RoomTypeSelections = request.RoomTypeSelections,
        CheckInDate = request.CheckInDate, CheckOutDate = request.CheckOutDate,
        RoomCount = request.UnitGuestAllocations!.Count, Adults = request.Adults, Children = request.Children,
        ChildAges = request.ChildAges, GuestType = request.GuestType, UnitGuestAllocations = request.UnitGuestAllocations
    };
    internal static async Task<ReservationPricePreviewResponse> Review(ReservationService service, ReservationCreateRequest request,
        (int UserId, UserRole Role) actor)
    {
        var quote = await service.PreviewManualBookingPriceAsync(Preview(request), default, actor);
        request.OccupancyReviewHash = quote.OccupancyReviewHash;
        request.ReviewedRoomAmounts = quote.RoomPrices!.Select(p => p.FinalAmount).ToArray();
        return quote;
    }
}

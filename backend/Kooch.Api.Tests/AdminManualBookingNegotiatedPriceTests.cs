using System.Text.Json;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class AdminManualBookingTests
{
    private static ReservationCreateRequest NegotiatedRequest(ReservationTestHarness h, int count = 3)
    {
        var request = Request(h, count);
        request.IdempotencyKey = Guid.NewGuid().ToString("N");
        request.ReviewedRoomAmounts = Enumerable.Repeat(200m, count).ToArray();
        request.NegotiatedPrices = new[] { 30, 32, 33 }.Take(count).Select((id, index) => new ManualNegotiatedPriceRequest {
            UnitIndex = index, RoomId = id, RoomTypeId = 20, OriginalAmount = 200,
            FinalAmount = index == 0 ? 150 : 250, Currency = "IRR", Reason = "توافق با مهمان", Confirmed = true
        }).ToArray();
        return request;
    }

    private static ReservationService NegotiatedService(ReservationTestHarness h, IPermissionService? permissions = null,
        IPropertyAuthorizationService? authorization = null)
    {
        var db = h.DbContext;
        var childRules = new ChildPricingRuleResolver(db);
        permissions ??= new StubPermissionService(true);
        authorization ??= new StubPropertyAuthorizationService(true);
        var vouchers = new ReservationVoucherService(db, new VoucherNumberGenerator(db));
        var manualPayments = new AdminManualPaymentService(db, h.EffectiveAvailability,
            new PaymentFinancializationService(db, new CommissionPolicyResolver(db)), vouchers,
            permissions, authorization);
        return new(db, new ReservationAvailabilityService(db, h.EffectiveAvailability),
            new ReservationPricingService(db, new PricingService(), childRules, new ReservationRulesResolver(db, childRules)),
            new ReservationNumberGenerator(db), h.Notifications, new RecordingReservationNotificationDispatcher(),
            new AuditLogService(db, permissions), permissions, authorization,
            new ReservationStatusWorkflow(), h.EffectiveAvailability, new TestHostEnvironment(), receivedPaymentService: manualPayments);
    }

    [Fact]
    public async Task NegotiatedPrice_RequiresExistingEditPermission_InAdditionToCreate()
    {
        await using var h = await Setup();
        var service = NegotiatedService(h, new NegotiatedCreateOnlyPermissions());
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.CreateAsync(NegotiatedRequest(h), h.SuperAdmin));
        Assert.Empty(await h.DbContext.Reservations.ToListAsync());
        Assert.Single((await service.CreateAsync(Request(h, 1), h.SuperAdmin)).Reservations);
    }

    private sealed class NegotiatedCreateOnlyPermissions : IPermissionService
    {
        public Task<bool> CanAsync(int userId, int propertyId, string permissionKey, CancellationToken cancellationToken = default) =>
            Task.FromResult(propertyId == 10 && permissionKey == "bookings.create");
        public Task<bool> HasPermissionAsync(int userId, PermissionKey permissionKey, int? propertyId = null, CancellationToken cancellationToken = default) => Task.FromResult(true);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(3)]
    public async Task NegotiatedPrice_CreationPreservesBaseAndUnitTotalsAndAudit_AndReplays(int count)
    {
        await using var h = await Setup();
        var service = NegotiatedService(h);
        var request = NegotiatedRequest(h, count);
        var result = await service.CreateAsync(request, h.SuperAdmin);
        Assert.Equal(150 + (count - 1) * 250, result.TotalAmount);
        Assert.Equal(result.TotalAmount, result.Reservations.Sum(row => row.FinalAmount));
        Assert.All(result.Reservations, row => Assert.Equal(200, row.TotalPrice));
        Assert.Equal(-50, result.Reservations[0].ManualAdjustment);
        var audit = await h.DbContext.AuditLogs.Where(log => log.Action == AuditAction.PriceChanged).ToListAsync();
        Assert.Equal(count, audit.Count);
        Assert.All(audit, log => {
            Assert.Equal(1, log.UserId);
            Assert.Contains(log.EntityId!.Value, result.Reservations.Select(row => row.Id));
            Assert.True(log.Description!.Length <= 1000);
            Assert.Equal("توافق با مهمان", JsonDocument.Parse(log.Description).RootElement.GetProperty("Reason").GetString());
        });
        foreach (var price in h.DbContext.RoomDailyPrices) price.BasePrice = 999;
        await h.DbContext.SaveChangesAsync();
        var replay = await service.CreateAsync(request, h.SuperAdmin);
        Assert.Equal(result.BookingSessionId, replay.BookingSessionId);
        Assert.Equal(result.TotalAmount, replay.TotalAmount);
        Assert.Equal(count, await h.DbContext.Reservations.CountAsync());
        Assert.Equal(count, await h.DbContext.AuditLogs.CountAsync());
        request.NegotiatedPrices[0].Reason = "دلیل متفاوت";
        await Assert.ThrowsAsync<InvalidOperationException>(() => service.CreateAsync(request, h.SuperAdmin));
    }

    [Theory]
    [InlineData("zero")][InlineData("negative")][InlineData("precision")][InlineData("reason")]
    [InlineData("confirmation")][InlineData("identity")][InlineData("price")][InlineData("currency")][InlineData("review")]
    public async Task NegotiatedPrice_InvalidOrUnreviewedInput_CreatesNothing(string invalid)
    {
        await using var h = await Setup();
        var request = NegotiatedRequest(h);
        var price = request.NegotiatedPrices[0];
        switch (invalid) {
            case "zero": price.FinalAmount = 0; break;
            case "negative": price.FinalAmount = -1; break;
            case "precision": price.FinalAmount = 1.001m; break;
            case "reason": price.Reason = " "; break;
            case "confirmation": price.Confirmed = false; break;
            case "identity": price.RoomId = 31; break;
            case "price": price.OriginalAmount = 199; break;
            case "currency": price.Currency = "USD"; break;
            case "review": request.ReviewedRoomAmounts = [200, 200, 199]; break;
        }
        await Assert.ThrowsAnyAsync<Exception>(() => NegotiatedService(h).CreateAsync(request, h.SuperAdmin));
        Assert.Empty(await h.DbContext.BookingSessions.AsNoTracking().ToListAsync());
        Assert.Empty(await h.DbContext.Reservations.AsNoTracking().ToListAsync());
        Assert.Empty(await h.DbContext.Payments.AsNoTracking().ToListAsync());
        Assert.Empty(await h.DbContext.AuditLogs.AsNoTracking().ToListAsync());
    }

}

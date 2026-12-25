using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text.Json;
using Kooch.Api.Authentication;
using Kooch.Api.Controllers;
using Kooch.Api.Data;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ReservationLookupTests
{
    [Theory]
    [InlineData("R-123")]
    [InlineData("  R-۱۲۳  ")]
    [InlineData("R-١٢٣")]
    public async Task Lookup_NormalizesDigitsAndMatchesOnlyExactOrPrefix(string search)
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var exact = await AddAsync(harness, "R-123");
        var prefix = await AddAsync(harness, "R-123456");
        await AddAsync(harness, "OTHER-R-123");
        var result = await Service(harness.DbContext).LookupAsync(new() { Search = search }, harness.SuperAdmin);
        Assert.Equal(new[] { exact.Id, prefix.Id }, result.Select(row => row.ReservationId));
        Assert.Equal(new[] { "R-123", "R-123456" }, result.Select(row => row.ReservationNumber));
    }

    [Fact]
    public async Task Lookup_LimitsToFiveAfterMatchingWithDeterministicOrdering()
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        for (var index = 9; index >= 0; index--) await AddAsync(harness, $"R-123{index}");
        await AddAsync(harness, "R-123");
        var result = await Service(harness.DbContext).LookupAsync(new() { Search = "R-123" }, harness.SuperAdmin);
        Assert.Equal(new[] { "R-123", "R-1230", "R-1231", "R-1232", "R-1233" }, result.Select(row => row.ReservationNumber));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Lookup_FiltersAuthorizedPropertyBeforeLimit(bool owner)
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        await MembershipAsync(harness.DbContext, 2, PropertyUserRole.PropertyOwner);
        await AssistantAsync(harness.DbContext);
        await OtherPropertyAsync(harness.DbContext);
        for (var index = 0; index < 7; index++)
        {
            var foreign = await AddAsync(harness, $"R-10000{index}");
            foreign.PropertyId = 11;
            foreign.RoomTypeId = 22;
            foreign.RoomId = null;
        }
        var own = await AddAsync(harness, "R-199999");
        var service = Service(harness.DbContext);
        var result = await service.LookupAsync(new() { Search = "R-1" },
            owner ? harness.Owner : (4, UserRole.AdminAssistant), owner ? 10 : null);
        Assert.Equal(own.Id, Assert.Single(result).ReservationId);
        Assert.Equal(5, (await service.LookupAsync(new() { Search = "R-1" }, harness.SuperAdmin)).Count);
        if (owner)
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.LookupAsync(new() { Search = "R-1" }, harness.Owner, 11));
    }

    [Theory]
    [InlineData("platform")]
    [InlineData("matrix")]
    [InlineData("inactive")]
    [InlineData("status")]
    public async Task AdminAssistant_RequiresPlatformPermissionAndActiveBookingsView(string denied)
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        await AddAsync(harness, "R-123456");
        await AssistantAsync(harness.DbContext, denied != "platform");
        var membership = await harness.DbContext.UserPropertyAccesses.SingleAsync();
        if (denied == "matrix") membership.PermissionMatrixJson = JsonSerializer.Serialize(new PermissionMatrixDto());
        if (denied == "inactive") membership.IsActive = false;
        if (denied == "status") membership.Status = PropertyUserStatus.Inactive;
        await harness.DbContext.SaveChangesAsync();
        Assert.Empty(await Service(harness.DbContext).LookupAsync(new() { Search = "R-123" }, (4, UserRole.AdminAssistant)));
    }

    [Fact]
    public async Task OwnerNeedsBookingsViewAndCannotUseGlobalLookup()
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var service = Service(harness.DbContext);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.LookupAsync(new() { Search = "R-123" }, harness.Owner, 10));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.LookupAsync(new() { Search = "R-123" }, harness.Owner));
        await MembershipAsync(harness.DbContext, 2, PropertyUserRole.PropertyOwner);
        var row = await AddAsync(harness, "R-123456");
        Assert.Equal(row.Id, Assert.Single(await service.LookupAsync(new() { Search = "R-123" }, harness.Owner, 10)).ReservationId);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ControllerReturnsOnlyMinimalFieldsAndPreservesStoredStatus(bool owner)
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        await MembershipAsync(harness.DbContext, 2, PropertyUserRole.PropertyOwner);
        var row = await AddAsync(harness, "R-123456", ReservationStatusNormalizer.LegacyPendingApproval);
        var service = Service(harness.DbContext);
        ControllerBase controller = owner ? new OwnerReservationsController(service, null!)
            : new AdminReservationsController(service, null!, null!, null!, null!, null!);
        var actor = owner ? harness.Owner : harness.SuperAdmin;
        controller.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext {
            User = new ClaimsPrincipal(new ClaimsIdentity([
                new Claim(ClaimTypes.NameIdentifier, actor.UserId.ToString()),
                new Claim(ClaimTypes.Role, actor.Role.ToString())], "test")) } };
        var request = new ReservationLookupQuery { Search = "R-123" };
        var response = owner
            ? await ((OwnerReservationsController)controller).Lookup(10, request, CancellationToken.None)
            : await ((AdminReservationsController)controller).Lookup(request, CancellationToken.None);
        var items = Assert.IsAssignableFrom<IReadOnlyList<ReservationLookupItemResponse>>(
            Assert.IsType<OkObjectResult>(response.Result).Value);
        var item = Assert.Single(items);
        Assert.Equal(row.Id, item.ReservationId);
        Assert.Equal(row.Status, item.Status);
        Assert.Equal(harness.CheckIn, item.CheckInDate);
        Assert.Equal(harness.CheckOut, item.CheckOutDate);
        Assert.Equal("Test property", item.PropertyName);
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(item, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        Assert.Equal(new[] { "checkInDate", "checkOutDate", "propertyId", "propertyName", "reservationId", "reservationNumber", "status" },
            json.RootElement.EnumerateObject().Select(field => field.Name).Order());
        Assert.NotEmpty(controller.GetType().GetCustomAttributes(owner ? typeof(OwnerAuthorizeAttribute) : typeof(AdminAuthorizeAttribute), true));
    }

    [Fact]
    public async Task Lookup_NeverExpiresOrWritesOrCallsAuditNotificationsOrFinancialServices()
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var row = await AddAsync(harness, "R-123456", ReservationStatus.ApprovedAwaitingPayment);
        row.PaymentExpiresAtUtc = DateTime.UtcNow.AddDays(-2);
        await harness.DbContext.SaveChangesAsync();
        harness.DbContext.ChangeTracker.Clear();
        var before = JsonSerializer.Serialize(await harness.DbContext.Reservations.AsNoTracking().ToListAsync());
        // All non-authorization collaborators are null: calling enrichment/expiry would fail this test.
        var result = await Service(harness.DbContext).LookupAsync(new() { Search = "R-123" }, harness.SuperAdmin);
        Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, Assert.Single(result).Status);
        Assert.Equal(before, JsonSerializer.Serialize(await harness.DbContext.Reservations.AsNoTracking().ToListAsync()));
        Assert.Empty(harness.DbContext.ChangeTracker.Entries<Reservation>());
        Assert.Empty(await harness.DbContext.AuditLogs.ToListAsync());
        Assert.Empty(await harness.DbContext.NotificationLogs.ToListAsync());
        Assert.Empty(await harness.DbContext.Payments.ToListAsync());
    }

    [Fact]
    public async Task Lookup_ExcludesDeletedAndMissingReferencesAndAllowsNoMatches()
    {
        await using var harness = await ReservationTestHarness.CreateAsync();
        var deleted = await AddAsync(harness, "R-123456");
        deleted.IsDeleted = true;
        var missing = await AddAsync(harness, "R-123457");
        missing.ReservationNumber = null;
        await harness.DbContext.SaveChangesAsync();
        Assert.Empty(await Service(harness.DbContext).LookupAsync(new() { Search = "R-123" }, harness.SuperAdmin));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("12")]
    [InlineData(" 12 ")]
    public async Task Lookup_RejectsMissingOrShortQueries(string? search)
    {
        var request = new ReservationLookupQuery { Search = search! };
        Assert.False(Validator.TryValidateObject(request, new ValidationContext(request), [], true));
        await using var db = EmptyContext();
        await Assert.ThrowsAsync<ArgumentException>(() => Service(db).LookupAsync(request, (1, UserRole.SuperAdmin)));
    }

    [Theory]
    [InlineData(3, true)]
    [InlineData(200, true)]
    [InlineData(201, false)]
    public async Task Lookup_EnforcesLengthBounds(int length, bool valid)
    {
        var request = new ReservationLookupQuery { Search = new string('1', length) };
        Assert.Equal(valid, Validator.TryValidateObject(request, new ValidationContext(request), [], true));
        await using var db = EmptyContext();
        if (valid) Assert.Empty(await Service(db).LookupAsync(request, (1, UserRole.SuperAdmin)));
        else await Assert.ThrowsAsync<ArgumentException>(() => Service(db).LookupAsync(request, (1, UserRole.SuperAdmin)));
    }

    [Fact]
    public void LookupSql_IsBoundedPrefixQueryWithOnlyPropertyEnrichment()
    {
        using var db = new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
            .UseSqlServer("Server=(localdb)\\mssqllocaldb;Database=LookupTranslationOnly;Trusted_Connection=True;TrustServerCertificate=True").Options);
        var sql = ReservationService.BuildReservationLookupQuery(
            db.Reservations.AsNoTracking().Where(row => row.PropertyId == 10), "R-123").ToQueryString();
        Assert.Contains("TOP(", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("= 5", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("LIKE", sql, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("CASE", sql, StringComparison.OrdinalIgnoreCase);
        foreach (var excluded in new[] { "COUNT(", "REPLACE(", "Payments", "Guests", "RoomTypes", "FinalAmount", "GuestMobile", "UPDATE ", "INSERT " })
            Assert.DoesNotContain(excluded, sql, StringComparison.OrdinalIgnoreCase);
    }

    private static ReservationService Service(KoochDbContext db)
    {
        var authorization = new PropertyAccessService(db);
        return new ReservationService(db, null!, null!, null!, null!, null!, null!,
            new PermissionService(db, authorization), authorization, null!, null!, null!);
    }

    private static KoochDbContext EmptyContext() => new(new DbContextOptionsBuilder<KoochDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static async Task<Reservation> AddAsync(ReservationTestHarness harness, string reference,
        ReservationStatus status = ReservationStatus.Confirmed)
    {
        var row = await harness.AddReservationAsync(status);
        row.ReservationNumber = reference;
        await harness.DbContext.SaveChangesAsync();
        return row;
    }

    private static async Task MembershipAsync(KoochDbContext db, int userId, PropertyUserRole role)
    {
        db.UserPropertyAccesses.Add(new UserPropertyAccess { UserId = userId, PropertyId = 10,
            IsActive = true, Status = PropertyUserStatus.Active, PropertyRole = role,
            PermissionMatrixJson = JsonSerializer.Serialize(new PermissionMatrixDto {
                ["Bookings"] = new PermissionActionsDto { View = true } }) });
        await db.SaveChangesAsync();
    }

    private static async Task AssistantAsync(KoochDbContext db, bool permission = true)
    {
        db.Users.Add(new User { Id = 4, Role = UserRole.AdminAssistant, IsActive = true,
            FirstName = "Assistant", LastName = "Test", PasswordHash = "unused" });
        if (permission) db.UserPermissions.Add(new UserPermission {
            UserId = 4, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        await MembershipAsync(db, 4, PropertyUserRole.Manager);
    }

    private static async Task OtherPropertyAsync(KoochDbContext db)
    {
        db.Properties.Add(new Property { Id = 11, OwnerId = 3, DestinationId = 1,
            Name = "Other property", Slug = "other-property", Description = "Other", Address = "Other", City = "Yazd", Country = "Iran" });
        db.RoomTypes.Add(new RoomType { Id = 22, PropertyId = 11, Name = "Other room", Slug = "other-room", Description = "Other" });
        await db.SaveChangesAsync();
    }
}

using System.Globalization;
using System.Text.Json;
using System.Security.Claims;
using Kooch.Api.Controllers;
using Kooch.Api.Data;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Dtos.SiteSettings;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Migrations.Operations;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class CancellationPolicyFoundationTests
{
    private static readonly (int UserId, UserRole Role) Admin = (1, UserRole.SuperAdmin);
    private static readonly (int UserId, UserRole Role) Owner = (2, UserRole.Owner);

    [Fact]
    public async Task GenericSettingsEndpointCannotBypassPolicyScopeValidation()
    {
        await using var db = await CreateAsync();
        var access = new PropertyAccessService(db);
        var controller = new AdminSiteSettingsController(db, new PermissionService(db, access), null!) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext {
                User = new ClaimsPrincipal(new ClaimsIdentity([
                    new Claim(ClaimTypes.NameIdentifier, "1"), new Claim(ClaimTypes.Role, "SuperAdmin")], "test"))
            } }
        };
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => controller.Update(
            CancellationPolicyResolver.GlobalDefaultSettingKey, new UpdateSiteSettingRequest("40"), CancellationToken.None));
        Assert.Contains("cancellation policy configuration service", error.Message);
        Assert.Empty(db.SiteSettings);
    }

    [Fact]
    public void MigrationWidensScopeWithoutBackfillOrChangingReservationSnapshots()
    {
        var migration = new Kooch.Api.Migrations.AddCancellationPolicyResolverFoundation();
        var columns = migration.UpOperations.OfType<AddColumnOperation>().ToArray();
        Assert.Equal(2, columns.Length);
        Assert.All(columns, column => { Assert.True(column.IsNullable); Assert.Null(column.DefaultValue); Assert.Null(column.DefaultValueSql); });
        var scope = Assert.Single(migration.UpOperations.OfType<AlterColumnOperation>());
        Assert.Equal("CancellationPolicies", scope.Table);
        Assert.Equal("PropertyId", scope.Name);
        Assert.True(scope.IsNullable);
        Assert.False(scope.OldColumn.IsNullable);
        Assert.DoesNotContain(migration.UpOperations, operation => operation is SqlOperation or InsertDataOperation or UpdateDataOperation or DeleteDataOperation or DropColumnOperation or DropTableOperation);
        Assert.DoesNotContain(migration.UpOperations.OfType<AddColumnOperation>(), c => c.Table == "Reservations");
        Assert.DoesNotContain(migration.DownOperations.OfType<AlterColumnOperation>(), c => c.DefaultValue is not null);
    }

    [Fact]
    public async Task ConfiguredDefaultsDoNotActivateInheritanceInExistingManualBooking()
    {
        await using var harness = await ReservationTestHarness.CreateAsync(useAuthoritativePricing: true);
        var db = harness.DbContext;
        var room = await db.RoomTypes.SingleAsync(r => r.Id == 20);
        room.BasePrice = 100;
        for (var date = harness.CheckIn; date < harness.CheckOut; date = date.AddDays(1))
            db.Availabilities.Add(new Availability { RoomTypeId = 20, Date = date, AvailableCount = 1, Status = AvailabilityStatus.Available });
        await db.SaveChangesAsync();
        var config = Configuration(db);
        var policy = await config.SavePolicyAsync(Admin, 10, null, new("Future default", "Not active in booking yet", 2, 25));
        await config.SetPropertyDefaultAsync(Admin, 10, policy.Id);
        Assert.Equal(policy.Id, (await new CancellationPolicyResolver(db).ResolveAsync(10)).PolicyId);
        var created = await harness.Service.CreateAsync(new ReservationCreateRequest {
            PropertyId = 10, RoomTypeId = 20, RoomId = 30, GuestId = 40, Adults = 1,
            CheckInDate = harness.CheckIn, CheckOutDate = harness.CheckOut,
        }, harness.SuperAdmin);
        var snapshot = Assert.Single(created.Reservations).CancellationPolicySnapshot;
        Assert.NotNull(snapshot!.CapturedAtUtc);
        Assert.Null(snapshot.Policy);
    }

    [Fact]
    public async Task ExplicitInheritanceResolvesRatePlanThenPropertyThenRuntimeGlobal()
    {
        await using var db = await CreateAsync();
        var config = Configuration(db);
        await config.SetGlobalDefaultAsync(Admin, 30);
        await config.SetPropertyDefaultAsync(Owner, 10, 40);
        await config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.ExplicitPolicy, 41);
        var resolver = new CancellationPolicyResolver(db);
        Assert.Equal(CancellationPolicySource.RatePlan, (await resolver.ResolveAsync(10, 50)).Source);
        Assert.Equal(41, (await resolver.ResolveAsync(10, 50)).PolicyId);
        await config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.Inherit, null);
        Assert.Equal(CancellationPolicySource.Property, (await resolver.ResolveAsync(10, 50)).Source);
        Assert.Equal(40, (await resolver.ResolveAsync(10, 50)).PolicyId);
        Assert.Equal(40, (await resolver.ResolveAsync(10)).PolicyId);
        await config.SetPropertyDefaultAsync(Owner, 10, null);
        Assert.Equal(CancellationPolicySource.Global, (await resolver.ResolveAsync(10, 50)).Source);
        Assert.Equal(30, (await resolver.ResolveAsync(10, 50)).PolicyId);
        await config.SetGlobalDefaultAsync(Admin, null);
        Assert.Equal(CancellationPolicyResolutionStatus.Unconfigured, (await resolver.ResolveAsync(10, 50)).Status);
    }

    [Fact]
    public async Task LegacyNullDoesNotBecomeInheritanceAndLegacyExplicitSelectionStillWorks()
    {
        await using var db = await CreateAsync();
        await Configuration(db).SetGlobalDefaultAsync(Admin, 30);
        await Configuration(db).SetPropertyDefaultAsync(Owner, 10, 40);
        var resolver = new CancellationPolicyResolver(db);
        var legacy = await resolver.ResolveAsync(10, 50);
        Assert.Equal(CancellationPolicyResolutionStatus.LegacyNoPolicy, legacy.Status);
        Assert.Null(legacy.Policy);
        var plan = await db.RatePlans.SingleAsync();
        plan.CancellationPolicyId = 41;
        await db.SaveChangesAsync();
        Assert.Null(plan.CancellationPolicySelection);
        Assert.Equal(41, (await resolver.ResolveAsync(10, 50)).PolicyId);
    }

    [Fact]
    public async Task ExplicitZeroPenaltyIsARealPolicyNotMissingOrInherit()
    {
        await using var db = await CreateAsync();
        var config = Configuration(db);
        var zero = await config.SavePolicyAsync(Owner, 10, null, new("بدون جریمه", "توافق صریح", 0, 0));
        await config.SetGlobalDefaultAsync(Admin, 30);
        await config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.ExplicitPolicy, zero.Id);
        var result = await new CancellationPolicyResolver(db).ResolveAsync(10, 50);
        Assert.Equal(CancellationPolicyResolutionStatus.Resolved, result.Status);
        Assert.Equal(CancellationPolicySource.RatePlan, result.Source);
        Assert.Equal(0, result.Policy!.PenaltyPercentage);
        Assert.Equal(0, result.Policy.FreeCancellationDays);
    }

    [Fact]
    public async Task MissingAndInactiveRuntimeConfigurationNeverResolveToZeroPenalty()
    {
        await using var db = await CreateAsync();
        var resolver = new CancellationPolicyResolver(db);
        Assert.Equal(new(CancellationPolicyResolutionStatus.Unconfigured, null, null, null), await resolver.ResolveAsync(10));
        await Configuration(db).SetGlobalDefaultAsync(Admin, 30);
        var setting = await db.SiteSettings.SingleAsync();
        setting.IsActive = false;
        await db.SaveChangesAsync();
        var result = await resolver.ResolveAsync(10);
        Assert.Equal(CancellationPolicyResolutionStatus.Unconfigured, result.Status);
        Assert.Null(result.Policy);
    }

    [Theory]
    [InlineData("not-an-id")]
    [InlineData("0")]
    [InlineData("-1")]
    [InlineData("999")]
    [InlineData("40")]
    public async Task InvalidOrWrongScopeGlobalConfigurationFailsClosed(string value)
    {
        await using var db = await CreateAsync();
        db.SiteSettings.Add(new SiteSetting { Key = CancellationPolicyResolver.GlobalDefaultSettingKey, Value = value });
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => new CancellationPolicyResolver(db).ResolveAsync(10));
    }

    [Fact]
    public async Task DeletedExplicitPolicyNeverFallsBackToAnotherPolicy()
    {
        await using var db = await CreateAsync();
        await Configuration(db).SetGlobalDefaultAsync(Admin, 30);
        await Configuration(db).SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.ExplicitPolicy, 41);
        var policy = await db.CancellationPolicies.SingleAsync(p => p.Id == 41);
        policy.IsDeleted = true;
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => new CancellationPolicyResolver(db).ResolveAsync(10, 50));
    }

    [Theory]
    [InlineData(-1, "10")]
    [InlineData(0, "-0.01")]
    [InlineData(0, "100.01")]
    [InlineData(0, "12.345")]
    public async Task NewPolicyParametersAreValidatedBeforePersistence(int days, string percent)
    {
        await using var db = await CreateAsync();
        var terms = new CancellationPolicyTerms("Invalid", "", days, decimal.Parse(percent, CultureInfo.InvariantCulture));
        await Assert.ThrowsAsync<ArgumentException>(() => Configuration(db).SavePolicyAsync(Owner, 10, null, terms));
        Assert.Equal(4, await db.CancellationPolicies.CountAsync());
        db.CancellationPolicies.Add(new CancellationPolicy { PropertyId = 10, Name = "Invalid direct write",
            FreeCancellationDays = days, PenaltyPercentage = terms.PenaltyPercentage });
        await Assert.ThrowsAsync<ArgumentException>(() => db.SaveChangesAsync());
    }

    [Theory]
    [InlineData("0")]
    [InlineData("100")]
    [InlineData("12.34")]
    public async Task ValidPercentagesAndNullableHistoricalTermsArePreserved(string percent)
    {
        await using var db = await CreateAsync();
        var policy = await Configuration(db).SavePolicyAsync(Owner, 10, null,
            new("Valid", "", null, decimal.Parse(percent, CultureInfo.InvariantCulture)));
        Assert.Null(policy.Policy.FreeCancellationDays);
        Assert.Equal(decimal.Parse(percent, CultureInfo.InvariantCulture), policy.Policy.PenaltyPercentage);
        var incomplete = await Configuration(db).SavePolicyAsync(Owner, 10, null, new("Historical-style metadata", "", null, null));
        Assert.Null(incomplete.Policy.PenaltyPercentage);
    }

    [Fact]
    public async Task ConfigurationPreservesPropertyOwnershipAndGlobalPermissionBoundaries()
    {
        await using var db = await CreateAsync();
        var config = Configuration(db);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => config.SetPropertyDefaultAsync(Owner, 11, null));
        await Assert.ThrowsAsync<InvalidOperationException>(() => config.SetPropertyDefaultAsync(Owner, 10, 42));
        await Assert.ThrowsAsync<InvalidOperationException>(() => config.SetGlobalDefaultAsync(Admin, 40));
        await Assert.ThrowsAsync<InvalidOperationException>(() => config.SetPropertyDefaultAsync(Owner, 10, 30));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => config.SavePolicyAsync(Owner, 10, 42, new("Wrong scope", "", 0, 0)));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => config.SavePolicyAsync(Owner, null, null, new("Global", "", 0, 0)));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => config.SetGlobalDefaultAsync((4, UserRole.AdminAssistant), 30));
        db.UserPermissions.Add(new UserPermission { UserId = 4, PermissionKey = PermissionKey.ManageSettings, IsAllowed = true });
        await db.SaveChangesAsync();
        await config.SetGlobalDefaultAsync((4, UserRole.AdminAssistant), 30);
        Assert.Equal(30, (await new CancellationPolicyResolver(db).ResolveAsync(10)).PolicyId);
    }

    [Fact]
    public async Task RatePlanSelectionValidatesPermissionRoomPropertyAndSelectionShape()
    {
        await using var db = await CreateAsync();
        var config = Configuration(db);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => config.SetRatePlanSelectionAsync((3, UserRole.Owner), 10, 20, 50, CancellationPolicySelectionMode.Inherit, null));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => config.SetRatePlanSelectionAsync(Admin, 11, 20, 50, CancellationPolicySelectionMode.Inherit, null));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => config.SetRatePlanSelectionAsync(Admin, 10, 21, 50, CancellationPolicySelectionMode.Inherit, null));
        await Assert.ThrowsAsync<ArgumentException>(() => config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.Inherit, 40));
        await Assert.ThrowsAsync<ArgumentException>(() => config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.ExplicitPolicy, null));
        await Assert.ThrowsAsync<ArgumentException>(() => config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, (CancellationPolicySelectionMode)99, null));
        await Assert.ThrowsAsync<InvalidOperationException>(() => config.SetRatePlanSelectionAsync(Owner, 10, 20, 50, CancellationPolicySelectionMode.ExplicitPolicy, 42));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => new CancellationPolicyResolver(db).ResolveAsync(11, 50));
        Assert.Null((await db.RatePlans.SingleAsync()).CancellationPolicySelection);
    }

    [Fact]
    public async Task ResolverIsNoTrackingAndConfigurationDoesNotTouchHistoricalSnapshots()
    {
        await using var db = await CreateAsync();
        var historical = new Reservation { Id = 70, ClientId = 2, PropertyId = 10, RoomTypeId = 20 };
        var absent = new Reservation { Id = 71, ClientId = 2, PropertyId = 10, RoomTypeId = 20 };
        ReservationCancellationPolicy.Capture(absent, null, DateTime.UtcNow);
        db.Reservations.AddRange(historical, absent);
        await db.SaveChangesAsync();
        await Configuration(db).SetGlobalDefaultAsync(Admin, 30);
        await Configuration(db).SetPropertyDefaultAsync(Owner, 10, 40);
        db.ChangeTracker.Clear();
        Assert.Equal(40, (await new CancellationPolicyResolver(db).ResolveAsync(10)).PolicyId);
        Assert.Empty(db.ChangeTracker.Entries());
        Assert.Null(ReservationCancellationPolicy.Read(await db.Reservations.AsNoTracking().SingleAsync(r => r.Id == 70)).CapturedAtUtc);
        var captured = ReservationCancellationPolicy.Read(await db.Reservations.AsNoTracking().SingleAsync(r => r.Id == 71));
        Assert.NotNull(captured.CapturedAtUtc);
        Assert.Null(captured.Policy);
        Assert.Empty(db.CancellationFinancialResolutions);
        Assert.Empty(db.WalletEntries);
    }

    private static CancellationPolicyConfigurationService Configuration(KoochDbContext db)
    {
        var access = new PropertyAccessService(db);
        return new(db, access, new PermissionService(db, access));
    }

    private static async Task<KoochDbContext> CreateAsync()
    {
        var db = new KoochDbContext(new DbContextOptionsBuilder<KoochDbContext>()
            .UseInMemoryDatabase($"policy-foundation-{Guid.NewGuid():N}").Options);
        db.Users.AddRange(
            new User { Id = 1, Role = UserRole.SuperAdmin, IsActive = true, PasswordHash = "test" },
            new User { Id = 2, Role = UserRole.Owner, IsActive = true, PasswordHash = "test" },
            new User { Id = 3, Role = UserRole.Owner, IsActive = true, PasswordHash = "test" },
            new User { Id = 4, Role = UserRole.AdminAssistant, IsActive = true, PasswordHash = "test" });
        db.Properties.AddRange(new Property { Id = 10, OwnerId = 2, Name = "Own" }, new Property { Id = 11, OwnerId = 3, Name = "Other" });
        db.UserPropertyAccesses.Add(new UserPropertyAccess { UserId = 2, PropertyId = 10,
            PropertyRole = PropertyUserRole.PropertyOwner, PermissionMatrixJson = JsonSerializer.Serialize(PropertyPermissionMatrixDefaults.CreateOwner()) });
        db.RoomTypes.AddRange(new RoomType { Id = 20, PropertyId = 10, Name = "Own room" }, new RoomType { Id = 21, PropertyId = 11, Name = "Other room" });
        db.CancellationPolicies.AddRange(
            new CancellationPolicy { Id = 30, Name = "Global", FreeCancellationDays = 5, PenaltyPercentage = 100 },
            new CancellationPolicy { Id = 40, PropertyId = 10, Name = "Property", FreeCancellationDays = 3, PenaltyPercentage = 50 },
            new CancellationPolicy { Id = 41, PropertyId = 10, Name = "RatePlan", FreeCancellationDays = 1, PenaltyPercentage = 20 },
            new CancellationPolicy { Id = 42, PropertyId = 11, Name = "Other property", PenaltyPercentage = 10 });
        db.RatePlans.Add(new RatePlan { Id = 50, RoomTypeId = 20, Name = "Legacy", IsActive = true });
        await db.SaveChangesAsync();
        return db;
    }
}

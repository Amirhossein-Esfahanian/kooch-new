using System.Text.Json;
using Kooch.Api.Data;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public class PropertyPermissionMetadataTests
{
    [Fact]
    public async Task Metadata_UsesCanonicalPropertyDefinitionsAndActorPermissions()
    {
        await using var dbContext = await CreateContextAsync();
        var service = CreateService(dbContext);

        var metadata = await service.GetPermissionMetadataAsync(ManagerUserId, PropertyId);

        Assert.Equal(11, metadata.Groups.Count);
        Assert.Equal(["view", "create", "edit", "delete", "export"],
            metadata.Actions.Select(action => action.Key));
        Assert.Contains(metadata.Groups, group =>
            group.Key == "Users" &&
            group.Label == "کاربران اقامتگاه" &&
            group.SupportedActions.SequenceEqual(metadata.Actions.Select(action => action.Key)));
        Assert.DoesNotContain(metadata.Groups, group =>
            group.Key.Contains("Admin", StringComparison.OrdinalIgnoreCase) ||
            group.Key.Contains("Global", StringComparison.OrdinalIgnoreCase));

        Assert.True(metadata.ActorAssignablePermissions["Users"].View);
        Assert.True(metadata.ActorAssignablePermissions["Users"].Create);
        Assert.False(metadata.ActorAssignablePermissions["Users"].Delete);
        Assert.True(metadata.ActorAssignablePermissions["Rooms"].Edit);
        Assert.False(metadata.ActorAssignablePermissions["Financial"].View);

        var managerDefaults = metadata.RoleDefaults[PropertyUserRole.Manager];
        Assert.True(managerDefaults["Bookings"].Export);
        Assert.True(managerDefaults["Rooms"].Delete);
        Assert.False(managerDefaults["Users"].Delete);
        Assert.All(metadata.RoleDefaults.Values, matrix =>
            Assert.Equal(metadata.Groups.Select(group => group.Key), matrix.Keys));
    }

    [Fact]
    public async Task Metadata_IsDeniedOutsideActorsCurrentProperty()
    {
        await using var dbContext = await CreateContextAsync();
        var service = CreateService(dbContext);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            service.GetPermissionMetadataAsync(ManagerUserId, OtherPropertyId));
    }

    [Fact]
    public async Task Metadata_GivesSuperAdminCanonicalOwnerAssignableMatrix()
    {
        await using var dbContext = await CreateContextAsync();
        var service = CreateService(dbContext);

        var metadata = await service.GetPermissionMetadataAsync(SuperAdminUserId, PropertyId);

        Assert.All(metadata.ActorAssignablePermissions.Values, actions =>
        {
            Assert.True(actions.View);
            Assert.True(actions.Create);
            Assert.True(actions.Edit);
            Assert.True(actions.Delete);
            Assert.True(actions.Export);
        });
        Assert.True(metadata.ActorAssignablePermissions["Bookings"].OverrideOccupancy);
        Assert.Contains(metadata.Actions, action => action.Key == "overrideOccupancy" &&
            action.Label == "ثبت رزرو استثنایی خارج از ظرفیت");
        Assert.Equal(new[] { "Bookings" }, metadata.Groups.Where(group =>
            group.SupportedActions.Contains("overrideOccupancy")).Select(group => group.Key));
        Assert.All(metadata.RoleDefaults.Values, matrix =>
            Assert.All(matrix.Values, actions => Assert.False(actions.OverrideOccupancy)));
    }

    [Fact]
    public async Task OccupancyPermission_OwnerMetadataDoesNotExposeSpecialAction()
    {
        await using var db = await CreateContextAsync();
        var metadata = await CreateService(db).GetPermissionMetadataAsync(ManagerUserId, PropertyId);
        Assert.DoesNotContain(metadata.Actions, action => action.Key == "overrideOccupancy");
        Assert.All(metadata.Groups, group => Assert.DoesNotContain("overrideOccupancy", group.SupportedActions));
        Assert.False(metadata.ActorAssignablePermissions["Bookings"].OverrideOccupancy);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OccupancyPermission_AdminAssistantDelegationUsesPropertyPermission(bool allowed)
    {
        await using var db = await CreateContextAsync();
        (await db.Users.SingleAsync(u => u.Id == ManagerUserId)).Role = UserRole.AdminAssistant;
        var access = await db.UserPropertyAccesses.SingleAsync();
        access.PermissionMatrixJson = JsonSerializer.Serialize(new PermissionMatrixDto {
            ["Users"] = new() { View = true, Edit = true },
            ["Bookings"] = new() { OverrideOccupancy = allowed }
        });
        db.UserPermissions.AddRange(
            new UserPermission { UserId = ManagerUserId, PermissionKey = PermissionKey.ManageUsers, IsAllowed = true },
            new UserPermission { UserId = ManagerUserId, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        await db.SaveChangesAsync();
        var service = CreateService(db);
        var metadata = await service.GetPermissionMetadataAsync(ManagerUserId, PropertyId);
        Assert.Contains(metadata.Actions, a => a.Key == "overrideOccupancy");
        Assert.Equal(allowed, metadata.ActorAssignablePermissions["Bookings"].OverrideOccupancy);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.GetPermissionMetadataAsync(ManagerUserId, OtherPropertyId));
    }

    [Fact]
    public async Task OccupancyCapability_IsAbsentFromOwnerContracts_ButAvailableToScopedAdmin()
    {
        await using var db = await CreateContextAsync();
        (await db.Users.SingleAsync(u => u.Id == SuperAdminUserId)).PhoneNumber = "09121234567";
        var target = CreateUser(5, UserRole.AdminAssistant, "target");
        db.Users.Add(target);
        db.UserPropertyAccesses.Add(new() { UserId = target.Id, PropertyId = PropertyId,
            PropertyRole = PropertyUserRole.Reception, Status = PropertyUserStatus.Active,
            IsActive = true, PermissionMatrixJson = "{}" });
        await db.SaveChangesAsync();
        var service = CreateService(db);
        var lookup = new PropertyUserCandidateRequest { Mobile = "09121234567" };

        var ownerCandidate = await service.ResolveCandidateAsync(ManagerUserId, PropertyId, lookup);
        Assert.IsType<PropertyUserCandidateResponse>(ownerCandidate);
        Assert.DoesNotContain("CanReceiveOccupancyOverride", JsonSerializer.Serialize(ownerCandidate));
        var ownerMembers = await service.GetUsersAsync(ManagerUserId, UserRole.Client, PropertyId);
        Assert.All(ownerMembers, member => Assert.Null(member.CanReceiveOccupancyOverride));
        Assert.DoesNotContain("CanReceiveOccupancyOverride", JsonSerializer.Serialize(ownerMembers));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.ResolveCandidateAsync(
            ManagerUserId, OtherPropertyId, lookup));

        var adminCandidate = await service.ResolveCandidateAsync(SuperAdminUserId, PropertyId, lookup);
        Assert.True(Assert.IsType<AdminPropertyUserCandidateResponse>(adminCandidate).CanReceiveOccupancyOverride);
        Assert.Contains("CanReceiveOccupancyOverride", JsonSerializer.Serialize(adminCandidate));
        var adminMembers = await service.GetUsersAsync(SuperAdminUserId, UserRole.SuperAdmin, PropertyId);
        Assert.True(adminMembers.Single(member => member.UserId == target.Id).CanReceiveOccupancyOverride);
        Assert.Contains("CanReceiveOccupancyOverride", JsonSerializer.Serialize(adminMembers));
    }

    [Fact]
    public async Task OccupancyPermission_NewAdminMembershipLoadsSavedPermission()
    {
        await using var db = await CreateContextAsync();
        var target = CreateUser(5, UserRole.AdminAssistant, "target");
        target.PhoneNumber = "09121234567";
        db.Users.Add(target);
        await db.SaveChangesAsync();
        var service = CreateService(db);
        var candidate = await service.ResolveCandidateAsync(SuperAdminUserId, PropertyId,
            new() { Mobile = target.PhoneNumber });
        Assert.True(Assert.IsType<AdminPropertyUserCandidateResponse>(candidate).CanReceiveOccupancyOverride);
        Assert.Contains("CanReceiveOccupancyOverride", JsonSerializer.Serialize(candidate));
        var member = await service.CreateUserAsync(SuperAdminUserId, UserRole.SuperAdmin, PropertyId,
            new() { Mobile = target.PhoneNumber, Role = PropertyUserRole.Reception,
                Status = PropertyUserStatus.Active, IsActive = true,
                Permissions = new() { ["Bookings"] = new() { OverrideOccupancy = true } } });
        Assert.Equal(target.Id, member.UserId);
        Assert.True(member.CanReceiveOccupancyOverride);
        Assert.True(member.Permissions["Bookings"].OverrideOccupancy);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OccupancyPermission_AssignmentRequiresAdministrativeTarget_AndRoundTrips(bool adminTarget)
    {
        await using var db = await CreateContextAsync();
        var user = await db.Users.SingleAsync(u => u.Id == ManagerUserId);
        user.Role = adminTarget ? UserRole.AdminAssistant : UserRole.Client;
        user.PhoneNumber = "09121234567";
        await db.SaveChangesAsync();
        var service = CreateService(db);
        var request = new PropertyUserRequest { FullName = "مدیر آزمون", Mobile = user.PhoneNumber,
            Email = user.Email, Role = PropertyUserRole.Manager, Status = PropertyUserStatus.Active, IsActive = true,
            Permissions = new() { ["Bookings"] = new() { OverrideOccupancy = true } } };
        if (!adminTarget)
        {
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => service.UpdateUserAsync(
                SuperAdminUserId, UserRole.SuperAdmin, PropertyId, ManagerUserId, request));
            Assert.DoesNotContain("OverrideOccupancy", (await db.UserPropertyAccesses.SingleAsync()).PermissionMatrixJson);
            return;
        }
        var result = await service.UpdateUserAsync(SuperAdminUserId, UserRole.SuperAdmin,
            PropertyId, ManagerUserId, request);
        Assert.True(result.CanReceiveOccupancyOverride);
        Assert.True(result.Permissions["Bookings"].OverrideOccupancy);
        Assert.True((await service.GetUsersAsync(SuperAdminUserId, UserRole.SuperAdmin, PropertyId))
            .Single(u => u.UserId == ManagerUserId).Permissions["Bookings"].OverrideOccupancy);
        request.Permissions["Bookings"].OverrideOccupancy = false;
        var revoked = await service.UpdateUserAsync(SuperAdminUserId, UserRole.SuperAdmin,
            PropertyId, ManagerUserId, request);
        Assert.False(revoked.Permissions["Bookings"].OverrideOccupancy);
    }

    [Fact]
    public async Task OccupancyPermission_NonAdminActorCannotDelegate_EvenToAdminTarget()
    {
        await using var db = await CreateContextAsync();
        var target = CreateUser(5, UserRole.AdminAssistant, "target");
        target.PhoneNumber = "09121234567";
        db.Users.Add(target);
        db.UserPropertyAccesses.Add(new() { UserId = 5, PropertyId = PropertyId,
            PropertyRole = PropertyUserRole.Reception, Status = PropertyUserStatus.Active, IsActive = true,
            PermissionMatrixJson = "{}" });
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => CreateService(db).UpdateUserAsync(
            ManagerUserId, UserRole.Client, PropertyId, target.Id,
            new() { FullName = "مدیر آزمون", Mobile = target.PhoneNumber, Email = target.Email,
                Role = PropertyUserRole.Reception, Status = PropertyUserStatus.Active, IsActive = true,
                Permissions = new() { ["Bookings"] = new() { OverrideOccupancy = true } } }));
    }

    private static PropertyUserService CreateService(KoochDbContext dbContext)
    {
        var authorization = new PropertyAccessService(dbContext);
        return new PropertyUserService(
            dbContext,
            authorization,
            null!,
            null!);
    }

    private static async Task<KoochDbContext> CreateContextAsync()
    {
        var options = new DbContextOptionsBuilder<KoochDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        var dbContext = new KoochDbContext(options);
        dbContext.Users.AddRange(
            CreateUser(SuperAdminUserId, UserRole.SuperAdmin, "admin"),
            CreateUser(OwnerUserId, UserRole.Client, "owner"),
            CreateUser(OtherOwnerUserId, UserRole.Client, "other-owner"),
            CreateUser(ManagerUserId, UserRole.Client, "manager"));
        dbContext.Destinations.Add(new Destination
        {
            Id = DestinationId,
            Name = "Kashan",
            Slug = "kashan",
            Country = "Iran"
        });
        dbContext.Properties.AddRange(
            CreateProperty(PropertyId, OwnerUserId, "First property"),
            CreateProperty(OtherPropertyId, OtherOwnerUserId, "Other property"));
        dbContext.UserPropertyAccesses.Add(new UserPropertyAccess
        {
            UserId = ManagerUserId,
            PropertyId = PropertyId,
            PropertyRole = PropertyUserRole.Manager,
            Status = PropertyUserStatus.Active,
            IsActive = true,
            PermissionMatrixJson = JsonSerializer.Serialize(new PermissionMatrixDto
            {
                ["Users"] = new PermissionActionsDto { View = true, Create = true, Edit = true },
                ["Rooms"] = new PermissionActionsDto { View = true, Edit = true }
            })
        });
        await dbContext.SaveChangesAsync();
        return dbContext;
    }

    private static User CreateUser(int id, UserRole role, string identifier) => new()
    {
        Id = id,
        FirstName = identifier,
        LastName = "user",
        Email = $"{identifier}@example.test",
        PasswordHash = "not-used",
        Role = role,
        IsActive = true
    };

    private static Property CreateProperty(int id, int ownerId, string name) => new()
    {
        Id = id,
        OwnerId = ownerId,
        DestinationId = DestinationId,
        Name = name,
        Slug = name.Replace(' ', '-').ToLowerInvariant(),
        Description = name,
        Address = "Test address",
        City = "Kashan",
        Country = "Iran",
        Status = PropertyStatus.Approved,
        Type = PropertyType.TraditionalHouse,
        InventoryMode = InventoryMode.NamedRooms
    };

    private const int SuperAdminUserId = 1;
    private const int OwnerUserId = 2;
    private const int OtherOwnerUserId = 3;
    private const int ManagerUserId = 4;
    private const int DestinationId = 10;
    private const int PropertyId = 100;
    private const int OtherPropertyId = 200;
}

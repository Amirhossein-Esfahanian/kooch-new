using System.Text.Json;
using Kooch.Api.Dtos.PropertyUsers;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class ManualRoomOptionEligibilityTests
{
    private static readonly ChildOccupancyRules Rules = new(4, 5, 12, 1);

    private static ManualBookingRoomTypeOption Option(int id, int capacity, int count = 1,
        InventoryMode mode = InventoryMode.TypeBasedInventory) => new()
    {
        RoomTypeId = id, Name = $"Room {id}", BaseCapacity = capacity, AvailableCount = count,
        InventoryMode = mode, Rooms = mode == InventoryMode.NamedRooms
            ? Enumerable.Range(0, count).Select(i => new AvailableRoomResponse { Id = id * 100 + i, RoomTypeId = id }).ToArray() : []
    };

    private static void Evaluate(ManualBookingRoomTypeOption[] options, ManualBookingEligibilityQuery query,
        bool authorized = true, IReadOnlyDictionary<int, RoomTypeOccupancyCapacity>? capacities = null) =>
        ManualBookingAvailabilityService.EvaluateOptions(options, capacities ?? options.ToDictionary(o => o.RoomTypeId,
            o => new RoomTypeOccupancyCapacity(o.BaseCapacity!.Value, 0, false, 0)), Rules, query, authorized);

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory, 2)]
    [InlineData(InventoryMode.TypeBasedInventory, 3)]
    [InlineData(InventoryMode.NamedRooms, 2)]
    [InlineData(InventoryMode.NamedRooms, 3)]
    public void FullSingleRoomSelection_DoesNotChangeOtherOptionsOccupancyStatus(InventoryMode mode, int selectedType)
    {
        var options = new[] { Option(1, 1, mode: mode), Option(2, 2, mode: mode), Option(3, 3, mode: mode) };
        var query = new ManualBookingEligibilityQuery { Adults = 3, RequestedRoomCount = 1 };
        Evaluate(options, query);
        var before = options.Select(o => o.Eligibility.Status).ToArray();
        if (mode == InventoryMode.NamedRooms) query.RoomIds = [selectedType * 100];
        else query.RoomTypeSelections = [new() { RoomTypeId = selectedType, Quantity = 1 }];
        Evaluate(options, query);
        Assert.Equal(before, options.Select(o => o.Eligibility.Status));
        Assert.DoesNotContain(options, o => o.Eligibility.Reasons.Contains("RequestedRoomCountExceeded"));
    }

    [Fact]
    public void FullMixedSelection_EvaluatesReplacementCombinationsWithoutWholePartyComparison()
    {
        var options = new[] { Option(1, 1), Option(2, 2), Option(3, 3) };
        Evaluate(options, new() { Adults = 3, RequestedRoomCount = 2,
            RoomTypeSelections = [new() { RoomTypeId = 1, Quantity = 1 }, new() { RoomTypeId = 2, Quantity = 1 }] });
        Assert.All(options, option => Assert.Equal("Normal", option.Eligibility.Status));
    }

    [Fact]
    public void OverrideContributors_RequireAnActualResolvableDeficitAndAuthorization()
    {
        GuestRoomTypeSelection[] rooms = [new(1, new(1, 0, false, 0), 1), new(2, new(2, 1, false, 0), 1)];
        Assert.Empty(GuestRoomAllocator.FindOverrideContributors(Rules, 3, [8], rooms, true));
        Assert.Empty(GuestRoomAllocator.FindOverrideContributors(Rules, 4, [8], rooms, false));
        var contributors = GuestRoomAllocator.FindOverrideContributors(Rules, 4, [8], rooms, true);
        Assert.NotEmpty(contributors);
        Assert.All(contributors, id => Assert.Contains(rooms, room => room.RoomTypeId == id));
        Assert.Empty(GuestRoomAllocator.FindOverrideContributors(Rules, 6, [8], rooms, true));
        Assert.Empty(GuestRoomAllocator.FindOverrideContributors(Rules, 3, [8, 8], rooms, true));
    }

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory, true)]
    [InlineData(InventoryMode.TypeBasedInventory, false)]
    [InlineData(InventoryMode.NamedRooms, true)]
    [InlineData(InventoryMode.NamedRooms, false)]
    public void ThreeAdults_AreEvaluatedBeforeSelection_WithoutApprovingOverride(InventoryMode mode, bool authorized)
    {
        var options = new[] { Option(1, 1, mode: mode), Option(2, 2, mode: mode), Option(3, 3, mode: mode) };
        var query = new ManualBookingEligibilityQuery { Adults = 3, RequestedRoomCount = 1 };
        Evaluate(options, query, authorized);
        Assert.Equal(new[] { "Invalid", authorized ? "Exceptional" : "Invalid", "Normal" },
            options.Select(o => o.Eligibility.Status));
        Assert.Contains(authorized ? "ExplicitOverrideRequired" : "OverridePermissionRequired", options[1].Eligibility.Reasons);
        Assert.Empty(query.RoomIds); Assert.Empty(query.RoomTypeSelections);
    }

    [Theory]
    [InlineData(InventoryMode.TypeBasedInventory)]
    [InlineData(InventoryMode.NamedRooms)]
    public void MixedCombination_PreservesSelectedUnits_AndDoesNotCompareEachRoomWithWholeParty(InventoryMode mode)
    {
        var options = new[] { Option(1, 1, mode: mode), Option(2, 2, mode: mode) };
        var query = new ManualBookingEligibilityQuery { Adults = 3, RequestedRoomCount = 2 };
        if (mode == InventoryMode.NamedRooms) query.RoomIds = [100];
        else query.RoomTypeSelections = [new() { RoomTypeId = 1, Quantity = 1 }];
        Evaluate(options, query, authorized: false);
        Assert.All(options, o => Assert.Equal("Normal", o.Eligibility.Status));
    }

    [Fact]
    public void RepeatedUnits_UseAvailableInventory_AndOnlyNecessaryExceptionalPlaces()
    {
        var options = new[] { Option(1, 2, 2) };
        Evaluate(options, new() { Adults = 5, RequestedRoomCount = 2,
            RoomTypeSelections = [new() { RoomTypeId = 1, Quantity = 2 }] });
        Assert.Equal("Exceptional", options[0].Eligibility.Status);
        options[0].AvailableCount = 1;
        Evaluate(options, new() { Adults = 3, RequestedRoomCount = 2 });
        Assert.Equal("Undetermined", options[0].Eligibility.Status);
        Assert.Contains("NoFeasibleCompletionEstablished", options[0].Eligibility.Reasons);
    }

    [Theory]
    [InlineData(3, 1, 1, "Normal")]
    [InlineData(3, 0, 1, "Invalid")]
    [InlineData(16, 0, 1, "Exceptional")]
    [InlineData(3, 1, 2, "Invalid")]
    public void ChildClassification_IndependentChildCapacity_AndActualAdultMinimumArePreserved(
        int age, int childCapacity, int rooms, string expected)
    {
        var options = new[] { Option(1, 1, 2) };
        Evaluate(options, new() { Adults = 1, Children = 1, ChildAges = [age], RequestedRoomCount = rooms },
            capacities: new Dictionary<int, RoomTypeOccupancyCapacity> { [1] = new(1, childCapacity, false, 0) });
        Assert.Equal(expected, options[0].Eligibility.Status);
        if (rooms == 2) Assert.Contains("ActualAdultRequiredPerUnit", options[0].Eligibility.Reasons);
    }

    [Fact]
    public void MissingCriteria_AndStaleSelections_AreExplicitlyUndetermined()
    {
        var options = new[] { Option(1, 2) };
        Evaluate(options, new());
        Assert.Equal("Undetermined", options[0].Eligibility.Status);
        Assert.Contains("MissingGuestCriteria", options[0].Eligibility.Reasons);
        Evaluate(options, new() { Adults = 2, RequestedRoomCount = 1, RoomIds = [999] });
        Assert.Equal("Undetermined", options[0].Eligibility.Status);
        Assert.Contains("SelectedInventoryChanged", options[0].Eligibility.Reasons);
    }

    [Fact]
    public void BoundedSearch_DoesNotDeclareIncompleteCombinationsInvalid()
    {
        var options = Enumerable.Range(1, 20).Select(id => Option(id, 1, 20)).ToArray();
        Evaluate(options, new() { Adults = 100, RequestedRoomCount = 20 });
        Assert.All(options, o => Assert.Equal("Undetermined", o.Eligibility.Status));
        Assert.Contains(options, o => o.Eligibility.Reasons.Contains("EvaluationLimitReached"));
    }

    [Fact]
    public void InvalidGuestCriteria_AreRejectedRatherThanDefaulted()
    {
        Assert.Throws<ArgumentException>(() => Evaluate([Option(1, 2)],
            new() { Adults = 2, RequestedRoomCount = 1, Children = 1 }));
        Assert.Throws<ArgumentException>(() => Evaluate([Option(1, 2)],
            new() { Adults = 2, RequestedRoomCount = 1, Children = 1, ChildAges = [18] }));
    }

    [Theory]
    [InlineData(false, UserRole.AdminAssistant, "Invalid")]
    [InlineData(true, UserRole.AdminAssistant, "Exceptional")]
    [InlineData(true, UserRole.Owner, "Invalid")]
    public async Task Availability_UsesActualAdminAndPropertyScopedOverrideGrant(bool grant, UserRole role, string expected)
    {
        await using var h = await ReservationTestHarness.CreateAsync();
        var db = h.DbContext;
        var type = await db.RoomTypes.SingleAsync(t => t.Id == 20);
        type.InventoryMode = InventoryMode.TypeBasedInventory; type.MaxAdults = 2;
        type.MaxChildren = 0; type.AllowExtraGuest = false; type.TotalInventory = 1; type.BasePrice = 100;
        db.Users.Add(new User { Id = 8, Role = role, FirstName = "Test", LastName = "Admin", IsActive = true });
        db.UserPropertyAccesses.Add(new UserPropertyAccess { UserId = 8, PropertyId = 10,
            PropertyRole = PropertyUserRole.Manager, PermissionMatrixJson = JsonSerializer.Serialize(new PermissionMatrixDto {
                ["Bookings"] = new() { View = true, Create = true, OverrideOccupancy = grant } }) });
        db.UserPermissions.Add(new UserPermission { UserId = 8, PermissionKey = PermissionKey.ManageReservations, IsAllowed = true });
        for (var date = h.CheckIn; date < h.CheckOut; date = date.AddDays(1))
        {
            db.Availabilities.Add(new() { RoomTypeId = 20, Date = date, AvailableCount = 1, Status = AvailabilityStatus.Available });
            db.RoomDailyPrices.Add(new() { RoomTypeId = 20, Date = date, BasePrice = 100, GuestType = PricingGuestType.Iranian });
        }
        await db.SaveChangesAsync();
        var children = new ChildPricingRuleResolver(db);
        var pricing = new ReservationPricingService(db, new PricingService(), children, new ReservationRulesResolver(db, children));
        var service = new ManualBookingAvailabilityService(db, h.EffectiveAvailability, pricing, new PropertyAccessService(db));
        var response = await service.GetAsync(10, h.CheckIn, h.CheckOut, PricingGuestType.Iranian,
            eligibility: new() { Adults = 3, RequestedRoomCount = 1 }, actorUserId: 8);
        Assert.Equal(expected, Assert.Single(response.Options).Eligibility.Status);
        Assert.Empty(db.Reservations); Assert.Empty(db.BookingSessions);
        Assert.DoesNotContain(db.ChangeTracker.Entries(), e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted);
    }
}

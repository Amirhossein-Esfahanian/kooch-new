using Kooch.Api.Services;
using Xunit;

namespace Kooch.Api.Tests;

public sealed class GuestRoomAllocatorAutomaticOverrideTests
{
    private static readonly ChildOccupancyRules Rules = new(6, 7, 12, 1);
    private static GuestRoomTypeSelection Rooms(int id, int quantity, int adults, int children = 0) =>
        new(id, new(adults, children, false, 0), quantity);
    private static ManualRoomGroupOverride Approval(int group) => new(group, "هماهنگی انجام شد", true);

    [Theory]
    [InlineData(4, 0)]
    [InlineData(5, 1)]
    [InlineData(6, 2)]
    [InlineData(7, -1)]
    public void AutomaticGroup_TwoDoublesUseOnlyNecessaryOverrides(int adults, int expectedOverrides)
    {
        var result = GuestRoomAllocator.ValidateManualAllocation(Rules, adults, [], [Rooms(10, 2, 2)],
            overrideAuthorized: true, groupOverrides: [Approval(0)]);
        if (expectedOverrides < 0)
        {
            Assert.False(result.IsValid);
            Assert.Empty(result.Rooms);
            Assert.Empty(result.Allocations);
            return;
        }
        Assert.True(result.IsValid);
        Assert.Equal(adults, result.Rooms.Sum(room => room.Adults));
        Assert.All(result.Rooms, room => Assert.InRange(room.Adults, 1, 3));
        Assert.Equal(expectedOverrides, result.Units.Count(unit => unit.Occupancy.Status == OccupancyAllocationStatus.Exceptional));
        Assert.Equal(expectedOverrides, result.Allocations.Count(unit => unit.ApproveOverride));
        Assert.All(result.Allocations.Where(unit => unit.ApproveOverride), unit => {
            Assert.Equal("هماهنگی انجام شد", unit.Reason);
            Assert.True(unit.OwnerGuestSafetyConfirmed);
        });
        var replay = GuestRoomAllocator.ValidateManualAllocation(Rules, adults, [], [Rooms(10, 2, 2)],
            result.Allocations, overrideAuthorized: true);
        Assert.Equal(result.Status, replay.Status);
        Assert.Equal(result.Rooms.Select(room => room.Adults), replay.Rooms.Select(room => room.Adults));
    }

    [Theory]
    [InlineData(5, 0)]
    [InlineData(6, 1)]
    [InlineData(7, -1)]
    public void AutomaticGroup_PrefersSpareStandardCapacityInOtherGroups(int adults, int expectedOverrides)
    {
        var result = GuestRoomAllocator.ValidateManualAllocation(Rules, adults, [],
            [Rooms(10, 1, 2), Rooms(20, 1, 3)], overrideAuthorized: true, groupOverrides: [Approval(0)]);
        Assert.Equal(expectedOverrides >= 0, result.IsValid);
        if (!result.IsValid) { Assert.Empty(result.Rooms); return; }
        Assert.Equal(expectedOverrides, result.Units.Count(unit => unit.Occupancy.Status == OccupancyAllocationStatus.Exceptional));
        Assert.Equal(3, result.Rooms[1].Adults);
        Assert.False(result.Allocations[1].ApproveOverride);
    }

    [Fact]
    public void AutomaticGroup_BindsApprovalToGroupIndex_NotSharedRoomTypeId()
    {
        GuestRoomTypeSelection[] groups = [Rooms(10, 1, 2), Rooms(10, 1, 2)];
        var result = GuestRoomAllocator.ValidateManualAllocation(Rules, 5, [], groups,
            overrideAuthorized: true, groupOverrides: [Approval(1)]);
        Assert.True(result.IsValid);
        Assert.Equal(new[] { 2, 3 }, result.Rooms.Select(room => room.Adults));
        Assert.False(result.Allocations[0].ApproveOverride);
        Assert.True(result.Allocations[1].ApproveOverride);
        Assert.False(GuestRoomAllocator.ValidateManualAllocation(Rules, 6, [], groups,
            overrideAuthorized: true, groupOverrides: [Approval(1)]).IsValid);
    }

    [Fact]
    public void AutomaticGroup_PreservesChildAgesAndClassifications_WithoutExtraChildCapacity()
    {
        GuestRoomTypeSelection[] groups = [Rooms(10, 2, 2, 1)];
        var result = GuestRoomAllocator.ValidateManualAllocation(Rules, 4, [4, 9, 15], groups,
            overrideAuthorized: true, groupOverrides: [Approval(0)]);
        Assert.True(result.IsValid);
        Assert.Equal(new[] { 4, 9, 15 }, result.Rooms.SelectMany(room => room.ChildAges).Order());
        Assert.Equal(4, result.Rooms.Sum(room => room.Adults));
        Assert.Equal(1, result.Units.Sum(unit => unit.Occupancy.StandardResult.FreeChildren));
        Assert.Equal(1, result.Units.Sum(unit => unit.Occupancy.StandardResult.ChildRateChildren));
        Assert.Equal(1, result.Units.Sum(unit => unit.Occupancy.StandardResult.AdultEquivalentChildren));
        Assert.Single(result.Units, unit => unit.Occupancy.Status == OccupancyAllocationStatus.Exceptional);
        Assert.False(GuestRoomAllocator.ValidateManualAllocation(Rules, 4, [4, 9, 10], groups,
            overrideAuthorized: true, groupOverrides: [Approval(0)]).IsValid);
    }

    [Theory]
    [InlineData(false, "هماهنگی", true, ManualAllocationFailure.PermissionDenied)]
    [InlineData(true, "", true, ManualAllocationFailure.OverrideReasonRequired)]
    [InlineData(true, "هماهنگی", false, ManualAllocationFailure.OverrideConfirmationRequired)]
    public void AutomaticGroup_ReusesPermissionReasonAndConsentChecks(bool authorized, string reason,
        bool confirmed, ManualAllocationFailure failure)
    {
        var result = GuestRoomAllocator.ValidateManualAllocation(Rules, 5, [], [Rooms(10, 2, 2)],
            overrideAuthorized: authorized, groupOverrides: [new(0, reason, confirmed)]);
        Assert.False(result.IsValid);
        Assert.Empty(result.Rooms);
        Assert.Empty(result.Allocations);
        Assert.Contains(result.Errors, error => error.Reason == failure);
    }

    [Fact]
    public void AutomaticGroup_PlanIsDeterministic_AndConfiguredExtraCapacityIsStandard()
    {
        GuestRoomTypeSelection[] groups = [new(10, new(2, 1, true, 1), 2), Rooms(20, 1, 2)];
        ManualRoomGroupOverride[] approvals = [new(0, "دلیل اول", true), new(1, "دلیل دوم", true)];
        var first = GuestRoomAllocator.ValidateManualAllocation(Rules, 9, [], groups,
            overrideAuthorized: true, groupOverrides: approvals);
        var second = GuestRoomAllocator.ValidateManualAllocation(Rules, 9, [], groups,
            overrideAuthorized: true, groupOverrides: approvals.Reverse().ToArray());
        Assert.True(first.IsValid);
        Assert.True(second.IsValid);
        Assert.Single(first.Allocations, unit => unit.ApproveOverride);
        Assert.Equal(System.Text.Json.JsonSerializer.Serialize(first.Allocations),
            System.Text.Json.JsonSerializer.Serialize(second.Allocations));
        Assert.All(first.Units.Where(unit => unit.Occupancy.Status == OccupancyAllocationStatus.Exceptional),
            unit => Assert.Equal(1, unit.Occupancy.StandardResult.EffectiveAdultGuests - unit.Occupancy.StandardResult.AdultCapacity));
        Assert.Equal(new RoomTypeOccupancyCapacity(2, 1, true, 1), groups[0].Capacity);
    }

    [Fact]
    public void AutomaticGroup_PreviewCannotAuthorizeCreation_AndStandardRemainsDefault()
    {
        var groups = new[] { Rooms(10, 2, 2) };
        var preview = GuestRoomAllocator.ValidateManualAllocation(Rules, 5, [], groups,
            overrideAuthorized: true, evaluationOnly: true, groupOverrides: [new(0, null, false)]);
        Assert.Equal(OccupancyAllocationStatus.Exceptional, preview.Status);
        Assert.False(GuestRoomAllocator.ValidateManualAllocation(Rules, 5, [], groups,
            preview.Allocations, overrideAuthorized: true).IsValid);
        Assert.False(GuestRoomAllocator.ValidateManualAllocation(Rules, 5, [], groups).IsValid);
        Assert.False(GuestRoomAllocator.Allocate(Rules, 5, [], groups).IsValid);
        Assert.False(GuestRoomAllocator.ValidateManualAllocation(Rules, 1, [15, 15, 15], groups,
            overrideAuthorized: true, groupOverrides: [Approval(0)]).IsValid);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(1)]
    [InlineData(0)]
    public void AutomaticGroup_RejectsUnknownOrDuplicateApprovalIndices(int index)
    {
        ManualRoomGroupOverride[] approvals = index == 0 ? [Approval(0), Approval(0)] : [Approval(index)];
        var result = GuestRoomAllocator.ValidateManualAllocation(Rules, 5, [], [Rooms(10, 2, 2)],
            overrideAuthorized: true, groupOverrides: approvals);
        Assert.False(result.IsValid);
        Assert.Contains(result.Errors, error => error.Reason == ManualAllocationFailure.InvalidInput);
    }
}

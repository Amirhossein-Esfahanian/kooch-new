using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class BookingSessionServiceTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CancellationSnapshot_UsesReviewedRatePlanPolicy_AndReplayKeepsOriginal(bool account)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        string hash;
        await using (var setup = harness.CreateContext())
        {
            var policy = new CancellationPolicy { Id = 80, PropertyId = 1, Name = "Original", Description = "Agreed terms",
                FreeCancellationDays = 0, PenaltyPercentage = null };
            setup.CancellationPolicies.Add(policy);
            setup.RatePlans.Add(new RatePlan { Id = 50, RoomTypeId = 10, Name = "Standard", IsActive = true,
                PriceModifierType = PriceModifierType.FixedAmount, CancellationPolicyId = 80 });
            await setup.SaveChangesAsync();
            hash = ReservationCancellationPolicy.Hash(policy);
        }
        var item = CreateItem(10, 100);
        item.RatePlanId = 50;
        item.CancellationPolicyReviewHash = hash;
        var request = CreateRequest(item);
        request.IdempotencyKey = "cancellation-snapshot";
        var accountItem = CreateAccountItem(10, 100);
        accountItem.RatePlanId = 50;
        accountItem.CancellationPolicyReviewHash = hash;
        var accountRequest = CreateAccountRequest(accountItem);
        await using (var create = harness.CreateService())
        {
            if (account) await create.Service.CreateForAccountAsync(1, accountRequest);
            else await create.Service.CreateAsync(request);
        }
        await using (var update = harness.CreateContext())
        {
            var policy = await update.CancellationPolicies.SingleAsync();
            policy.Name = "Changed";
            policy.FreeCancellationDays = 10;
            policy.PenaltyPercentage = 30;
            await update.SaveChangesAsync();
        }
        await using (var replay = harness.CreateService())
        {
            if (account) await replay.Service.CreateForAccountAsync(1, accountRequest);
            else await replay.Service.CreateAsync(request);
        }
        await using var read = harness.CreateContext();
        var saved = await read.Reservations.SingleAsync();
        Assert.NotNull(saved.CancellationPolicyCapturedAtUtc);
        Assert.Equal("Original", saved.CancellationPolicyNameSnapshot);
        Assert.Equal("Agreed terms", saved.CancellationPolicyDescriptionSnapshot);
        Assert.Equal(0, saved.CancellationFreeDaysSnapshot);
        Assert.Null(saved.CancellationPenaltyPercentageSnapshot);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CancellationSnapshot_ChangedOrUnreviewedTermsRejectBeforeWrites(bool reviewed)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        string? hash = null;
        await using (var setup = harness.CreateContext())
        {
            var policy = new CancellationPolicy { Id = 80, PropertyId = 1, Name = "Terms", Description = "Original" };
            if (reviewed) hash = ReservationCancellationPolicy.Hash(policy);
            policy.Description = "Updated";
            setup.CancellationPolicies.Add(policy);
            setup.RatePlans.Add(new RatePlan { Id = 50, RoomTypeId = 10, Name = "Standard", IsActive = true,
                PriceModifierType = PriceModifierType.FixedAmount, CancellationPolicyId = 80 });
            await setup.SaveChangesAsync();
        }
        var item = CreateItem(10, 100);
        item.RatePlanId = 50;
        item.CancellationPolicyReviewHash = hash;
        await using (var create = harness.CreateService())
        {
            var error = await Assert.ThrowsAsync<InvalidOperationException>(() => create.Service.CreateAsync(CreateRequest(item)));
            Assert.Equal(ReservationCancellationPolicy.ChangedMessage, error.Message);
        }
        await using var read = harness.CreateContext();
        Assert.Empty(await read.Reservations.ToArrayAsync());
        Assert.Empty(await read.BookingSessions.ToArrayAsync());
    }

    [Fact]
    public async Task CancellationSnapshot_NoSelectedPlanDoesNotInferPropertyPolicy()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.CancellationPolicies.Add(new CancellationPolicy { PropertyId = 1, Name = "Not a default", Description = "Ignored" });
            await setup.SaveChangesAsync();
        }
        await using (var create = harness.CreateService()) await create.Service.CreateAsync(CreateRequest(CreateItem(10, 100)));
        await using var read = harness.CreateContext();
        var saved = await read.Reservations.SingleAsync();
        Assert.NotNull(saved.CancellationPolicyCapturedAtUtc);
        Assert.Null(saved.CancellationPolicyNameSnapshot);
        Assert.Null(ReservationCancellationPolicy.Read(saved).Policy);
    }
}

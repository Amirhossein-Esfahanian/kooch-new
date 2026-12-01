using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class PublicBookingOptionsTests
{
    [Fact]
    public async Task CancellationSnapshot_OptionsAndCombinedQuoteExposeAuthoritativeSelectedPlanTerms()
    {
        await using var context = await CreatePricedContextAsync();
        context.Reservations.RemoveRange(context.Reservations);
        var policy = new CancellationPolicy { PropertyId = 1, Name = "Terms", Description = "Review text",
            FreeCancellationDays = null, PenaltyPercentage = 0 };
        var plan = Plan(51, "Alternative", 0);
        plan.CancellationPolicy = policy;
        context.RatePlans.Add(plan);
        await context.SaveChangesAsync();
        var service = AuthoritativeService(context);
        var options = await service.GetAsync("public-property", new DateOnly(2035, 2, 1), new DateOnly(2035, 2, 3), 1, 0, []);
        var offer = Assert.Single(Assert.Single(options.RoomTypes, room => room.RoomTypeId == 10).RatePlans);
        Assert.Equal(ReservationCancellationPolicy.Terms(policy), offer.CancellationPolicy);
        Assert.Equal(ReservationCancellationPolicy.Hash(policy), offer.CancellationPolicyReviewHash);
        var quote = await service.QuoteAsync("public-property", QuoteRequest(4, [], Select(10, 2, 51)));
        Assert.Equal(2, quote.Rooms.Count);
        Assert.All(quote.Rooms, room => {
            Assert.Equal(offer.CancellationPolicy, room.CancellationPolicy);
            Assert.Equal(offer.CancellationPolicyReviewHash, room.CancellationPolicyReviewHash);
        });
    }
}

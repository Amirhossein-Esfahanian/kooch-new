using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Kooch.Api.Authentication;
using Kooch.Api.Data;
using Kooch.Api.Dtos.BookingSessions;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Kooch.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Options;
using Xunit;

namespace Kooch.Api.Tests;

public sealed partial class BookingSessionServiceTests
{
    [Theory]
    [InlineData(InventoryMode.NamedRooms)]
    [InlineData(InventoryMode.TypeBasedInventory)]
    public async Task ExplicitInventoryIsRequiredForEveryOccupiedNightBeforeOnlineCreation(InventoryMode mode)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            (await setup.RoomTypes.SingleAsync(row => row.Id == 10)).InventoryMode = mode;
            setup.Availabilities.Add(new Availability { RoomTypeId = 10, Date = new(2035, 2, 1),
                AvailableCount = 2, Status = AvailabilityStatus.Available });
            await setup.SaveChangesAsync();
        }
        var request = CreateRequest(CreateItem(10, mode == InventoryMode.NamedRooms ? 100 : null));
        await using (var blocked = harness.CreateService())
            await Assert.ThrowsAsync<InvalidOperationException>(() => blocked.Service.CreateAsync(request));
        await using (var setup = harness.CreateContext())
        {
            Assert.Empty(setup.BookingSessions); Assert.Empty(setup.Reservations);
            setup.Availabilities.Add(new Availability { RoomTypeId = 10, Date = new(2035, 2, 2),
                AvailableCount = 2, Status = AvailabilityStatus.Available });
            await setup.SaveChangesAsync();
        }
        await using var allowed = harness.CreateService();
        Assert.Single((await allowed.Service.CreateAsync(request)).Reservations);
    }

    [Fact]
    public async Task OneItem_CreatesOneSessionAndOneIndependentReservation()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateRequest(CreateItem(10, 100));
        request.IdempotencyKey = "   ";

        var result = await scope.Service.CreateAsync(request);

        Assert.NotEqual(0, result.BookingSessionId);
        Assert.Matches("^O-[0-9]{6}$", result.SessionCode);
        var reservation = Assert.Single(result.Reservations);
        Assert.NotEqual(0, reservation.ReservationId);
        Assert.Matches("^R-[0-9]{6}$", reservation.ReservationNumber);
        Assert.Equal(ReservationStatus.Pending, reservation.Status);

        await using var verification = harness.CreateContext();
        var persisted = await verification.BookingSessions
            .Include(session => session.Reservations)
            .SingleAsync();
        Assert.Null(persisted.IdempotencyKey);
        Assert.Null(persisted.CommissionType);
        Assert.Equal(64, persisted.RequestHash?.Length);
        var persistedReservation = Assert.Single(persisted.Reservations);
        Assert.Equal(persisted.Id, persistedReservation.BookingSessionId);
        Assert.Equal(100, persistedReservation.RoomId);
        Assert.Equal(ReservationSource.Website, persistedReservation.Source);
        Assert.Null(persistedReservation.RatePlanId);
        Assert.Equal(CommissionType.Direct, persistedReservation.CommissionType);
        Assert.Null(persistedReservation.RatePlanNameSnapshot);
        Assert.Null(persistedReservation.MealPlanNameSnapshot);
        Assert.Null(persistedReservation.MealPlanSlugSnapshot);
        Assert.Null(persistedReservation.RatePlanPriceModifierTypeSnapshot);
        Assert.Null(persistedReservation.RatePlanPriceModifierValueSnapshot);
        Assert.Empty(await verification.ReservationActivities.ToListAsync());
    }

    [Theory]
    [InlineData(-300000)]
    [InlineData(0)]
    [InlineData(200000)]
    public async Task SelectedRatePlan_SnapshotsDatabaseValuesWithoutChangingBookingAmount(decimal modifier)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.MealPlans.Add(new MealPlan { Id = 70, Name = "Breakfast", Slug = "breakfast" });
            setup.RatePlans.Add(new RatePlan
            {
                Id = 50, RoomTypeId = 10, MealPlanId = 70, Name = "Standard",
                PriceModifierType = PriceModifierType.FixedAmount,
                PriceModifierValue = modifier, IsActive = true
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var item = CreateItem(10, 100);
        item.RatePlanId = 50;
        var result = await scope.Service.CreateAsync(CreateRequest(item));
        var response = Assert.Single(result.Reservations);
        Assert.Equal(50, response.RatePlanId);
        Assert.Equal("Standard", response.RatePlanName);
        Assert.Equal("Breakfast", response.MealPlanName);
        Assert.Equal(100, response.FinalAmount);

        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Equal(50, saved.RatePlanId);
        Assert.Equal("Standard", saved.RatePlanNameSnapshot);
        Assert.Equal("Breakfast", saved.MealPlanNameSnapshot);
        Assert.Equal("breakfast", saved.MealPlanSlugSnapshot);
        Assert.Equal(PriceModifierType.FixedAmount, saved.RatePlanPriceModifierTypeSnapshot);
        Assert.Equal(modifier, saved.RatePlanPriceModifierValueSnapshot);
        Assert.Equal(100, saved.BaseAmount);
        Assert.Equal(100, saved.FinalAmount);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task StandardOffer_SnapshotsDefaultMealPlanWithoutRatePlanOrPricingChanges(bool accountBooking)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.MealPlans.Add(new MealPlan { Id = 70, Name = "Breakfast included", Slug = "breakfast-included" });
            (await setup.RoomTypes.SingleAsync(item => item.Id == 10)).DefaultMealPlanId = 70;
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var result = accountBooking
            ? await scope.Service.CreateForAccountAsync(1, CreateAccountRequest(CreateAccountItem(10, 100)))
            : await scope.Service.CreateAsync(CreateRequest(CreateItem(10, 100)));
        var response = Assert.Single(result.Reservations);
        Assert.Null(response.RatePlanId);
        Assert.Null(response.RatePlanName);
        Assert.Equal("Breakfast included", response.MealPlanName);
        Assert.Equal(100m, response.FinalAmount);

        await using (var change = harness.CreateContext())
        {
            var originalMeal = await change.MealPlans.SingleAsync(item => item.Id == 70);
            originalMeal.Name = "Renamed breakfast";
            originalMeal.Slug = "renamed-breakfast";
            change.MealPlans.Add(new MealPlan { Id = 71, Name = "Room only", Slug = "room-only" });
            (await change.RoomTypes.SingleAsync(item => item.Id == 10)).DefaultMealPlanId = 71;
            await change.SaveChangesAsync();
        }

        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Null(saved.RatePlanId);
        Assert.Null(saved.RatePlanNameSnapshot);
        Assert.Equal("Breakfast included", saved.MealPlanNameSnapshot);
        Assert.Equal("breakfast-included", saved.MealPlanSlugSnapshot);
        Assert.Null(saved.RatePlanPriceModifierTypeSnapshot);
        Assert.Null(saved.RatePlanPriceModifierValueSnapshot);
        Assert.Equal(100m, saved.FinalAmount);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task StandardOffer_WithoutUsableDefaultMealPlan_KeepsMealSnapshotsNull(bool deletedMeal)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        if (deletedMeal)
        {
            await using var setup = harness.CreateContext();
            setup.MealPlans.Add(new MealPlan { Id = 70, Name = "Deleted", Slug = "deleted", IsDeleted = true });
            (await setup.RoomTypes.SingleAsync(item => item.Id == 10)).DefaultMealPlanId = 70;
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var result = await scope.Service.CreateAsync(CreateRequest(CreateItem(10, 100)));
        Assert.Null(Assert.Single(result.Reservations).MealPlanName);
        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Null(saved.MealPlanNameSnapshot);
        Assert.Null(saved.MealPlanSlugSnapshot);
        Assert.Null(saved.RatePlanId);
    }

    [Theory]
    [InlineData(true, false, false, false, "Property meal")]
    [InlineData(false, true, false, false, "Room meal")]
    [InlineData(true, true, false, false, "Room meal")]
    [InlineData(false, false, false, false, null)]
    [InlineData(true, true, false, true, "Property meal")]
    [InlineData(true, false, true, false, null)]
    public async Task StandardOffer_SnapshotsEffectiveMealPlanWithoutChangingPrice(
        bool propertyDefault, bool roomDefault, bool deletedPropertyMeal,
        bool deletedRoomMeal, string? expectedName)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.MealPlans.AddRange(
                new MealPlan { Id = 70, Name = "Property meal", Slug = "property-meal", IsDeleted = deletedPropertyMeal },
                new MealPlan { Id = 71, Name = "Room meal", Slug = "room-meal", IsDeleted = deletedRoomMeal });
            var property = await setup.Properties.SingleAsync(item => item.Id == 1);
            property.DefaultMealPlanId = propertyDefault ? 70 : null;
            (await setup.RoomTypes.SingleAsync(item => item.Id == 10)).DefaultMealPlanId = roomDefault ? 71 : null;
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var result = await scope.Service.CreateAsync(CreateRequest(CreateItem(10, 100)));
        var response = Assert.Single(result.Reservations);
        Assert.Null(response.RatePlanId);
        Assert.Equal(expectedName, response.MealPlanName);
        Assert.Equal(100m, response.FinalAmount);

        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Null(saved.RatePlanId);
        Assert.Null(saved.RatePlanNameSnapshot);
        Assert.Equal(expectedName, saved.MealPlanNameSnapshot);
        Assert.Equal(expectedName?.ToLowerInvariant().Replace(' ', '-'), saved.MealPlanSlugSnapshot);
        Assert.Null(saved.RatePlanPriceModifierTypeSnapshot);
        Assert.Null(saved.RatePlanPriceModifierValueSnapshot);
        Assert.Equal(100m, saved.FinalAmount);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ExplicitRatePlan_UsesOnlyItsOwnMealPlanEvenWhenRoomTypeHasDefault(bool planHasMeal)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.MealPlans.AddRange(
                new MealPlan { Id = 70, Name = "Breakfast", Slug = "breakfast" },
                new MealPlan { Id = 71, Name = "Room only", Slug = "room-only" },
                new MealPlan { Id = 72, Name = "Property breakfast", Slug = "property-breakfast" });
            (await setup.RoomTypes.SingleAsync(item => item.Id == 10)).DefaultMealPlanId = 70;
            (await setup.Properties.SingleAsync(item => item.Id == 1)).DefaultMealPlanId = 72;
            setup.RatePlans.Add(new RatePlan
            {
                Id = 50, RoomTypeId = 10, Name = "Alternative", MealPlanId = planHasMeal ? 71 : null,
                IsActive = true, PriceModifierType = PriceModifierType.FixedAmount,
                PriceModifierValue = 0
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var item = CreateItem(10, 100);
        item.RatePlanId = 50;
        await scope.Service.CreateAsync(CreateRequest(item));
        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Equal(50, saved.RatePlanId);
        Assert.Equal("Alternative", saved.RatePlanNameSnapshot);
        Assert.Equal(planHasMeal ? "Room only" : null, saved.MealPlanNameSnapshot);
        Assert.Equal(planHasMeal ? "room-only" : null, saved.MealPlanSlugSnapshot);
        Assert.Equal(100m, saved.FinalAmount);
    }

    [Fact]
    public async Task SelectedRatePlan_UsesAuthoritativePricingForCreatedReservation()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.RatePlans.Add(new RatePlan
            {
                Id = 50, RoomTypeId = 10, Name = "Without breakfast", IsActive = true,
                PriceModifierType = PriceModifierType.FixedAmount, PriceModifierValue = -10
            });
            setup.RoomDailyPrices.AddRange(
                new RoomDailyPrice { RoomTypeId = 10, Date = new DateOnly(2035, 2, 1), GuestType = PricingGuestType.Iranian, BasePrice = 100 },
                new RoomDailyPrice { RoomTypeId = 10, Date = new DateOnly(2035, 2, 2), GuestType = PricingGuestType.Iranian, BasePrice = 120 });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService(useAuthoritativePricing: true);
        var item = CreateAccountItem(10, 100);
        item.RatePlanId = 50;
        var result = await scope.Service.CreateForAccountAsync(1, CreateAccountRequest(item));
        Assert.Equal(200, Assert.Single(result.Reservations).FinalAmount);

        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Equal(200, saved.BaseAmount);
        Assert.Equal(200, saved.FinalAmount);
        Assert.Equal(50, saved.RatePlanId);
        Assert.Equal("Without breakfast", saved.RatePlanNameSnapshot);
        Assert.Equal(-10, saved.RatePlanPriceModifierValueSnapshot);
    }

    [Theory]
    [InlineData(null, 1, true)]
    [InlineData(1, 1, true)]
    [InlineData(2, 1, false)]
    [InlineData(2, 2, true)]
    [InlineData(3, 3, true)]
    public async Task SelectedRatePlan_MinimumNightsIsEnforcedByBookingPricing(
        int? minimumNights, int stayNights, bool accepted)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.RatePlans.Add(new RatePlan
            {
                Id = 50, RoomTypeId = 10, Name = "Standard", IsActive = true,
                PriceModifierType = PriceModifierType.FixedAmount,
                PriceModifierValue = -10, MinimumNights = minimumNights
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService(useAuthoritativePricing: true);
        var item = CreateItem(10, 100);
        item.RatePlanId = 50;
        item.CheckOutDate = item.CheckInDate.AddDays(stayNights);
        if (accepted)
        {
            var result = await scope.Service.CreateAsync(CreateRequest(item));
            Assert.Equal(50, Assert.Single(result.Reservations).RatePlanId);
            Assert.Equal(90m * stayNights, Assert.Single(result.Reservations).FinalAmount);
        }
        else
        {
            var error = await Assert.ThrowsAsync<ArgumentException>(
                () => scope.Service.CreateAsync(CreateRequest(item)));
            Assert.Contains("minimum nights", error.Message, StringComparison.Ordinal);
            await using var verification = harness.CreateContext();
            Assert.Empty(await verification.Reservations.ToListAsync());
        }
    }

    [Fact]
    public async Task NoRatePlan_OneNightBookingRemainsAvailable()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService(useAuthoritativePricing: true);
        var item = CreateItem(10, 100);
        item.CheckOutDate = item.CheckInDate.AddDays(1);

        var result = await scope.Service.CreateAsync(CreateRequest(item));

        var reservation = Assert.Single(result.Reservations);
        Assert.Null(reservation.RatePlanId);
        Assert.Equal(100m, reservation.FinalAmount);
    }

    [Fact]
    public async Task AccountBooking_CarriesSelectedRatePlanThroughSharedCreationPath()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.RatePlans.Add(new RatePlan
            {
                Id = 50, RoomTypeId = 10, Name = "Room only", IsActive = true,
                PriceModifierType = PriceModifierType.FixedAmount, PriceModifierValue = 0
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();
        var item = CreateAccountItem(10, 100);
        item.RatePlanId = 50;
        var result = await scope.Service.CreateForAccountAsync(1, CreateAccountRequest(item));
        Assert.Equal(50, Assert.Single(result.Reservations).RatePlanId);
        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Equal("Room only", saved.RatePlanNameSnapshot);
        Assert.Null(saved.MealPlanNameSnapshot);
        Assert.Null(saved.MealPlanSlugSnapshot);
        Assert.Equal(100, saved.FinalAmount);
    }

    [Fact]
    public async Task SelectedRatePlan_RejectsWrongRoomTypeInactiveDeletedPercentageAndDeletedMeal()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.MealPlans.Add(new MealPlan { Id = 70, Name = "Deleted", Slug = "deleted", IsDeleted = true });
            setup.RatePlans.AddRange(
                new RatePlan { Id = 50, RoomTypeId = 20, Name = "Wrong room type", IsActive = true, PriceModifierType = PriceModifierType.FixedAmount },
                new RatePlan { Id = 51, RoomTypeId = 10, Name = "Inactive", IsActive = false, PriceModifierType = PriceModifierType.FixedAmount },
                new RatePlan { Id = 52, RoomTypeId = 10, Name = "Deleted", IsActive = true, IsDeleted = true, PriceModifierType = PriceModifierType.FixedAmount },
                new RatePlan { Id = 53, RoomTypeId = 10, Name = "Percentage", IsActive = true, PriceModifierType = PriceModifierType.Percentage },
                new RatePlan { Id = 54, RoomTypeId = 10, Name = "Deleted meal", MealPlanId = 70, IsActive = true, PriceModifierType = PriceModifierType.FixedAmount });
            setup.RatePlans.Add(new RatePlan { Id = 55, RoomTypeId = 30, Name = "Other property", IsActive = true, PriceModifierType = PriceModifierType.FixedAmount });
            await setup.SaveChangesAsync();
        }

        foreach (var id in new[] { 50, 51, 52, 53, 54, 55, 999 })
        {
            await using var scope = harness.CreateService();
            var item = CreateItem(10, 100);
            item.RatePlanId = id;
            if (id is 52 or 999)
                await Assert.ThrowsAsync<KeyNotFoundException>(() => scope.Service.CreateAsync(CreateRequest(item)));
            else
                await Assert.ThrowsAsync<ArgumentException>(() => scope.Service.CreateAsync(CreateRequest(item)));
        }
        await using var verification = harness.CreateContext();
        Assert.Empty(verification.Reservations);
    }

    [Fact]
    public void RatePlanId_ParticipatesInCanonicalRequestHash()
    {
        var first = CreateRequest(CreateItem(10, 100));
        first.Items[0].RatePlanId = 50;
        var second = CreateRequest(CreateItem(10, 100));
        second.Items[0].RatePlanId = 51;
        var withoutPlan = CreateRequest(CreateItem(10, 100));
        Assert.NotEqual(BookingSessionService.ComputeRequestHash(first), BookingSessionService.ComputeRequestHash(second));
        Assert.NotEqual(BookingSessionService.ComputeRequestHash(first), BookingSessionService.ComputeRequestHash(withoutPlan));
    }

    [Fact]
    public async Task SameIdempotencyKeyWithDifferentRatePlan_IsRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.RatePlans.AddRange(
                new RatePlan { Id = 50, RoomTypeId = 10, Name = "A", IsActive = true, PriceModifierType = PriceModifierType.FixedAmount },
                new RatePlan { Id = 51, RoomTypeId = 10, Name = "B", IsActive = true, PriceModifierType = PriceModifierType.FixedAmount });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();
        var firstItem = CreateItem(10, 100);
        firstItem.RatePlanId = 50;
        var first = CreateRequest(firstItem);
        first.IdempotencyKey = "same-key";
        var created = await scope.Service.CreateAsync(first);
        var replay = await scope.Service.CreateAsync(first);
        Assert.Equal(created.BookingSessionId, replay.BookingSessionId);
        Assert.Equal(50, Assert.Single(replay.Reservations).RatePlanId);

        var changedItem = CreateItem(10, 100);
        changedItem.RatePlanId = 51;
        var changed = CreateRequest(changedItem);
        changed.IdempotencyKey = "same-key";
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => scope.Service.CreateAsync(changed));
        Assert.Contains("different booking payload", error.Message, StringComparison.Ordinal);
        await using var verification = harness.CreateContext();
        Assert.Single(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public async Task MultipleItems_CreateIndependentUniqueReservationNumbers()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateAsync(
            CreateRequest(
                CreateItem(10, 100),
                CreateItem(20, 200)));

        Assert.Equal(2, result.Reservations.Count);
        Assert.Equal(
            2,
            result.Reservations
                .Select(reservation => reservation.ReservationNumber)
                .Distinct(StringComparer.Ordinal)
                .Count());
        Assert.All(
            result.Reservations,
            reservation => Assert.NotEqual(0, reservation.ReservationId));
    }

    [Fact]
    public async Task OnRequestItem_UsesTheExistingPendingApprovalLifecycle()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Availabilities.Add(new Availability
            {
                RoomTypeId = 10,
                Date = new DateOnly(2035, 2, 1),
                AvailableCount = 2,
                Status = AvailabilityStatus.OnRequest
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var result = await scope.Service.CreateAsync(CreateRequest(CreateItem(10, 100)));

        Assert.Equal(
            ReservationStatus.PendingApproval,
            Assert.Single(result.Reservations).Status);
        Assert.Equal(
            result.Reservations.Select(reservation => reservation.ReservationId),
            scope.NotificationDispatcher.PendingApprovalReservationIds);
    }

    [Fact]
    public async Task AccountInstantSession_HoldsCapacityAndUsesOneSharedDeadline()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        var before = DateTime.UtcNow.AddMinutes(45);
        var result = await scope.Service.CreateForAccountAsync(
            1,
            CreateAccountRequest(
                CreateAccountItem(10, 100),
                CreateAccountItem(20, 200)));
        var after = DateTime.UtcNow.AddMinutes(45);

        Assert.All(result.Reservations, reservation =>
            Assert.Equal(ReservationStatus.ApprovedAwaitingPayment, reservation.Status));
        Assert.Empty(scope.NotificationDispatcher.PendingApprovalReservationIds);
        await using var verification = harness.CreateContext();
        var persisted = await verification.Reservations
            .Where(reservation => reservation.BookingSessionId == result.BookingSessionId)
            .OrderBy(reservation => reservation.Id)
            .ToListAsync();
        var deadline = Assert.Single(
            persisted.Select(reservation => reservation.PaymentExpiresAtUtc).Distinct());
        Assert.NotNull(deadline);
        Assert.InRange(deadline.Value, before, after);
        Assert.All(persisted, reservation => Assert.NotNull(reservation.ApprovedAtUtc));
        Assert.All(persisted, reservation => Assert.Null(reservation.ApprovalExpiresAtUtc));
        var activities = await verification.ReservationActivities.OrderBy(activity => activity.ReservationId).ToListAsync();
        Assert.Equal(2, activities.Count);
        Assert.Equal(persisted.Select(reservation => reservation.Id), activities.Select(activity => activity.ReservationId));
        Assert.All(activities, activity =>
        {
            Assert.Equal("Created", activity.ActivityType);
            Assert.Equal(ReservationActivityVisibility.PropertyVisible, activity.Visibility);
            Assert.Equal(1, activity.ActorUserId);
            Assert.Equal("Booking Client", activity.ActorDisplayName);
            Assert.Equal("رزرو ایجاد شد", activity.Title);
            Assert.Null(activity.Details);
            Assert.True(activity.OccurredAtUtc > DateTime.MinValue);
        });

        var availability = await new EffectiveAvailabilityService(verification).GetRangeAsync(
            [10],
            new DateOnly(2035, 2, 1),
            new DateOnly(2035, 2, 3));
        Assert.All(availability[10].Nights.Values, night =>
            Assert.Equal(1, night.RemainingCapacity));
    }

    [Fact]
    public async Task AccountSelfBooking_NewNationalIdentity_DoesNotGrantWelcomeGift()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(
                DateTimeOffset.UtcNow, IranSiteTime.BusinessTimeZone).DateTime);
            setup.WelcomeGiftCampaigns.Add(new WelcomeGiftCampaign
            {
                Title = "Welcome", Amount = 100m, StartDate = today,
                EndDate = today, MaxRecipients = 2, ValidityDays = 30, IsActive = true
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest { NationalCode = "1234567891" };
        var first = await scope.Service.CreateForAccountAsync(1, request);
        var replay = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Equal(first.BookingSessionId, replay.BookingSessionId);
        await using var verify = harness.CreateContext();
        Assert.Empty(await verify.WelcomeGiftGrants.ToListAsync());
        Assert.Empty(await verify.WalletEntries.ToListAsync());
        Assert.Equal(0, (await verify.WelcomeGiftCampaigns.SingleAsync()).GrantedCount);
    }

    [Fact]
    public async Task AccountOnRequestSession_StartsPendingWithoutPaymentDeadline()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Availabilities.Add(new Availability
            {
                RoomTypeId = 10,
                Date = new DateOnly(2035, 2, 1),
                AvailableCount = 2,
                Status = AvailabilityStatus.OnRequest
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var approvalDeadlineBefore = DateTime.UtcNow.AddMinutes(45);
        var result = await scope.Service.CreateForAccountAsync(
            1,
            CreateAccountRequest(CreateAccountItem(10, 100)));
        var approvalDeadlineAfter = DateTime.UtcNow.AddMinutes(45);

        Assert.Equal(
            ReservationStatus.PendingApproval,
            Assert.Single(result.Reservations).Status);
        await using var verification = harness.CreateContext();
        var persisted = await verification.Reservations.SingleAsync();
        Assert.Null(persisted.PaymentExpiresAtUtc);
        Assert.NotNull(persisted.ApprovalExpiresAtUtc);
        Assert.InRange(
            persisted.ApprovalExpiresAtUtc.Value,
            approvalDeadlineBefore,
            approvalDeadlineAfter);
        var originalApprovalDeadline = persisted.ApprovalExpiresAtUtc;
        var setting = await verification.SiteSettings.SingleAsync(item =>
            item.Key == "reservation.ownerApprovalWindowMinutes");
        setting.Value = "90";
        await verification.SaveChangesAsync();
        verification.ChangeTracker.Clear();
        Assert.Equal(
            originalApprovalDeadline,
            (await verification.Reservations.SingleAsync()).ApprovalExpiresAtUtc);
        var availability = await new EffectiveAvailabilityService(verification).GetRangeAsync(
            [10],
            new DateOnly(2035, 2, 1),
            new DateOnly(2035, 2, 3));
        Assert.All(availability[10].Nights.Values, night =>
            Assert.Equal(2, night.RemainingCapacity));
    }

    [Fact]
    public async Task AccountQuantityWithinCapacity_CreatesIndependentReservationsWithoutRoomAssignments()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateForAccountAsync(
            1,
            CreateAccountRequest(
                CreateAccountItem(10, roomId: null),
                CreateAccountItem(10, roomId: null)));

        Assert.Equal(2, result.Reservations.Count);
        Assert.All(result.Reservations, reservation => Assert.Null(reservation.RoomId));
        Assert.Equal(
            2,
            result.Reservations.Select(reservation => reservation.ReservationNumber).Distinct().Count());

        await using var verification = harness.CreateContext();
        var availability = await new EffectiveAvailabilityService(verification).GetRangeAsync(
            [10],
            new DateOnly(2035, 2, 1),
            new DateOnly(2035, 2, 3));
        Assert.All(availability[10].Nights.Values, night => Assert.Equal(0, night.RemainingCapacity));
    }

    [Fact]
    public async Task AccountQuantityBeyondCapacity_IsRejectedWithoutPartialPersistence()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            scope.Service.CreateForAccountAsync(
                1,
                CreateAccountRequest(
                    CreateAccountItem(10, roomId: null),
                    CreateAccountItem(10, roomId: null),
                    CreateAccountItem(10, roomId: null))));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
        Assert.Empty(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public async Task AccountSession_RejectsMixedModesAndDifferentProperties()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Availabilities.Add(new Availability
            {
                RoomTypeId = 10,
                Date = new DateOnly(2035, 2, 1),
                AvailableCount = 2,
                Status = AvailabilityStatus.OnRequest
            });
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            scope.Service.CreateForAccountAsync(
                1,
                CreateAccountRequest(
                    CreateAccountItem(10, 100),
                    CreateAccountItem(20, 200))));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            scope.Service.CreateForAccountAsync(
                1,
                CreateAccountRequest(
                    CreateAccountItem(10, 100),
                    CreateAccountItem(30, 300))));
        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.ReservationActivities.ToListAsync());
    }

    [Fact]
    public async Task AccountSession_PreservesIdempotentReplay()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));

        var first = await scope.Service.CreateForAccountAsync(1, request);
        var replay = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Matches("^O-[0-9]{6}$", first.SessionCode);
        Assert.Equal(first.SessionCode, replay.SessionCode);

        Assert.Equal(first.BookingSessionId, replay.BookingSessionId);
        Assert.Equal(
            Assert.Single(first.Reservations).ReservationId,
            Assert.Single(replay.Reservations).ReservationId);
        await using var verification = harness.CreateContext();
        var activity = Assert.Single(await verification.ReservationActivities.ToListAsync());
        Assert.Equal("Created", activity.ActivityType);
        var actor = await verification.Users.SingleAsync(user => user.Id == 1);
        actor.FirstName = "Changed";
        await verification.SaveChangesAsync();
        verification.ChangeTracker.Clear();
        Assert.Equal("Booking Client", (await verification.ReservationActivities.SingleAsync()).ActorDisplayName);
    }

    [Fact]
    public async Task AccountBookingForSelf_DefaultPayloadPreservesLegacyRequestHash()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var accountItem = CreateAccountItem(10, 100);
        var accountRequest = CreateAccountRequest(accountItem);
        var internalRequest = new BookingSessionCreateRequest
        {
            ClientId = 1,
            GuestId = 1,
            PropertyId = 1,
            IdempotencyKey = accountRequest.IdempotencyKey,
            Items =
            [
                new BookingSessionReservationCreateItem
                {
                    RoomTypeId = accountItem.RoomTypeId,
                    RoomId = accountItem.RoomId,
                    CheckInDate = accountItem.CheckInDate,
                    CheckOutDate = accountItem.CheckOutDate,
                    Adults = accountItem.Adults,
                    Children = accountItem.Children,
                    ChildAges = accountItem.ChildAges,
                    GuestType = PricingGuestType.Iranian
                }
            ]
        };
        var canonicalHash = BookingSessionService.ComputeRequestHash(internalRequest);
        var expectedLegacyHash = Convert.ToHexString(SHA256.HashData(
            Encoding.UTF8.GetBytes("Account" + canonicalHash)));

        await scope.Service.CreateForAccountAsync(1, accountRequest);

        await using var verification = harness.CreateContext();
        Assert.Equal(expectedLegacyHash, (await verification.BookingSessions.SingleAsync()).RequestHash);
    }

    [Fact]
    public async Task AccountBookingForAnother_WithoutNationalCodePreservesLegacyRequestHash()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var accountItem = CreateAccountItem(10, 100);
        var request = CreateOtherGuestAccountRequest(accountItem);
        var internalRequest = new BookingSessionCreateRequest
        {
            ClientId = 1,
            PropertyId = 1,
            IdempotencyKey = request.IdempotencyKey,
            Items =
            [
                new BookingSessionReservationCreateItem
                {
                    RoomTypeId = accountItem.RoomTypeId,
                    RoomId = accountItem.RoomId,
                    CheckInDate = accountItem.CheckInDate,
                    CheckOutDate = accountItem.CheckOutDate,
                    Adults = accountItem.Adults,
                    Children = accountItem.Children,
                    ChildAges = accountItem.ChildAges,
                    GuestType = PricingGuestType.Iranian
                }
            ]
        };
        var canonicalHash = BookingSessionService.ComputeRequestHash(internalRequest);
        var legacyPayload = JsonSerializer.SerializeToUtf8Bytes(new
        {
            BookingHash = canonicalHash,
            BookingForSelf = false,
            ExpectedArrivalTime = (string?)null,
            SpecialRequest = (string?)null,
            PrimaryGuest = new
            {
                FirstName = "Niloofar",
                LastName = "Traveler",
                Mobile = "09123456789",
                Email = (string?)null
            }
        });
        var expectedLegacyHash = Convert.ToHexString(SHA256.HashData(legacyPayload));

        await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        Assert.Equal(expectedLegacyHash, (await verification.BookingSessions.SingleAsync()).RequestHash);
    }

    [Fact]
    public async Task AccountBookingForSelf_ReusesTheLinkedGuest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateForAccountAsync(
            1,
            CreateAccountRequest(CreateAccountItem(10, 100)));

        Assert.Equal(1, result.GuestId);
        await using var verification = harness.CreateContext();
        Assert.Single(await verification.Guests.ToListAsync());
        Assert.All(
            await verification.Reservations.ToListAsync(),
            reservation => Assert.Equal(1, reservation.GuestId));
    }

    [Fact]
    public async Task AccountBookingForSelf_WithNationalCode_UpdatesAndReusesLinkedGuest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await ConfigureGuestIdentityInventoryAsync(harness);
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
        {
            NationalCode = "  ۰۰۱۲۳۴۵۶۷۸  "
        };

        var result = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Equal(1, result.GuestId);
        await using var verification = harness.CreateContext();
        var linkedGuest = await verification.Guests.SingleAsync();
        Assert.Equal(1, linkedGuest.UserId);
        Assert.Equal("0012345678", linkedGuest.NationalCode);
        Assert.Equal(1, await verification.Users.CountAsync());
    }

    [Theory]
    [InlineData("FirstName", "  Updated  ", "Updated")]
    [InlineData("LastName", "  Traveler  ", "Traveler")]
    [InlineData("Mobile", "+98 912 345 6789", "09123456789")]
    [InlineData("Email", "  GUEST@EXAMPLE.TEST ", "guest@example.test")]
    [InlineData("NationalCode", "  ۱۲۳۴۵۶۷۸۹۰  ", "1234567890")]
    public async Task AccountBookingForSelf_UpdatesOnlyTheSuppliedLinkedGuestField(
        string field,
        string value,
        string expected)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest();
        typeof(AccountBookingSessionPrimaryGuestRequest).GetProperty(field)!.SetValue(
            request.PrimaryGuest,
            value);

        var result = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Equal(1, result.GuestId);
        await using var verification = harness.CreateContext();
        var guest = await verification.Guests.SingleAsync();
        var persisted = field switch
        {
            "FirstName" => guest.FirstName,
            "LastName" => guest.LastName,
            "Mobile" => guest.Mobile,
            "Email" => guest.Email,
            _ => guest.NationalCode
        };
        Assert.Equal(expected, persisted);
        var user = await verification.Users.SingleAsync();
        Assert.Equal("Booking", user.FirstName);
        Assert.Equal("Client", user.LastName);
        Assert.Null(user.PhoneNumber);
        Assert.Null(user.Email);
    }

    [Fact]
    public async Task AccountBookingForSelf_UpdatesAllGuestFieldsWithoutChangingUserOrGuestAssignment()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(
            CreateAccountItem(10, 100),
            CreateAccountItem(20, 200));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
        {
            FirstName = "  Niloofar ",
            LastName = " Traveler ",
            Mobile = "+98 912 345 6789",
            Email = " Niloofar@Example.Test ",
            NationalCode = " ۱۲۳۴۵۶۷۸۹۰ "
        };

        var result = await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        var guest = await verification.Guests.SingleAsync();
        Assert.Equal(1, guest.Id);
        Assert.Equal(1, guest.UserId);
        Assert.Equal("Niloofar", guest.FirstName);
        Assert.Equal("Traveler", guest.LastName);
        Assert.Equal("09123456789", guest.NormalizedMobile);
        Assert.Equal("niloofar@example.test", guest.NormalizedEmail);
        Assert.Equal("1234567890", guest.NationalCode);
        Assert.Single(await verification.Guests.ToListAsync());
        Assert.All(await verification.Reservations.ToListAsync(), reservation =>
            Assert.Equal(guest.Id, reservation.GuestId));
        var user = await verification.Users.SingleAsync();
        Assert.Equal("Booking", user.FirstName);
        Assert.Equal("Client", user.LastName);
        Assert.Null(user.PhoneNumber);
        Assert.Null(user.Email);
        var currentUser = await new AuthService(
                verification,
                Options.Create(new JwtOptions()),
                new PropertyAccessService(verification),
                null!,
                null!)
            .GetCurrentUserAsync(1);
        Assert.NotNull(currentUser?.LinkedGuest);
        Assert.Equal("Niloofar", currentUser.LinkedGuest.FirstName);
        Assert.Equal("1234567890", currentUser.LinkedGuest.NationalCode);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AccountBookingForSelf_RejectsConflictingNormalizedContact(bool mobileConflict)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Guests.Add(new Guest
            {
                Id = 2,
                FirstName = "Other",
                LastName = "Guest",
                Mobile = mobileConflict ? "09123456789" : null,
                NormalizedMobile = mobileConflict ? "09123456789" : null,
                Email = mobileConflict ? null : "other@example.test",
                NormalizedEmail = mobileConflict ? null : "other@example.test"
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
        {
            Mobile = mobileConflict ? "+98 912 345 6789" : null,
            Email = mobileConflict ? null : " OTHER@EXAMPLE.TEST "
        };

        await Assert.ThrowsAsync<ArgumentException>(() =>
            scope.Service.CreateForAccountAsync(1, request));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
        Assert.Equal(2, await verification.Guests.CountAsync());
    }

    [Fact]
    public async Task AccountBookingForSelf_WithoutLinkedGuestCreatesExactlyOneFromAuthenticatedUser()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Guests.Remove(await setup.Guests.SingleAsync());
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateForAccountAsync(
            1,
            CreateAccountRequest(CreateAccountItem(10, 100)));

        await using var verification = harness.CreateContext();
        var guest = await verification.Guests.SingleAsync();
        Assert.Equal(1, guest.UserId);
        Assert.Equal("Booking", guest.FirstName);
        Assert.Equal("Client", guest.LastName);
        Assert.Equal(guest.Id, result.GuestId);
        Assert.Equal(guest.Id, (await verification.BookingSessions.SingleAsync()).GuestId);
        Assert.Equal(guest.Id, (await verification.Reservations.SingleAsync()).GuestId);
    }

    [Fact]
    public async Task AccountBookingForSelf_DoesNotClaimGuestByUnverifiedContact()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Guests.Remove(await setup.Guests.SingleAsync());
            var user = await setup.Users.SingleAsync();
            user.Email = "shared@example.test";
            setup.Guests.Add(new Guest
            {
                Id = 2, FirstName = "Other", LastName = "Guest",
                NormalizedEmail = "shared@example.test"
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateForAccountAsync(
            1, CreateAccountRequest(CreateAccountItem(10, 100)));

        await using var verification = harness.CreateContext();
        Assert.Null((await verification.Guests.SingleAsync(guest => guest.Id == 2)).UserId);
        Assert.NotEqual(2, result.GuestId);
        Assert.Equal(1, (await verification.Guests.SingleAsync(guest => guest.Id == result.GuestId)).UserId);
    }

    [Fact]
    public async Task AccountBookingForAnother_DoesNotLinkCanonicalUserBySuppliedContact()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Users.Add(new User
            {
                Id = 2, FirstName = "Other", LastName = "User", PasswordHash = "hash",
                PhoneNumber = "09123456789", Role = UserRole.Client, IsActive = true
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateForAccountAsync(
            1, CreateOtherGuestAccountRequest(CreateAccountItem(10, 100)));

        await using var verification = harness.CreateContext();
        Assert.Null(result.GuestId);
        Assert.Single(await verification.Guests.ToListAsync());
    }

    [Fact]
    public async Task AccountBookingForSelf_GuestFieldsParticipateInIdempotency()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var original = CreateAccountRequest(CreateAccountItem(10, 100));
        original.IdempotencyKey = "self-guest-fields";
        original.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
        {
            FirstName = "  Niloofar ",
            Mobile = "+98 912 345 6789"
        };
        var replay = CreateAccountRequest(CreateAccountItem(10, 100));
        replay.IdempotencyKey = "self-guest-fields";
        replay.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
        {
            FirstName = "Niloofar",
            Mobile = "09123456789"
        };

        var first = await scope.Service.CreateForAccountAsync(1, original);
        var second = await scope.Service.CreateForAccountAsync(1, replay);
        Assert.Equal(first.BookingSessionId, second.BookingSessionId);

        replay.PrimaryGuest.LastName = "Changed";
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            scope.Service.CreateForAccountAsync(1, replay));
    }

    [Fact]
    public async Task AccountBookingForAnother_CopiesSnapshotToEveryChildWithoutCreatingGuest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(
            CreateAccountItem(10, 100),
            CreateAccountItem(20, 200));

        var result = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Null(result.GuestId);
        await using var verification = harness.CreateContext();
        var session = await verification.BookingSessions
            .Include(item => item.Reservations)
            .SingleAsync();
        Assert.Equal(1, session.ClientId);
        Assert.Equal(result.GuestId, session.GuestId);
        Assert.All(session.Reservations, reservation => Assert.Equal(session.GuestId, reservation.GuestId));
        Assert.Single(await verification.Guests.ToListAsync());
        Assert.Equal((byte)2, session.TravelerSnapshotKind);
        Assert.Equal("Niloofar", session.TravelerFirstNameSnapshot);
        Assert.Equal("Traveler", session.TravelerLastNameSnapshot);
        Assert.Equal("09123456789", session.TravelerMobileSnapshot);
        Assert.Null(session.TravelerEmailSnapshot);
        Assert.Null(session.TravelerNationalCodeSnapshot);
        Assert.NotNull(session.TravelerSnapshotCapturedAtUtc);
        Assert.All(session.Reservations, reservation =>
        {
            Assert.Equal(session.TravelerSnapshotKind, reservation.TravelerSnapshotKind);
            Assert.Equal(session.TravelerFirstNameSnapshot, reservation.TravelerFirstNameSnapshot);
            Assert.Equal(session.TravelerLastNameSnapshot, reservation.TravelerLastNameSnapshot);
            Assert.Equal(session.TravelerMobileSnapshot, reservation.TravelerMobileSnapshot);
            Assert.Equal(session.TravelerEmailSnapshot, reservation.TravelerEmailSnapshot);
            Assert.Equal(session.TravelerNationalCodeSnapshot, reservation.TravelerNationalCodeSnapshot);
            Assert.Equal(session.TravelerSnapshotCapturedAtUtc, reservation.TravelerSnapshotCapturedAtUtc);
        });
        Assert.Equal(1, await verification.Users.CountAsync());
    }

    [Fact]
    public async Task AccountBookingForAnother_WithNationalCode_PersistsNormalizedValueWithoutCreatingUser()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await ConfigureGuestIdentityInventoryAsync(harness);
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.NationalCode = "  ۱۲۳۴۵۶۷۸۹۰  ";

        var result = await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        Assert.Null(result.GuestId);
        Assert.Equal("1234567890", (await verification.BookingSessions.SingleAsync()).TravelerNationalCodeSnapshot);
        Assert.Equal(1, await verification.Users.CountAsync());
    }

    [Fact]
    public async Task AccountBookingForAnother_WhitespaceNationalCode_PersistsNull()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.NationalCode = "   ";

        var result = await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        Assert.Null(result.GuestId);
        Assert.Null((await verification.BookingSessions.SingleAsync()).TravelerNationalCodeSnapshot);
    }

    [Fact]
    public async Task AccountBookingForAnother_NationalCodeOverTwentyCharacters_IsRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.NationalCode = new string('1', 21);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            scope.Service.CreateForAccountAsync(1, request));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
    }

    [Fact]
    public async Task AccountBookingForAnother_NationalCodeIsNotAResolveKey()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Guests.Add(new Guest
            {
                Id = 2,
                FirstName = "Existing",
                LastName = "Traveler",
                Mobile = "09121111111",
                NormalizedMobile = "09121111111",
                NationalCode = "1234567890"
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.NationalCode = "1234567890";

        var result = await scope.Service.CreateForAccountAsync(1, request);

        Assert.NotEqual(2, result.GuestId);
        await using var verification = harness.CreateContext();
        Assert.Equal(2, await verification.Guests.CountAsync());
    }

    [Theory]
    [InlineData(null, "Traveler", "0912 345 6789", null, "نام مهمان")]
    [InlineData("Niloofar", null, "0912 345 6789", null, "نام خانوادگی")]
    [InlineData("Niloofar", "Traveler", null, null, "شماره موبایل یا ایمیل")]
    public async Task AccountBookingForAnother_RejectsMissingRequiredGuestData(
        string? firstName,
        string? lastName,
        string? mobile,
        string? email,
        string expectedMessage)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
        {
            FirstName = firstName,
            LastName = lastName,
            Mobile = mobile,
            Email = email
        };

        var exception = await Assert.ThrowsAsync<ArgumentException>(
            () => scope.Service.CreateForAccountAsync(1, request));

        Assert.Contains(expectedMessage, exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AccountBookingForAnother_AcceptsMobileOnlyAndNormalizesIt()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.Mobile = "+98 912 345 6789";
        request.PrimaryGuest.Email = null;

        var result = await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        Assert.Null(result.GuestId);
        var traveler = await verification.BookingSessions.SingleAsync();
        Assert.Equal("09123456789", traveler.TravelerMobileSnapshot);
        Assert.Null(traveler.TravelerEmailSnapshot);
    }

    [Fact]
    public async Task AccountBookingForAnother_AcceptsEmailOnlyAndNormalizesIt()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.Mobile = null;
        request.PrimaryGuest.Email = "  TRAVELER@EXAMPLE.TEST ";

        var result = await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        Assert.Null(result.GuestId);
        var traveler = await verification.BookingSessions.SingleAsync();
        Assert.Equal("traveler@example.test", traveler.TravelerEmailSnapshot);
        Assert.Null(traveler.TravelerMobileSnapshot);
    }

    [Fact]
    public async Task AccountBookingForAnother_DoesNotResolveMatchingExistingGuest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Guests.Add(new Guest
            {
                Id = 2,
                FirstName = "Niloofar",
                LastName = "Traveler",
                Mobile = "09123456789",
                NormalizedMobile = "09123456789"
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();

        var result = await scope.Service.CreateForAccountAsync(
            1,
            CreateOtherGuestAccountRequest(CreateAccountItem(10, 100)));

        Assert.Null(result.GuestId);
        await using var verification = harness.CreateContext();
        Assert.Equal(2, await verification.Guests.CountAsync());
    }

    [Fact]
    public async Task AccountBookingForAnother_NationalCodeDoesNotMutateMatchedGuest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Guests.Add(new Guest
            {
                Id = 2,
                FirstName = "Niloofar",
                LastName = "Traveler",
                Mobile = "09123456789",
                NormalizedMobile = "09123456789"
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.PrimaryGuest!.NationalCode = "1234567890";

        var result = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Null(result.GuestId);
        await using var verification = harness.CreateContext();
        Assert.Equal(2, await verification.Guests.CountAsync());
        Assert.Null((await verification.Guests.FindAsync(2))!.NationalCode);
        Assert.Equal("1234567890", (await verification.BookingSessions.SingleAsync()).TravelerNationalCodeSnapshot);
    }

    [Fact]
    public async Task AccountStayDetails_PersistArrivalAndSharedSpecialRequest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(
            CreateAccountItem(10, 100),
            CreateAccountItem(20, 200));
        request.ExpectedArrivalTime = new TimeOnly(18, 30);
        request.ExpectedArrivalDayOffset = 0;
        request.SpecialRequest = "  اتاق آرام باشد  ";
        request.Items[0].Notes = "یادداشت قدیمی";

        await scope.Service.CreateForAccountAsync(1, request);

        await using var verification = harness.CreateContext();
        var session = await verification.BookingSessions.Include(item => item.Reservations).SingleAsync();
        Assert.Equal(new TimeOnly(18, 30), session.ExpectedArrivalTime);
        Assert.Equal((byte)0, session.ExpectedArrivalDayOffset);
        Assert.All(session.Reservations, reservation => Assert.Equal("اتاق آرام باشد", reservation.GuestNote));
    }

    [Fact]
    public async Task AccountStayDetails_NullArrivalAndLegacyItemNotesRemainSupported()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var item = CreateAccountItem(10, 100);
        item.Notes = "  یادداشت آیتم  ";

        await scope.Service.CreateForAccountAsync(1, CreateAccountRequest(item));

        await using var verification = harness.CreateContext();
        var session = await verification.BookingSessions.SingleAsync();
        Assert.Null(session.ExpectedArrivalTime);
        Assert.Null(session.ExpectedArrivalDayOffset);
        Assert.Equal("یادداشت آیتم", (await verification.Reservations.SingleAsync()).GuestNote);
    }

    [Fact]
    public async Task AccountStayDetails_RejectsOversizedSpecialRequest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.SpecialRequest = new string('x', 2001);

        await Assert.ThrowsAsync<ArgumentException>(
            () => scope.Service.CreateForAccountAsync(1, request));
    }

    [Fact]
    public async Task AccountOtherGuest_PricingFailureLeavesNoOrphanGuest()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        var pricing = new TestReservationPricingService { ThrowOnPublicCall = 2 };
        await using var scope = harness.CreateService(pricing);

        await Assert.ThrowsAsync<IncompleteDailyPricingException>(() =>
            scope.Service.CreateForAccountAsync(
                1,
                CreateOtherGuestAccountRequest(
                    CreateAccountItem(10, 100),
                    CreateAccountItem(20, 200))));

        await using var verification = harness.CreateContext();
        Assert.Single(await verification.Guests.ToListAsync());
        Assert.Empty(await verification.BookingSessions.ToListAsync());
        Assert.Empty(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public async Task AccountStayDetails_ArePartOfIdempotencySemantics()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        request.IdempotencyKey = "stay-details-1";
        request.ExpectedArrivalTime = new TimeOnly(17, 0);
        request.ExpectedArrivalDayOffset = 0;
        request.SpecialRequest = "بالش اضافه";

        var first = await scope.Service.CreateForAccountAsync(1, request);
        var replay = await scope.Service.CreateForAccountAsync(1, request);

        Assert.Equal(first.BookingSessionId, replay.BookingSessionId);
        await using var verification = harness.CreateContext();
        Assert.Single(await verification.Guests.ToListAsync());

        request.ExpectedArrivalTime = new TimeOnly(18, 0);
        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateForAccountAsync(1, request));
    }

    [Theory]
    [InlineData(null, null, true)]
    [InlineData("18:30", 0, true)]
    [InlineData("01:30", 1, true)]
    [InlineData("18:30", null, false)]
    [InlineData(null, 1, false)]
    [InlineData("18:30", 2, false)]
    public async Task AccountStayDetails_ValidatesArrivalPair(
        string? time, int? dayOffset, bool valid)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.ExpectedArrivalTime = time is null ? null : TimeOnly.Parse(time);
        request.ExpectedArrivalDayOffset = dayOffset is null ? null : (byte)dayOffset.Value;

        if (!valid)
        {
            await Assert.ThrowsAsync<ArgumentException>(
                () => scope.Service.CreateForAccountAsync(1, request));
            return;
        }

        await scope.Service.CreateForAccountAsync(1, request);
        await using var verification = harness.CreateContext();
        var persisted = await verification.BookingSessions.SingleAsync();
        Assert.Equal(request.ExpectedArrivalTime, persisted.ExpectedArrivalTime);
        Assert.Equal(request.ExpectedArrivalDayOffset, persisted.ExpectedArrivalDayOffset);
    }

    [Fact]
    public async Task AccountStayDetails_DayOffsetChangesIdempotencyIdentity()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var request = CreateAccountRequest(CreateAccountItem(10, 100));
        request.IdempotencyKey = "arrival-day-offset";
        request.ExpectedArrivalTime = new TimeOnly(1, 30);
        request.ExpectedArrivalDayOffset = 0;

        var created = await scope.Service.CreateForAccountAsync(1, request);
        var replay = await scope.Service.CreateForAccountAsync(1, request);
        Assert.Equal(created.BookingSessionId, replay.BookingSessionId);

        request.ExpectedArrivalDayOffset = 1;
        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateForAccountAsync(1, request));
    }

    [Fact]
    public void AccountStayDetails_NegativeDayOffsetIsRejectedByRequestDeserialization()
    {
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<AccountBookingSessionCreateRequest>(
            "{\"expectedArrivalTime\":\"01:30:00\",\"expectedArrivalDayOffset\":-1}",
            new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    }

    [Fact]
    public async Task AccountOtherGuest_NormalizedPayloadReplaysIdempotently()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var original = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        original.IdempotencyKey = "normalized-stay-details";
        original.PrimaryGuest!.FirstName = "  Niloofar ";
        original.PrimaryGuest.Mobile = "+98 912 345 6789";
        original.SpecialRequest = "  بالش اضافه ";

        var first = await scope.Service.CreateForAccountAsync(1, original);
        var replay = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        replay.IdempotencyKey = "normalized-stay-details";
        replay.PrimaryGuest!.FirstName = "Niloofar";
        replay.PrimaryGuest.Mobile = "09123456789";
        replay.SpecialRequest = "بالش اضافه";

        var replayResult = await scope.Service.CreateForAccountAsync(1, replay);

        Assert.Equal(first.BookingSessionId, replayResult.BookingSessionId);
    }

    [Fact]
    public async Task AccountOtherGuest_NormalizedNationalCodeReplaysIdempotently()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var original = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        original.IdempotencyKey = "normalized-national-code";
        original.PrimaryGuest!.NationalCode = "  ۱۲۳۴۵۶۷۸۹۰  ";

        var first = await scope.Service.CreateForAccountAsync(1, original);
        var replay = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        replay.IdempotencyKey = "normalized-national-code";
        replay.PrimaryGuest!.NationalCode = "1234567890";

        var replayResult = await scope.Service.CreateForAccountAsync(1, replay);

        Assert.Equal(first.BookingSessionId, replayResult.BookingSessionId);
    }

    [Fact]
    public async Task AccountOtherGuest_ChangedNationalCodeConflictsWithExistingKey()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var original = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        original.IdempotencyKey = "changed-national-code";
        original.PrimaryGuest!.NationalCode = "1234567890";
        await scope.Service.CreateForAccountAsync(1, original);

        var changed = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        changed.IdempotencyKey = "changed-national-code";
        changed.PrimaryGuest!.NationalCode = "1234567891";

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            scope.Service.CreateForAccountAsync(1, changed));
    }

    [Fact]
    public async Task AccountOtherGuest_ChangedGuestOrSpecialRequestConflictsWithExistingKey()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var original = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        original.IdempotencyKey = "changed-stay-details";
        original.SpecialRequest = "بالش اضافه";
        await scope.Service.CreateForAccountAsync(1, original);

        var changedGuest = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        changedGuest.IdempotencyKey = "changed-stay-details";
        changedGuest.SpecialRequest = "بالش اضافه";
        changedGuest.PrimaryGuest!.LastName = "Different";
        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateForAccountAsync(1, changedGuest));

        var changedRequest = CreateOtherGuestAccountRequest(CreateAccountItem(10, 100));
        changedRequest.IdempotencyKey = "changed-stay-details";
        changedRequest.SpecialRequest = "اتاق آرام";
        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateForAccountAsync(1, changedRequest));
    }

    [Fact]
    public async Task FailurePreparingSecondItem_RollsBackTheCompleteSession()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        var pricing = new TestReservationPricingService { ThrowOnCall = 2 };
        await using var scope = harness.CreateService(pricing);

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateAsync(
                CreateRequest(
                    CreateItem(10, 100),
                    CreateItem(20, 200))));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
        Assert.Empty(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public async Task AccountDailyPricingFailureOnSecondItem_RollsBackTheCompleteSession()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        var pricing = new TestReservationPricingService { ThrowOnPublicCall = 2 };
        await using var scope = harness.CreateService(pricing);

        await Assert.ThrowsAsync<IncompleteDailyPricingException>(() =>
            scope.Service.CreateForAccountAsync(
                1,
                CreateAccountRequest(
                    CreateAccountItem(10, 100),
                    CreateAccountItem(20, 200))));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
        Assert.Empty(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public async Task RoomTypeFromAnotherProperty_IsRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        await Assert.ThrowsAsync<ArgumentException>(
            () => scope.Service.CreateAsync(CreateRequest(CreateItem(30, 300))));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
    }

    [Fact]
    public async Task DifferentCurrencies_AreRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        var pricing = new TestReservationPricingService
        {
            CurrencyForRoomType = roomTypeId => roomTypeId == 10 ? "IRR" : "USD"
        };
        await using var scope = harness.CreateService(pricing);

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateAsync(
                CreateRequest(
                    CreateItem(10, 100),
                    CreateItem(20, 200))));

        await using var verification = harness.CreateContext();
        Assert.Empty(await verification.BookingSessions.ToListAsync());
    }

    [Fact]
    public async Task DuplicateNamedRoom_IsRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateAsync(
                CreateRequest(
                    CreateItem(10, 100),
                    CreateItem(10, 100))));
    }

    [Fact]
    public async Task InsufficientCapacity_IsRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            setup.Reservations.Add(CreateConsumingReservation(40));
            await setup.SaveChangesAsync();
        }

        await using var scope = harness.CreateService();
        var item = CreateItem(40, roomId: null);
        item.Status = ReservationStatus.Confirmed;

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateAsync(CreateRequest(item)));
    }

    [Fact]
    public async Task ConcurrentRequests_CannotBothTakeTheLastCapacity()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var firstScope = harness.CreateService();
        await using var secondScope = harness.CreateService();
        var firstItem = CreateItem(40, roomId: null);
        firstItem.Status = ReservationStatus.Confirmed;
        var secondItem = CreateItem(40, roomId: null);
        secondItem.Status = ReservationStatus.Confirmed;

        var attempts = await Task.WhenAll(
            TryCreateAsync(firstScope.Service, CreateRequest(firstItem)),
            TryCreateAsync(secondScope.Service, CreateRequest(secondItem)));

        Assert.Single(attempts, attempt => attempt.Result is not null);
        Assert.Single(attempts, attempt => attempt.Error is InvalidOperationException);

        await using var verification = harness.CreateContext();
        Assert.Single(await verification.BookingSessions.ToListAsync());
        Assert.Single(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public void LockOrder_IsDeterministicAndAscending()
    {
        var items = new[]
        {
            CreateItem(20, 300),
            CreateItem(10, 200),
            CreateItem(20, 100),
            CreateItem(10, roomId: null)
        };

        var order = BookingSessionService.BuildLockOrder(items);

        Assert.Equal([10, 20], order.RoomTypeIds);
        Assert.Equal([100, 200, 300], order.RoomIds);
    }

    [Fact]
    public async Task SameClientKeyAndCanonicalPayload_ReturnsTheExistingSession()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var firstRequest = CreateRequest(
            CreateItem(20, 200, notes: " second "),
            CreateItem(10, 100, notes: "first"));
        firstRequest.IdempotencyKey = "  checkout-42  ";

        var first = await scope.Service.CreateAsync(firstRequest);

        var replayRequest = CreateRequest(
            CreateItem(10, 100, notes: " first "),
            CreateItem(20, 200, notes: "second"));
        replayRequest.IdempotencyKey = "checkout-42";
        var replay = await scope.Service.CreateAsync(replayRequest);

        Assert.Equal(first.BookingSessionId, replay.BookingSessionId);
        Assert.Equal(first.SessionCode, replay.SessionCode);
        Assert.Equal(
            first.Reservations.Select(item => item.ReservationNumber).Order().ToArray(),
            replay.Reservations.Select(item => item.ReservationNumber).Order().ToArray());

        await using var verification = harness.CreateContext();
        Assert.Single(await verification.BookingSessions.ToListAsync());
        Assert.Equal(2, await verification.Reservations.CountAsync());
        var persisted = await verification.BookingSessions.SingleAsync();
        Assert.Equal("checkout-42", persisted.IdempotencyKey);
        Assert.Equal(64, persisted.RequestHash?.Length);
    }

    [Fact]
    public async Task SameClientKeyWithDifferentPayload_IsRejected()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using var scope = harness.CreateService();
        var original = CreateRequest(CreateItem(10, 100, notes: "original"));
        original.IdempotencyKey = "checkout-43";
        await scope.Service.CreateAsync(original);

        var changed = CreateRequest(CreateItem(10, 100, notes: "changed"));
        changed.IdempotencyKey = " checkout-43 ";

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(
            () => scope.Service.CreateAsync(changed));
        Assert.Contains("different booking payload", exception.Message, StringComparison.Ordinal);

        await using var verification = harness.CreateContext();
        Assert.Single(await verification.BookingSessions.ToListAsync());
        Assert.Single(await verification.Reservations.ToListAsync());
    }

    [Fact]
    public async Task ExistingStandaloneReservation_RemainsSessionlessAndValid()
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        int standaloneId;
        await using (var setup = harness.CreateContext())
        {
            var standalone = new Reservation
            {
                ReservationNumber = "KCH-LEGACY-STANDALONE",
                ClientId = 1,
                GuestId = 1,
                PropertyId = 1,
                RoomTypeId = 10,
                RoomId = 100,
                CheckInDate = new DateOnly(2035, 1, 1),
                CheckOutDate = new DateOnly(2035, 1, 2),
                AdultCount = 1,
                Currency = "IRR",
                Status = ReservationStatus.Pending
            };
            setup.Reservations.Add(standalone);
            await setup.SaveChangesAsync();
            standaloneId = standalone.Id;
        }

        await using var scope = harness.CreateService();
        await scope.Service.CreateAsync(CreateRequest(CreateItem(20, 200)));

        await using var verification = harness.CreateContext();
        var persistedStandalone = await verification.Reservations.SingleAsync(
            reservation => reservation.Id == standaloneId);
        Assert.Null(persistedStandalone.BookingSessionId);
        Assert.Equal("KCH-LEGACY-STANDALONE", persistedStandalone.ReservationNumber);
    }

    private static async Task<CreateAttempt> TryCreateAsync(
        IBookingSessionService service,
        BookingSessionCreateRequest request)
    {
        try
        {
            return new CreateAttempt(await service.CreateAsync(request), null);
        }
        catch (Exception exception)
        {
            return new CreateAttempt(null, exception);
        }
    }

    [Theory]
    [InlineData(1, false)]
    [InlineData(2, true)]
    public async Task RealPricing_EnforcesV2ChildCapacityDuringReservationCreation(int maxChildren, bool accepted)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            (await setup.Properties.SingleAsync(item => item.Id == 1)).FreeChildAgeLimit = 5;
            (await setup.RoomTypes.SingleAsync(item => item.Id == 10)).MaxChildren = maxChildren;
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService(useAuthoritativePricing: true);
        var item = CreateItem(10, 100);
        item.Adults = 2;
        item.Children = 2;
        item.ChildAges = [0, 5];
        if (accepted)
        {
            var result = await scope.Service.CreateAsync(CreateRequest(item));
            Assert.Equal(200m, Assert.Single(result.Reservations).FinalAmount);
            await using var verification = harness.CreateContext();
            Assert.Equal(2, (await verification.Reservations.SingleAsync()).ChildCount);
        }
        else
        {
            await Assert.ThrowsAsync<InvalidOperationException>(() => scope.Service.CreateAsync(CreateRequest(item)));
            await using var verification = harness.CreateContext();
            Assert.Empty(await verification.Reservations.ToListAsync());
        }
    }

    [Theory]
    [InlineData(1, null, 300)]
    [InlineData(2, null, 300)]
    [InlineData(1, 0, 400)]
    [InlineData(1, 1, 300)]
    public async Task RealPricing_V2ChildChargesPersistAndRemainAuthoritativeForWalletAllocation(
        int adults, int? quota, int total)
    {
        await using var harness = await BookingSessionTestHarness.CreateAsync();
        await using (var setup = harness.CreateContext())
        {
            var property = await setup.Properties.SingleAsync(item => item.Id == 1);
            property.FreeChildAgeLimit = 5;
            property.MaxFreeChildren = quota;
            property.ChildPrice = 50;
            (await setup.RoomTypes.SingleAsync(item => item.Id == 10)).MaxChildren = 2;
            setup.SiteSettings.Add(new SiteSetting
            {
                Key = ChildPricingRuleResolver.HalfPriceChildMaxAgeKey, Value = "12", IsActive = true
            });
            await setup.SaveChangesAsync();
        }
        await using var scope = harness.CreateService(useAuthoritativePricing: true);
        var item = CreateItem(10, 100);
        item.Adults = adults;
        item.Children = 2;
        item.ChildAges = [4, 8];
        var result = await scope.Service.CreateAsync(CreateRequest(item));
        Assert.Equal(total, Assert.Single(result.Reservations).FinalAmount);
        await using var verification = harness.CreateContext();
        var saved = await verification.Reservations.SingleAsync();
        Assert.Equal(total, saved.FinalAmount);
        Assert.Equal(total, saved.TotalPrice);
        Assert.Equal(adults, saved.AdultCount);
        Assert.Equal(2, saved.ChildCount);
        var funding = Assert.Single(BookingWalletFunding.Allocate([saved], total - 50m));
        Assert.Equal(total, funding.GuestPayable);
        Assert.Equal(total - 50m, funding.WalletAmount);
        Assert.Equal(50m, funding.GuestPayable - funding.WalletAmount);
    }

    private static BookingSessionCreateRequest CreateRequest(
        params BookingSessionReservationCreateItem[] items) =>
        new()
        {
            ClientId = 1,
            GuestId = 1,
            PropertyId = 1,
            Items = items
        };

    private static BookingSessionReservationCreateItem CreateItem(
        int roomTypeId,
        int? roomId,
        string? notes = null) =>
        new()
        {
            RoomTypeId = roomTypeId,
            RoomId = roomId,
            CheckInDate = new DateOnly(2035, 2, 1),
            CheckOutDate = new DateOnly(2035, 2, 3),
            Adults = 1,
            Notes = notes
        };

    private static AccountBookingSessionCreateRequest CreateAccountRequest(
        params AccountBookingSessionReservationCreateItem[] items) =>
        new()
        {
            IdempotencyKey = Guid.NewGuid().ToString("N"),
            Items = items
        };

    private static AccountBookingSessionCreateRequest CreateOtherGuestAccountRequest(
        params AccountBookingSessionReservationCreateItem[] items) =>
        new()
        {
            IdempotencyKey = Guid.NewGuid().ToString("N"),
            BookingForSelf = false,
            PrimaryGuest = new AccountBookingSessionPrimaryGuestRequest
            {
                FirstName = "Niloofar",
                LastName = "Traveler",
                Mobile = "09123456789"
            },
            Items = items
        };

    private static AccountBookingSessionReservationCreateItem CreateAccountItem(
        int roomTypeId,
        int? roomId) =>
        new()
        {
            RoomTypeId = roomTypeId,
            RoomId = roomId,
            CheckInDate = new DateOnly(2035, 2, 1),
            CheckOutDate = new DateOnly(2035, 2, 3),
            Adults = 1
        };

    private static Reservation CreateConsumingReservation(int roomTypeId) =>
        new()
        {
            ReservationNumber = $"KCH-EXISTING-{Guid.NewGuid():N}",
            ClientId = 1,
            GuestId = 1,
            PropertyId = 1,
            RoomTypeId = roomTypeId,
            CheckInDate = new DateOnly(2035, 2, 1),
            CheckOutDate = new DateOnly(2035, 2, 3),
            AdultCount = 1,
            Currency = "IRR",
            Status = ReservationStatus.Confirmed
        };

    private sealed record CreateAttempt(
        BookingSessionCreateResult? Result,
        Exception? Error);

    private sealed class BookingSessionTestHarness : IAsyncDisposable
    {
        private readonly DbContextOptions<KoochDbContext> options;

        private BookingSessionTestHarness(DbContextOptions<KoochDbContext> options)
        {
            this.options = options;
        }

        public static async Task<BookingSessionTestHarness> CreateAsync()
        {
            var options = new DbContextOptionsBuilder<KoochDbContext>()
                .UseInMemoryDatabase($"booking-session-service-{Guid.NewGuid():N}")
                .ConfigureWarnings(warnings =>
                    warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
                .Options;
            var harness = new BookingSessionTestHarness(options);
            await using var context = harness.CreateContext();
            context.Users.Add(new User
            {
                Id = 1,
                FirstName = "Booking",
                LastName = "Client",
                PasswordHash = "hash",
                Role = UserRole.Client,
                IsActive = true
            });
            context.Guests.Add(new Guest
            {
                Id = 1,
                UserId = 1,
                FirstName = "Booking",
                LastName = "Guest"
            });
            context.SiteSettings.Add(new SiteSetting
            {
                Id = 1,
                Key = "reservation.paymentWindowMinutes",
                Value = "45",
                Type = SiteSettingType.Number,
                Group = "Reservation",
                Label = "Payment window",
                IsActive = true
            });
            context.SiteSettings.Add(new SiteSetting
            {
                Id = 2,
                Key = "reservation.ownerApprovalWindowMinutes",
                Value = "45",
                Type = SiteSettingType.Number,
                Group = "Reservation",
                Label = "Owner approval window",
                IsActive = true
            });
            context.Properties.AddRange(
                new Property
                {
                    Id = 1,
                    OwnerId = 1,
                    DestinationId = 1,
                    Name = "Property One",
                    Slug = "property-one",
                    Description = "Test property",
                    Address = "Address",
                    City = "City",
                    Country = "IR",
                    Status = PropertyStatus.Approved
                },
                new Property
                {
                    Id = 2,
                    OwnerId = 1,
                    DestinationId = 1,
                    Name = "Property Two",
                    Slug = "property-two",
                    Description = "Test property",
                    Address = "Address",
                    City = "City",
                    Country = "IR",
                    Status = PropertyStatus.Approved
                });
            context.RoomTypes.AddRange(
                CreateRoomType(10, 1, 2),
                CreateRoomType(20, 1, 2),
                CreateRoomType(30, 2, 2),
                CreateRoomType(40, 1, 1, InventoryMode.TypeBasedInventory));
            context.Rooms.AddRange(
                CreateRoom(100, 10),
                CreateRoom(200, 20),
                CreateRoom(300, 30));
            await context.SaveChangesAsync();
            return harness;
        }

        public KoochDbContext CreateContext() => new(options);

        public ServiceScope CreateService(TestReservationPricingService? pricing = null, bool useAuthoritativePricing = false,
            IPropertySameNightBookingPolicyService? sameNightPolicy = null,
            IPropertyDirectBookingContextService? directContexts = null)
        {
            var context = CreateContext();
            var notificationDispatcher = new RecordingReservationNotificationDispatcher();
            var childRules = new ChildPricingRuleResolver(context);
            IReservationPricingService pricingService = useAuthoritativePricing
                ? new ReservationPricingService(context, new PricingService(), childRules,
                    new ReservationRulesResolver(context, childRules))
                : pricing ?? new TestReservationPricingService();
            var service = new BookingSessionService(
                context,
                new EffectiveAvailabilityService(context),
                pricingService,
                new ReservationStatusWorkflow(),
                new ReservationNumberGenerator(context),
                new BookingSessionCodeGenerator(context),
                notificationDispatcher,
                sameNightPolicy ?? new PropertySameNightBookingPolicyService(TimeProvider.System),
                new ReservationActivityService(context, new StubPermissionService(true)), directContexts);
            return new ServiceScope(context, service, notificationDispatcher);
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;

        private static RoomType CreateRoomType(
            int id,
            int propertyId,
            int inventory,
            InventoryMode inventoryMode = InventoryMode.NamedRooms) =>
            new()
            {
                Id = id,
                PropertyId = propertyId,
                Name = $"Room Type {id}",
                Slug = $"room-type-{id}",
                Description = "Test room type",
                MaxAdults = 2,
                MaxChildren = 2,
                TotalInventory = inventory,
                InventoryMode = inventoryMode,
                BasePrice = 100,
                IsActive = true
            };

        private static Room CreateRoom(int id, int roomTypeId) =>
            new()
            {
                Id = id,
                RoomTypeId = roomTypeId,
                Name = $"Room {id}",
                IsActive = true
            };
    }

    private sealed class ServiceScope(
        KoochDbContext context,
        BookingSessionService service,
        RecordingReservationNotificationDispatcher notificationDispatcher) : IAsyncDisposable
    {
        public BookingSessionService Service { get; } = service;
        public RecordingReservationNotificationDispatcher NotificationDispatcher { get; } = notificationDispatcher;

        public async ValueTask DisposeAsync()
        {
            await context.DisposeAsync();
        }
    }

    private sealed class TestReservationPricingService : IReservationPricingService
    {
        private int callCount;
        private int publicCallCount;

        public int? ThrowOnCall { get; init; }
        public int? ThrowOnPublicCall { get; init; }
        public Func<int, string> CurrencyForRoomType { get; init; } = _ => "IRR";

        public Task<ReservationPricePreviewResponse> PreviewReservationPriceAsync(
            ReservationPricePreviewRequest request,
            CancellationToken cancellationToken = default)
        {
            var currentCall = Interlocked.Increment(ref callCount);
            if (ThrowOnCall == currentCall)
            {
                throw new InvalidOperationException("Pricing failed for the requested item.");
            }

            return Price(request);
        }

        public Task<ReservationPricePreviewResponse> PreviewPublicBookingPriceAsync(
            ReservationPricePreviewRequest request,
            CancellationToken cancellationToken = default)
        {
            var currentCall = Interlocked.Increment(ref publicCallCount);
            if (ThrowOnPublicCall == currentCall)
            {
                throw new IncompleteDailyPricingException(
                    request.RoomTypeId,
                    [request.CheckInDate]);
            }

            return Price(request);
        }

        private Task<ReservationPricePreviewResponse> Price(
            ReservationPricePreviewRequest request) =>
            Task.FromResult(new ReservationPricePreviewResponse
            {
                PropertyId = request.PropertyId,
                RoomTypeId = request.RoomTypeId,
                GuestType = request.GuestType,
                CheckInDate = request.CheckInDate,
                CheckOutDate = request.CheckOutDate,
                NightsCount = request.CheckOutDate.DayNumber - request.CheckInDate.DayNumber,
                Adults = request.Adults,
                Children = request.Children,
                RoomCount = 1,
                BaseAmount = 100,
                FinalAmount = 100,
                Currency = CurrencyForRoomType(request.RoomTypeId)
            });
    }
}

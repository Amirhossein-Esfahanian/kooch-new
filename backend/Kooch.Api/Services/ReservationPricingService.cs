using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public class ReservationPricingService(
    KoochDbContext dbContext,
    PricingService pricingService,
    IChildPricingRuleResolver childPricingRuleResolver,
    IReservationRulesResolver reservationRulesResolver) : IReservationPricingService
{
    public Task<ReservationPricePreviewResponse> PreviewManualOccupancyReferenceAsync(
        ReservationPricePreviewRequest request, CancellationToken cancellationToken = default) =>
        PreviewCoreAsync(request, requireCompleteDailyPricing: false, cancellationToken,
            requireValidManualPricing: true, baseStayReference: true);

    public Task<ReservationPricePreviewResponse> PreviewManualCreationPriceAsync(
        ReservationPricePreviewRequest request, CancellationToken cancellationToken = default) =>
        PreviewCoreAsync(request, requireCompleteDailyPricing: false, cancellationToken, requireValidManualPricing: true);

    public async Task<ReservationPricePreviewResponse> PreviewReservationPriceAsync(
        ReservationPricePreviewRequest request,
        CancellationToken cancellationToken = default) =>
        await PreviewCoreAsync(request, requireCompleteDailyPricing: false, cancellationToken);

    public async Task<ReservationPricePreviewResponse> PreviewPublicBookingPriceAsync(
        ReservationPricePreviewRequest request,
        CancellationToken cancellationToken = default) =>
        await PreviewCoreAsync(request, requireCompleteDailyPricing: true, cancellationToken);

    private async Task<ReservationPricePreviewResponse> PreviewCoreAsync(
        ReservationPricePreviewRequest request,
        bool requireCompleteDailyPricing,
        CancellationToken cancellationToken,
        bool requireValidManualPricing = false, bool baseStayReference = false)
    {
        ValidateRequest(request);
        if (request.UnitGuestAllocations is not null || request.OccupancyGroups is not null)
            throw new ArgumentException("Per-unit allocation must be validated through the Admin manual quote.");

        var roomType = await dbContext.RoomTypes.AsNoTracking()
            .Include(item => item.Property)
            .SingleOrDefaultAsync(item =>
                    item.Id == request.RoomTypeId &&
                    item.PropertyId == request.PropertyId &&
                    item.IsActive,
                cancellationToken)
            ?? throw new KeyNotFoundException("Room type not found.");

        RatePlan? ratePlan = null;
        if (request.RatePlanId.HasValue)
        {
            ratePlan = await dbContext.RatePlans.AsNoTracking()
                .Include(plan => plan.MealPlan)
                .SingleOrDefaultAsync(plan => plan.Id == request.RatePlanId.Value, cancellationToken)
                ?? throw new KeyNotFoundException("Rate plan not found.");
        }
        ValidateSelectedRatePlan(request, ratePlan);

        var prices = await dbContext.RoomDailyPrices.AsNoTracking()
            .Where(item =>
                item.RoomTypeId == request.RoomTypeId &&
                item.GuestType == request.GuestType &&
                item.Date >= request.CheckInDate &&
                item.Date < request.CheckOutDate)
            .ToDictionaryAsync(item => item.Date, cancellationToken);
        if (requireCompleteDailyPricing)
            EnsureCompleteDailyPricing(request, prices);

        if (requireValidManualPricing)
        {
            var missingDates = GetReservationNights(request.CheckInDate, request.CheckOutDate)
                .Where(date =>
                {
                    var nightlyBase = prices.GetValueOrDefault(date)?.BasePrice ?? roomType.BasePrice ?? 0;
                    return nightlyBase <= 0 || nightlyBase + (ratePlan?.PriceModifierValue ?? 0) <= 0;
                }).ToArray();
            if (missingDates.Length > 0)
                throw new IncompleteDailyPricingException(request.RoomTypeId, missingDates);
        }

        var promotions = await dbContext.Promotions.AsNoTracking()
            .Include(item => item.PromotionRoomTypes)
            .Where(item =>
                item.IsActive &&
                item.StartDate < request.CheckOutDate &&
                item.EndDate >= request.CheckInDate &&
                (item.PropertyId == null || item.PropertyId == request.PropertyId) &&
                item.PromotionRoomTypes.Any(room => room.RoomTypeId == request.RoomTypeId))
            .ToListAsync(cancellationToken);

        var bookingDate = DateOnly.FromDateTime(DateTime.UtcNow);
        var effectiveRules = await reservationRulesResolver.ResolveAsync(
            request.PropertyId,
            request.RoomTypeId,
            cancellationToken);
        return CalculateLoadedPrice(request, roomType, ratePlan, prices, promotions,
            effectiveRules, bookingDate, requireCompleteDailyPricing, baseStayReference);
    }

    internal ReservationPricePreviewResponse CalculateLoadedPrice(
        ReservationPricePreviewRequest request,
        RoomType roomType,
        RatePlan? ratePlan,
        IReadOnlyDictionary<DateOnly, RoomDailyPrice> prices,
        IReadOnlyList<Promotion> promotions,
        EffectiveReservationRules effectiveRules,
        DateOnly bookingDate,
        bool requireCompleteDailyPricing = true, bool baseStayReference = false)
    {
        ValidateRequest(request);
        if (!roomType.IsActive || roomType.Id != request.RoomTypeId || roomType.PropertyId != request.PropertyId)
            throw new ArgumentException("Room type is not available for this property.");
        ValidateSelectedRatePlan(request, ratePlan);

        var nights = GetReservationNights(request.CheckInDate, request.CheckOutDate).ToList();
        if (requireCompleteDailyPricing)
            EnsureCompleteDailyPricing(request, prices);

        var childRules = effectiveRules.ChildPricingRules;
        ChildOccupancyResult occupancy;
        if (baseStayReference)
        {
            var evaluation = ChildOccupancyEvaluator.EvaluateManualUnit(ChildOccupancyRules.FromResolved(childRules),
                new(roomType.MaxAdults, roomType.MaxChildren, roomType.AllowExtraGuest, roomType.MaxExtraGuests),
                request.Adults, request.ChildAges, approvedOverride: true);
            if (request.RoomCount != 1 || evaluation.Status != OccupancyAllocationStatus.Exceptional)
                throw new ArgumentException("Base stay reference pricing requires one validated exceptional unit.");
            occupancy = evaluation.StandardResult;
        }
        else occupancy = ValidateOccupancy(roomType, childRules, request);
        var pricedAdults = checked(request.Adults + occupancy.AdultEquivalentChildren);
        var exceptionalGuests = baseStayReference
            ? checked((int)(occupancy.EffectiveAdultGuests - occupancy.AdultCapacity)) : 0;
        var exceptionalTariff = baseStayReference ? roomType.Property.ExtraGuestPrice : null;
        var nightSnapshots = new List<ReservationNightPriceSnapshot>();

        foreach (var night in nights)
        {
            var basePrice = requireCompleteDailyPricing
                ? prices[night].BasePrice
                : prices.GetValueOrDefault(night)?.BasePrice ?? roomType.BasePrice ?? 0;
            var effectiveRoomBase = basePrice + (ratePlan?.PriceModifierValue ?? 0);
            if (ratePlan is not null && effectiveRoomBase <= 0)
                throw new ArgumentException($"Rate plan produces a non-positive room price for {night:yyyy-MM-dd}.");
            var calculation = pricingService.CalculateClassifiedNightPrice(
                roomType.MaxAdults * request.RoomCount,
                effectiveRoomBase * request.RoomCount,
                childPricingRuleResolver.ResolveChildPrice(basePrice, childRules),
                effectiveRules.ExtraGuestPrice,
                pricedAdults - exceptionalGuests,
                occupancy.ChildRateChildren);
            // Exceptional capacity is authorized separately; its tariff is still the property's
            // existing nightly tariff, including when ordinary extra guests are disabled.
            var exceptionalAmount = exceptionalGuests * (exceptionalTariff ?? 0);
            if (exceptionalAmount < 0)
                throw new ArgumentException("Exceptional guest tariff cannot be negative.");
            nightSnapshots.Add(new ReservationNightPriceSnapshot
            {
                Date = night,
                BasePrice = calculation.BasePrice,
                ChildAmount = calculation.ChildCharge,
                ExtraGuestAmount = calculation.ExtraGuestCharge + exceptionalAmount,
                ExceptionalGuestAmount = baseStayReference ? exceptionalAmount : null,
                FinalAmount = calculation.TotalPrice + exceptionalAmount
            });
        }

        var promotionCalculations = pricingService.CalculateStayPrices(
            nightSnapshots.Select(night => (night.Date, night.FinalAmount)).ToArray(),
            roomType.Id,
            bookingDate,
            promotions);
        for (var index = 0; index < nightSnapshots.Count; index++)
        {
            var night = nightSnapshots[index];
            night.DiscountAmount = night.FinalAmount - promotionCalculations[index].FinalPrice;
            night.FinalAmount = promotionCalculations[index].FinalPrice;
        }

        return new ReservationPricePreviewResponse
        {
            PropertyId = request.PropertyId,
            RoomTypeId = request.RoomTypeId,
            GuestType = request.GuestType,
            CheckInDate = request.CheckInDate,
            CheckOutDate = request.CheckOutDate,
            NightsCount = nightSnapshots.Count,
            Adults = baseStayReference ? request.Adults : pricedAdults,
            Children = baseStayReference ? request.Children : occupancy.NonAdultEquivalentChildren,
            RoomCount = request.RoomCount,
            BaseAmount = nightSnapshots.Sum(item => item.BasePrice),
            ChildAmount = nightSnapshots.Sum(item => item.ChildAmount),
            ExtraGuestAmount = nightSnapshots.Sum(item => item.ExtraGuestAmount),
            ExceptionalGuestAmount = baseStayReference ? nightSnapshots.Sum(item => item.ExceptionalGuestAmount) : null,
            PricingWarnings = baseStayReference && exceptionalTariff is null
                ? [new("MissingExceptionalGuestTariff", roomType.Id, nights)] : null,
            DiscountAmount = nightSnapshots.Sum(item => item.DiscountAmount),
            FinalAmount = nightSnapshots.Sum(item => item.FinalAmount),
            Currency = "IRR",
            Nights = nightSnapshots
        };
    }

    private static void ValidateSelectedRatePlan(ReservationPricePreviewRequest request, RatePlan? ratePlan)
    {
        if (request.RatePlanId.HasValue && ratePlan is null)
            throw new KeyNotFoundException("Rate plan not found.");
        if (ratePlan is not null && (!ratePlan.IsActive || ratePlan.Id != request.RatePlanId ||
            ratePlan.RoomTypeId != request.RoomTypeId ||
            ratePlan.PriceModifierType != PriceModifierType.FixedAmount ||
            (ratePlan.MealPlanId.HasValue && ratePlan.MealPlan is null)))
            throw new ArgumentException("Rate plan is not available for this room type.");

        if (ratePlan?.MinimumNights is int minimumNights &&
            request.CheckOutDate.DayNumber - request.CheckInDate.DayNumber < minimumNights)
            throw new ArgumentException("Stay is shorter than the selected rate plan minimum nights.");
    }

    private static void EnsureCompleteDailyPricing(
        ReservationPricePreviewRequest request,
        IReadOnlyDictionary<DateOnly, RoomDailyPrice> prices)
    {
        var unavailableDates = GetReservationNights(request.CheckInDate, request.CheckOutDate)
            .Where(night => !prices.TryGetValue(night, out var price) || price.BasePrice <= 0)
            .ToArray();
        if (unavailableDates.Length > 0)
            throw new IncompleteDailyPricingException(request.RoomTypeId, unavailableDates);
    }

    private static void ValidateRequest(ReservationPricePreviewRequest request)
    {
        if (request.RatePlanId is <= 0)
            throw new ArgumentException("Rate plan identifier must be positive.");
        if (request.CheckInDate >= request.CheckOutDate)
        {
            throw new ArgumentException("بازه تاریخ نامعتبر است");
        }

        if (request.RoomCount <= 0 || request.Adults < 0 || request.Children < 0)
        {
            throw new ArgumentException("اطلاعات مهمان یا تعداد اتاق معتبر نیست.");
        }
        if (request.ChildAges is null || request.ChildAges.Count != request.Children)
        {
            throw new ArgumentException("سن همه کودکان باید مشخص شود.");
        }
        if (request.ChildAges.Any(age => age is < 0 or > 17))
        {
            throw new ArgumentException("سن کودک باید بین صفر و ۱۷ سال باشد.");
        }
    }

    private static ChildOccupancyResult ValidateOccupancy(
        RoomType roomType,
        ChildPricingRules childRules,
        ReservationPricePreviewRequest request)
    {
        var occupancy = ChildOccupancyEvaluator.Evaluate(ChildOccupancyRules.FromResolved(childRules),
            new RoomTypeOccupancyCapacity(roomType.MaxAdults, roomType.MaxChildren,
                roomType.AllowExtraGuest, roomType.MaxExtraGuests),
            request.Adults, request.ChildAges, request.RoomCount);

        if (occupancy.FailureReasons.Contains(ChildOccupancyFailureReason.ChildCapacityExceeded))
        {
            throw new InvalidOperationException("تعداد کودکان از حد مجاز این اتاق بیشتر است.");
        }

        if (occupancy.FailureReasons.Contains(ChildOccupancyFailureReason.AdultCapacityExceeded))
        {
            throw new InvalidOperationException(
                roomType.AllowExtraGuest
                    ? "تعداد مهمانان معادل بزرگسال از ظرفیت اتاق و نفرات اضافه بیشتر است."
                    : "تعداد مهمانان معادل بزرگسال از ظرفیت پایه اتاق بیشتر است.");
        }
        if (!occupancy.IsEligible)
            throw new ArgumentException("قوانین ظرفیت اتاق معتبر نیست.");
        return occupancy;
    }

    private static IEnumerable<DateOnly> GetReservationNights(DateOnly checkInDate, DateOnly checkOutDate)
    {
        for (var date = checkInDate; date < checkOutDate; date = date.AddDays(1))
        {
            yield return date;
        }
    }
}

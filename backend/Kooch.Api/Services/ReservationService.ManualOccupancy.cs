using System.Security.Cryptography;
using System.Text.Json;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public partial class ReservationService
{
    public async Task ApplyAdminOccupancyDetailsAsync(ReservationResponse response,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default)
    {
        response.OccupancyOverrideAdmin = null;
        if (currentUser.Role is not (UserRole.SuperAdmin or UserRole.AdminAssistant) ||
            !await propertyAuthorizationService.HasPropertyPermissionAsync(currentUser.UserId, response.PropertyId, "bookings.view", cancellationToken))
            return;
        var saved = await dbContext.Reservations.AsNoTracking()
            .Where(r => r.Id == response.ReservationId && r.PropertyId == response.PropertyId)
            .Select(r => new { r.OccupancyOverrideSnapshotJson, r.TotalPrice, r.FinalAmount }).SingleAsync(cancellationToken);
        response.OccupancyOverrideAdmin = ReservationOccupancyOverride.ToAdmin(saved.OccupancyOverrideSnapshotJson, saved.TotalPrice, saved.FinalAmount);
    }

    private static ManualOccupancyEvaluation MapOccupancyEvaluation(ManualGuestAllocationResult evaluation, IReadOnlyList<RoomType> types,
        bool canOverride = false) =>
        new(evaluation.Status.ToString(), evaluation.Units.Select(unit => {
            var type = types[unit.SelectedRoomIndex];
            var result = unit.Occupancy.StandardResult;
            return new ManualOccupancyUnitEvaluation(unit.SelectedRoomIndex, type.Id, unit.Occupancy.Status.ToString(),
                type.MaxAdults, type.MaxChildren, type.AllowExtraGuest, type.MaxExtraGuests,
                result.AdultCapacity, result.ChildCapacity, result.FreeChildren, result.ChildRateChildren, result.AdultEquivalentChildren) {
                AdditionalAdultEquivalentGuests = unit.Occupancy.Status == OccupancyAllocationStatus.Exceptional
                    ? checked((int)(result.EffectiveAdultGuests - result.AdultCapacity)) : 0 };
        }).ToArray(), evaluation.Errors.Select(e => e.Reason.ToString()).Distinct().ToArray()) {
            CanOverrideOccupancy = canOverride, Allocations = evaluation.Allocations,
            OverrideContributingRoomTypeIds = evaluation.OverrideContributingRoomTypeIds };

    private async Task<ManualGuestAllocationResult> ValidateControlledAllocationAsync(Property property,
        IReadOnlyList<RoomType> types, int adults, IReadOnlyList<int> ages,
        IReadOnlyList<ExplicitRoomGuestAllocation> units, int actorUserId, CancellationToken ct)
    {
        var result = await ReservationOccupancyOverride.ValidateAllocationAsync(dbContext, propertyAuthorizationService,
            property.Id, actorUserId, adults, ages, types.Select(t => t.Id).ToArray(), units, ct);
        if (result.Errors.Any(e => e.Reason == ManualAllocationFailure.PermissionDenied))
            throw new UnauthorizedAccessException("مجوز استثنای ظرفیت این اقامتگاه را ندارید.");
        if (!result.IsValid)
            throw new ArgumentException(string.Join(" ", result.Errors.Select(error => error.Reason switch
            {
                ManualAllocationFailure.ActualAdultRequired => "هر اتاق باید حداقل یک بزرگسال واقعی داشته باشد.",
                ManualAllocationFailure.GuestTotalsMismatch => "مجموع بزرگسالان و سن کودکان تخصیص‌یافته باید با اطلاعات اقامت یکسان باشد.",
                ManualAllocationFailure.UnitMismatch => "تخصیص مهمانان باید با واحدهای انتخاب‌شده مطابقت داشته باشد.",
                ManualAllocationFailure.CapacityExceeded => "ترکیب مهمانان با ظرفیت مجاز واحد سازگار نیست.",
                ManualAllocationFailure.OverrideReasonRequired => "دلیل استثنای ظرفیت باید بین ۱ تا ۱۰۰ نویسه باشد.",
                ManualAllocationFailure.OverrideConfirmationRequired => "هماهنگی مالک و مهمان و قانونی و ایمن بودن اقامت را تأیید کنید.",
                _ => "اطلاعات تخصیص مهمانان معتبر نیست."
            }).Distinct()));
        return result;
    }

    private Task<ReservationPricePreviewResponse> PriceManualUnitAsync(ReservationPricePreviewRequest request,
        bool exceptional, CancellationToken ct) => exceptional
        ? pricingService.PreviewManualOccupancyReferenceAsync(request, ct)
        : pricingService.PreviewManualCreationPriceAsync(request, ct);

    private async Task<string> ControlledReviewHashAsync(Property property, DateOnly checkIn, DateOnly checkOut,
        IReadOnlyList<(int RoomTypeId, int? RoomId)> identities, IReadOnlyList<RoomType> types,
        IReadOnlyList<ExplicitRoomGuestAllocation> units, ManualGuestAllocationResult validation,
        IReadOnlyList<ReservationPricePreviewResponse> prices, CancellationToken ct)
    {
        var resolver = new ChildPricingRuleResolver(dbContext);
        var childRules = resolver.Resolve(property.FreeChildAgeLimit, property.MaxFreeChildren,
            property.ChildPrice, await resolver.GetGlobalDefaultsAsync(ct));
        return Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            Version = 1, property.Id, CheckIn = checkIn, CheckOut = checkOut,
            CurrencyLabel = await BookingCurrencyLabel.ReadAsync(dbContext, ct), ChildRules = childRules,
            Units = units.OrderBy(u => u.SelectedRoomIndex).Select(u => new {
                u.SelectedRoomIndex, identities[u.SelectedRoomIndex].RoomTypeId, identities[u.SelectedRoomIndex].RoomId,
                u.Adults, u.ChildAges, u.ApproveOverride, Reason = u.Reason?.Trim(), u.OwnerGuestSafetyConfirmed,
                Limits = new RoomTypeOccupancyCapacity(types[u.SelectedRoomIndex].MaxAdults, types[u.SelectedRoomIndex].MaxChildren,
                    types[u.SelectedRoomIndex].AllowExtraGuest, types[u.SelectedRoomIndex].MaxExtraGuests),
                validation.Units[u.SelectedRoomIndex].Occupancy.Status,
                ReferencePricing = validation.Units[u.SelectedRoomIndex].Occupancy.Status == OccupancyAllocationStatus.Exceptional
                    ? ReservationOccupancyOverride.CurrentReferencePricingBasis : "Standard",
                Price = prices[u.SelectedRoomIndex]
            })
        })));
    }
}

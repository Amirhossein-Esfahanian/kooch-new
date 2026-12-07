using Kooch.Api.Data;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace Kooch.Api.Services;

public sealed class ReservationVoucherQueryService(
    KoochDbContext dbContext,
    IPermissionService permissionService) : IReservationVoucherQueryService
{
    public async Task<GuestReservationVoucherResponse> GetForGuestAsync(
        int userId,
        string reservationNumber,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(reservationNumber))
        {
            throw new KeyNotFoundException("Voucher not found.");
        }

        var normalizedReservationNumber = reservationNumber.Trim();
        var response = await dbContext.ReservationVouchers.AsNoTracking()
            .Where(voucher =>
                voucher.Reservation.ReservationNumber == normalizedReservationNumber &&
                dbContext.Reservations.ForGuestUser(userId)
                    .Any(reservation => reservation.Id == voucher.ReservationId))
            .Select(voucher => new GuestReservationVoucherResponse
            {
                OccupancyOverride = ReservationOccupancyOverride.ToGuest(voucher.Reservation.OccupancyOverrideSnapshotJson),
                VoucherNumber = voucher.VoucherNumber,
                ReservationNumber = voucher.ReservationNumberSnapshot,
                IssuedAtUtc = voucher.IssuedAtUtc,
                PropertyName = voucher.PropertyNameSnapshot,
                GuestName = voucher.Reservation.TravelerSnapshotKind.HasValue ||
                    voucher.Reservation.Guest != null && voucher.Reservation.Guest.UserId == userId
                    ? voucher.GuestNameSnapshot : string.Empty,
                RoomTypeName = voucher.RoomTypeNameSnapshot,
                RoomName = voucher.RoomNameSnapshot,
                HasExplicitRatePlan = voucher.Reservation.RatePlanId != null,
                RatePlanName = voucher.Reservation.RatePlanNameSnapshot,
                MealPlanName = voucher.Reservation.MealPlanNameSnapshot,
                CheckIn = voucher.CheckInSnapshot,
                CheckOut = voucher.CheckOutSnapshot,
                Nights = voucher.NightsSnapshot,
                AdultCount = voucher.AdultCountSnapshot,
                ChildCount = voucher.ChildCountSnapshot,
                GrossAmount = voucher.GrossAmount,
                HasNegotiatedPrice = dbContext.AuditLogs.Any(log => log.EntityType == nameof(Reservation) &&
                    log.EntityId == voucher.ReservationId && log.Action == AuditAction.PriceChanged && log.Description != null &&
                    log.Description.Contains("\"Kind\":\"ManualCreationNegotiatedPrice\"")),
                CurrencyLabel = voucher.Reservation.CurrencyLabel,
                Currency = voucher.Currency
            })
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Voucher not found.");
        if (response.OccupancyOverride is { } occupancy)
        {
            response.AdultCount = occupancy.Adults;
            response.ChildCount = occupancy.Children;
        }
        return response;
    }

    public async Task<OwnerReservationVoucherResponse> GetForPropertyAsync(
        int userId,
        int propertyId,
        int reservationId,
        CancellationToken cancellationToken = default)
    {
        if (!await permissionService.CanAsync(
                userId,
                propertyId,
                "financial.view",
                cancellationToken))
        {
            throw new UnauthorizedAccessException("You cannot view this property's financial vouchers.");
        }

        return WithActualOccupancy(await FinancialProjection(dbContext.ReservationVouchers.AsNoTracking()
            .Where(voucher =>
                voucher.ReservationId == reservationId &&
                voucher.PropertyId == propertyId), propertyFacing: true)
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Voucher not found."));
    }

    public async Task<OwnerReservationVoucherResponse> GetForAdminAsync(
        int reservationId,
        CancellationToken cancellationToken = default) =>
        WithActualOccupancy(await FinancialProjection(dbContext.ReservationVouchers.AsNoTracking()
                .Where(voucher => voucher.ReservationId == reservationId))
            .SingleOrDefaultAsync(cancellationToken)
            ?? throw new KeyNotFoundException("Voucher not found."));

    public async Task<OwnerReservationVoucherResponse> GetForAdminAsync(int reservationId,
        (int UserId, UserRole Role) actor, CancellationToken cancellationToken = default)
    {
        var response = await GetForAdminAsync(reservationId, cancellationToken);
        var saved = await dbContext.Reservations.AsNoTracking().Where(r => r.Id == reservationId)
            .Select(r => new { r.PropertyId, r.OccupancyOverrideSnapshotJson, r.TotalPrice, r.FinalAmount }).SingleAsync(cancellationToken);
        if (actor.Role is UserRole.SuperAdmin or UserRole.AdminAssistant &&
            await permissionService.CanAsync(actor.UserId, saved.PropertyId, "financial.view", cancellationToken))
            response.OccupancyOverrideAdmin = ReservationOccupancyOverride.ToAdmin(saved.OccupancyOverrideSnapshotJson, saved.TotalPrice, saved.FinalAmount);
        return response;
    }

    private static OwnerReservationVoucherResponse WithActualOccupancy(OwnerReservationVoucherResponse response)
    {
        if (response.OccupancyOverride is { } occupancy)
        {
            response.AdultCount = occupancy.Adults;
            response.ChildCount = occupancy.Children;
        }
        return response;
    }

    private IQueryable<OwnerReservationVoucherResponse> FinancialProjection(
        IQueryable<ReservationVoucher> vouchers, bool propertyFacing = false) =>
        vouchers.Select(voucher => new OwnerReservationVoucherResponse
            {
                OccupancyOverride = ReservationOccupancyOverride.ToOperational(voucher.Reservation.OccupancyOverrideSnapshotJson),
                VoucherNumber = voucher.VoucherNumber,
                ReservationNumber = voucher.ReservationNumberSnapshot,
                IssuedAtUtc = voucher.IssuedAtUtc,
                PropertyName = voucher.PropertyNameSnapshot,
                GuestName = voucher.GuestNameSnapshot,
                GuestMobile = !propertyFacing || voucher.Property.ShowGuestPhoneToPropertyUsers
                    ? voucher.GuestMobileSnapshot
                    : null,
                RoomTypeName = voucher.RoomTypeNameSnapshot,
                RoomName = voucher.RoomNameSnapshot,
                HasExplicitRatePlan = voucher.Reservation.RatePlanId != null,
                RatePlanName = voucher.Reservation.RatePlanNameSnapshot,
                MealPlanName = voucher.Reservation.MealPlanNameSnapshot,
                CheckIn = voucher.CheckInSnapshot,
                CheckOut = voucher.CheckOutSnapshot,
                Nights = voucher.NightsSnapshot,
                AdultCount = voucher.AdultCountSnapshot,
                ChildCount = voucher.ChildCountSnapshot,
                GrossAmount = voucher.GrossAmount,
                HasNegotiatedPrice = dbContext.AuditLogs.Any(log => log.EntityType == nameof(Reservation) &&
                    log.EntityId == voucher.ReservationId && log.Action == AuditAction.PriceChanged && log.Description != null &&
                    log.Description.Contains("\"Kind\":\"ManualCreationNegotiatedPrice\"")),
                CurrencyLabel = voucher.Reservation.CurrencyLabel,
                Currency = voucher.Currency,
                CommissionRate = voucher.CommissionRate,
                CommissionAmount = voucher.CommissionAmount,
                PropertyPayableAmount = voucher.PropertyPayableAmount
            });
}

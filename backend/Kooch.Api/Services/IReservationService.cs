using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;

namespace Kooch.Api.Services;

public interface IReservationService
{
    Task<IReadOnlyList<ReservationLookupItemResponse>> LookupAsync(ReservationLookupQuery query,
        (int UserId, UserRole Role) actor, int? propertyId = null, CancellationToken cancellationToken = default)
        => throw new NotSupportedException();
    Task<InventoryReservationSummaryResponse> GetInventoryReservationSummariesAsync(int propertyId, int roomTypeId,
        DateOnly date, (int UserId, UserRole Role) actor, CancellationToken ct = default) => throw new NotSupportedException();
    Task<IReadOnlyList<CancellationPolicyOption>> GetManualCancellationPoliciesAsync(int propertyId,
        (int UserId, UserRole Role) actor, CancellationToken ct = default) => throw new NotSupportedException();
    Task<ReservationPricePreviewResponse> PreviewManualBookingPriceAsync(ReservationPricePreviewRequest request,
        CancellationToken cancellationToken = default, (int UserId, UserRole Role)? currentUser = null);

    Task ApplyPropertyGuestPhoneVisibilityAsync(
        int propertyId,
        ReservationResponse response,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ReservationListItemResponse>> SearchAsync(
        ReservationListQuery query,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ReservationListItemResponse>> SearchByPropertyAsync(
        int propertyId,
        ReservationListQuery query,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> GetByIdAsync(
        int reservationId,
        int? propertyId = null,
        CancellationToken cancellationToken = default);

    Task<ReservationCancellationFinancialStateResponse> GetCancellationFinancialStateAsync(
        int reservationId,
        CancellationToken cancellationToken = default);

    Task<PagedResult<ReservationListItemResponse>> SearchByGuestUserAsync(
        int userId,
        ReservationListQuery query,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> GetByIdForGuestUserAsync(
        int userId,
        int reservationId,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> GetByNumberForGuestUserAsync(
        int userId,
        string reservationNumber,
        CancellationToken cancellationToken = default);

    Task<ManualBookingCreateResponse> CreateAsync(
        ReservationCreateRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> UpdateAsync(
        int reservationId,
        ReservationUpdateRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> ApproveAsync(
        int reservationId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> PrepareManualPaymentAsync(int reservationId,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default);

    Task<ManualOrderPreparationResponse> GetManualOrderPreparationAsync(int reservationId,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default);

    Task<ManualOrderPreparationResponse> PrepareManualOrderPaymentAsync(int reservationId,
        ManualOrderPreparationRequest request, (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task ApplyAdminManualPaymentActionsAsync(ReservationResponse response,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default);

    Task ApplyAdminOrderSummaryAsync(ReservationResponse response,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default);

    Task ApplyAdminOccupancyDetailsAsync(ReservationResponse response,
        (int UserId, UserRole Role) currentUser, CancellationToken cancellationToken = default) => Task.CompletedTask;

    Task<ReservationResponse> CancelAsync(
        int reservationId,
        ReservationCancellationRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> AdjustPriceAsync(
        int reservationId,
        ReservationPriceAdjustmentRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<ReservationResponse> UpdateStatusAsync(
        int reservationId,
        ReservationStatusUpdateRequest request,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<Kooch.Api.Dtos.Payments.ManualOrderPaymentLinkQuote> GetOrderPaymentLinkQuoteAsync(int reservationId,
        (int UserId, UserRole Role) actor, CancellationToken ct = default);
    Task<ReservationPaymentLinkResponse> GenerateOrderPaymentLinkAsync(int reservationId,
        Kooch.Api.Dtos.Payments.ManualOrderPaymentLinkRequest request, (int UserId, UserRole Role) actor, CancellationToken ct = default);

    Task<ReservationPaymentLinkResponse> GeneratePaymentLinkAsync(
        int reservationId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<ReservationPaymentLinkResponse> GenerateGuestPaymentLinkAsync(
        int userId, string reservationNumber, CancellationToken cancellationToken = default);

    Task<ReservationPaymentLinkResponse> SendPaymentLinkAsync(
        int reservationId,
        (int UserId, UserRole Role) currentUser,
        CancellationToken cancellationToken = default);

    Task<bool> ExpirePaymentWindowAsync(
        int reservationId,
        CancellationToken cancellationToken = default);

    Task<int> ExpireApprovedUnpaidReservationsAsync(
        int batchSize,
        CancellationToken cancellationToken = default);

    Task<bool> ExpireApprovalWindowAsync(
        int reservationId,
        CancellationToken cancellationToken = default);

    Task<int> ExpirePendingApprovalReservationsAsync(
        int batchSize,
        CancellationToken cancellationToken = default);
}

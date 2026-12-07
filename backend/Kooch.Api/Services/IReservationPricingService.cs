using Kooch.Api.Dtos.Reservations;

namespace Kooch.Api.Services;

public interface IReservationPricingService
{
    Task<ReservationPricePreviewResponse> PreviewManualOccupancyReferenceAsync(
        ReservationPricePreviewRequest request, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException("Controlled occupancy reference pricing is not configured.");
    Task<ReservationPricePreviewResponse> PreviewManualCreationPriceAsync(
        ReservationPricePreviewRequest request, CancellationToken cancellationToken = default) =>
        PreviewReservationPriceAsync(request, cancellationToken);

    Task<ReservationPricePreviewResponse> PreviewReservationPriceAsync(
        ReservationPricePreviewRequest request,
        CancellationToken cancellationToken = default);

    Task<ReservationPricePreviewResponse> PreviewPublicBookingPriceAsync(
        ReservationPricePreviewRequest request,
        CancellationToken cancellationToken = default) =>
        PreviewReservationPriceAsync(request, cancellationToken);
}

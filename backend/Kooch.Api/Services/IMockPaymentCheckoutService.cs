using Kooch.Api.Dtos.Payments;

namespace Kooch.Api.Services;

internal interface IMockPaymentCheckoutService
{
    Task<ReservationPaymentOutcomeResponse> SimulateReservationAsync(string reservationNumber, string? token,
        int paymentId, bool succeeded, CancellationToken cancellationToken = default);

    Task<MockPaymentSimulationResponse> SimulateAsync(
        int userId,
        string sessionCode,
        bool succeeded,
        CancellationToken cancellationToken = default);
}

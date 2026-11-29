using System.Security.Claims;
using Kooch.Api.Authentication;
using Kooch.Api.Dtos.Payments;
using Kooch.Api.Services;
using Microsoft.AspNetCore.RateLimiting;

namespace Kooch.Api.Endpoints;

internal static class MockPaymentCheckoutEndpoints
{
    internal const string Route = "/api/dev/booking-sessions/{sessionCode}/mock-payment";

    internal static IEndpointRouteBuilder MapMockPaymentCheckout(
        this IEndpointRouteBuilder endpoints,
        bool enabled)
    {
        if (!enabled)
        {
            return endpoints;
        }

        endpoints.MapPost(Route, HandleAsync)
            .RequireAuthorization()
            .RequireRateLimiting(MockPaymentCheckoutRateLimitPolicy.Name);
        // The existing expiring link token is the capability; no Admin identity or browser amount is accepted.
        endpoints.MapPost("/api/dev/reservations/{reservationNumber}/mock-payment", async (
            string reservationNumber, string? token, ReservationPaymentSimulationRequest request,
            IMockPaymentCheckoutService service, CancellationToken ct) =>
        {
            try { return Results.Ok(await service.SimulateReservationAsync(reservationNumber, token, request.PaymentId, request.Succeeded, ct)); }
            catch (KeyNotFoundException) { return Results.NotFound(new { message = "لینک یا پرداخت آزمایشی در دسترس نیست." }); }
            catch (InvalidOperationException error) { return Results.Conflict(new { message = error.Message }); }
        }).RequireRateLimiting(MockPaymentCheckoutRateLimitPolicy.Name);
        return endpoints;
    }

    private static async Task<IResult> HandleAsync(
        string sessionCode,
        MockPaymentSimulationRequest request,
        HttpContext context,
        IMockPaymentCheckoutService service,
        CancellationToken cancellationToken)
    {
        if (!int.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
        {
            return Results.Unauthorized();
        }

        try
        {
            return Results.Ok(await service.SimulateAsync(
                userId,
                sessionCode,
                request.Succeeded,
                cancellationToken));
        }
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { message = "Mock payment was not found." });
        }
        catch (InvalidOperationException)
        {
            return Results.Conflict(new { message = "Mock payment could not be applied." });
        }
        catch (ArgumentException)
        {
            return Results.BadRequest(new { message = "Mock payment request is invalid." });
        }
    }
}

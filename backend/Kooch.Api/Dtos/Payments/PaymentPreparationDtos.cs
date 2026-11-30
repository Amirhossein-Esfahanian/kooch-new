using Kooch.Api.Entities;
using Kooch.Api.Serialization;
using System.Text.Json.Serialization;

namespace Kooch.Api.Dtos.Payments;

public class ReservationPaymentPreparationResponse
{
    public string? CurrencyLabel { get; set; }
    public bool IsValid { get; set; }
    public string? InvalidReason { get; set; }
    public int? ReservationId { get; set; }
    public string ReservationNumber { get; set; } = string.Empty;
    public string PropertyName { get; set; } = string.Empty;
    public string RoomTypeName { get; set; } = string.Empty;
    public DateOnly? CheckInDate { get; set; }
    public DateOnly? CheckOutDate { get; set; }
    public int NightsCount { get; set; }
    public ReservationStatus? Status { get; set; }
    public decimal TotalPrice { get; set; }
    public decimal PaidAmount { get; set; }
    public decimal RemainingAmount { get; set; }
    public string Currency { get; set; } = "IRR";
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentExpiresAtUtc { get; set; }
    public int? RemainingPaymentSeconds { get; set; }
    public string Message { get; set; } = string.Empty;
    public bool CanInitiate { get; set; }
    public decimal PendingReviewAmount { get; set; }
    public int? PaymentId { get; set; }
    public string? PaymentState { get; set; }
    public bool IsAggregate { get; set; }
    public string? OrderCode { get; set; }
    public IReadOnlyList<OrderPaymentLinkMember> Members { get; set; } = [];
}

public class ReservationPaymentInitiationResponse
{
    public bool IsValid { get; set; }
    public string Message { get; set; } = string.Empty;
    public int? PaymentId { get; set; }
    public bool IsReplay { get; set; }
}

public sealed class ReservationPaymentSimulationRequest
{
    public int PaymentId { get; set; }
    public bool Succeeded { get; set; }
}

public sealed record ReservationPaymentOutcomeResponse(string State, string Message);

public class PaymentConfirmationRequest
{
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "IRR";
    public string? Provider { get; set; }
    public string TransactionReference { get; set; } = string.Empty;
}

public class PaymentConfirmationResponse
{
    public int ReservationId { get; set; }
    public ReservationStatus ReservationStatus { get; set; }
    public bool CapacityClaimed { get; set; }
}

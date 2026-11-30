using Kooch.Api.Entities;
using Kooch.Api.Serialization;
using System.Text.Json.Serialization;

namespace Kooch.Api.Dtos.Payments;

public sealed class ManualOrderPaymentLinkQuote
{
    public int BookingSessionId { get; set; }
    public string OrderCode { get; set; } = "";
    public string Currency { get; set; } = "";
    public string CurrencyLabel { get; set; } = "";
    public decimal TotalAmount { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ExpiresAtUtc { get; set; }
    public bool CanCreate { get; set; }
    public string? BlockingReason { get; set; }
    public string QuoteHash { get; set; } = "";
    public List<OrderPaymentLinkMember> Members { get; set; } = [];
}

public sealed class OrderPaymentLinkMember
{
    public int ReservationId { get; set; }
    public int PropertyId { get; set; }
    public int RoomTypeId { get; set; }
    public int? RoomId { get; set; }
    public string ReservationNumber { get; set; } = "";
    public string PropertyName { get; set; } = "";
    public string RoomTypeName { get; set; } = "";
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public ReservationStatus Status { get; set; }
    public decimal Amount { get; set; }
    public decimal PaidAmount { get; set; }
    public string Currency { get; set; } = "";
    public string CurrencyLabel { get; set; } = "";
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentExpiresAtUtc { get; set; }
    public bool Included { get; set; }
    public string? ExclusionReason { get; set; }
}

public sealed class ManualOrderPaymentLinkRequest
{
    public string QuoteHash { get; set; } = "";
}

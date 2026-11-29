using System.ComponentModel.DataAnnotations;
using Kooch.Api.Entities;
using Kooch.Api.Serialization;
using System.Text.Json.Serialization;

namespace Kooch.Api.Dtos.Reservations;

public sealed class ManualOrderPreparationRequest
{
    [Required, MinLength(1)]
    public int[] ReservationIds { get; set; } = [];
}

public sealed class ManualOrderPreparationResponse
{
    public int BookingSessionId { get; set; }
    public string OrderCode { get; set; } = string.Empty;
    public string? CurrencyLabel { get; set; }
    public bool CanPrepare { get; set; }
    public string? BlockingReason { get; set; }
    public int EligibleCount { get; set; }
    public decimal EligibleAmount { get; set; }
    public IReadOnlyList<ManualOrderPreparationMember> Reservations { get; set; } = [];
}

public sealed class ManualOrderPreparationMember
{
    public int ReservationId { get; set; }
    public string? ReservationNumber { get; set; }
    public ReservationStatus Status { get; set; }
    public decimal Amount { get; set; }
    public string? CurrencyLabel { get; set; }
    public bool Eligible { get; set; }
    public string? ExclusionReason { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentExpiresAtUtc { get; set; }
}

using Kooch.Api.Entities;
using Kooch.Api.Serialization;
using System.Text.Json.Serialization;
using System.ComponentModel.DataAnnotations;

namespace Kooch.Api.Dtos.BookingSessions;

public sealed class BookingSessionDetailsResponse
{
    [JsonIgnore]
    public bool UsesIndividualReservationPayments { get; set; }
    public int BookingSessionId { get; set; }
    public string SessionCode { get; set; } = string.Empty;
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    public TimeOnly? ExpectedArrivalTime { get; set; }
    public byte? ExpectedArrivalDayOffset { get; set; }
    public bool ReceptionCoordinationRequired { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ReceptionCoordinationAcknowledgedAtUtc { get; set; }
    public string? SpecialRequest { get; set; }
    public BookingSessionPropertyResponse Property { get; set; } = new();
    public BookingSessionClientResponse Client { get; set; } = new();
    public BookingSessionGuestResponse? Guest { get; set; }
    public AccountBookingSessionPrimaryGuestResponse? PrimaryTraveler { get; set; }
    public BookingSessionDerivedSummaryResponse Summary { get; set; } = new();
    public IReadOnlyList<BookingSessionReservationDetailsResponse> Reservations { get; set; } = [];
}

public sealed class BookingSessionPropertyResponse
{
    public int PropertyId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
}

public sealed class BookingSessionClientResponse
{
    public int ClientId { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? PhoneNumber { get; set; }
    public string? Email { get; set; }
}

public sealed class BookingSessionGuestResponse
{
    public int GuestId { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? Mobile { get; set; }
    public string? Email { get; set; }
    public string? NationalCode { get; set; }
}

public sealed class BookingSessionDerivedSummaryResponse
{
    public string DerivedStatus { get; set; } = string.Empty;
    public int ReservationCount { get; set; }
    public decimal TotalAmount { get; set; }
    public decimal OriginalTotalAmount { get; set; }
    public DateOnly? EarliestCheckInDate { get; set; }
    public DateOnly? LatestCheckOutDate { get; set; }
    public bool IsPaymentReady { get; set; }
    public bool CanContinueWithApprovedReservations { get; set; }
    public int PayableReservationCount { get; set; }
    public decimal PayableAmount { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ContinuationPaymentDeadlineUtc { get; set; }
    public bool HasPendingApprovals { get; set; }
    public bool HasRejectedReservations { get; set; }
    public bool HasInconsistentPaymentDeadlines { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? EarliestPaymentDeadlineUtc { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? EarliestApprovalDeadlineUtc { get; set; }
    public IReadOnlyList<BookingSessionStatusCountResponse> StatusCounts { get; set; } = [];
}

public sealed class BookingSessionStatusCountResponse
{
    public ReservationStatus Status { get; set; }
    public int Count { get; set; }
}

public sealed class BookingSessionReservationDetailsResponse
{
    public int ReservationId { get; set; }
    public string ReservationNumber { get; set; } = string.Empty;
    public int RoomTypeId { get; set; }
    public int? RatePlanId { get; set; }
    public string? RatePlanName { get; set; }
    public string? MealPlanName { get; set; }
    public string RoomTypeName { get; set; } = string.Empty;
    public int? RoomId { get; set; }
    public string? RoomName { get; set; }
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public ReservationStatus Status { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentExpiresAtUtc { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ApprovalExpiresAtUtc { get; set; }
    public decimal FinalAmount { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    internal string? GuestNote { get; set; }
}

public sealed class AccountBookingSessionResponse
{
    [JsonIgnore]
    public bool UsesIndividualReservationPayments { get; set; }
    [JsonIgnore]
    public bool HasPendingPayment { get; set; }
    // New funding only; independent of balance and existing-attempt replay.
    public bool IsWalletPaymentEligible { get; set; }
    public string SessionCode { get; set; } = string.Empty;
    [JsonConverter(typeof(JsonNumberEnumConverter<CommissionType>))]
    public CommissionType? CommissionType { get; set; }
    public string DisplayCodeLabel { get; set; } = "کد سفارش";
    public BookingSessionPropertyResponse Property { get; set; } = new();
    public AccountBookingSessionPrimaryGuestResponse? PrimaryGuest { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    public TimeOnly? ExpectedArrivalTime { get; set; }
    public byte? ExpectedArrivalDayOffset { get; set; }
    public bool ReceptionCoordinationRequired { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ReceptionCoordinationAcknowledgedAtUtc { get; set; }
    public string? SpecialRequest { get; set; }
    public decimal TotalAmount { get; set; }
    public BookingSessionDerivedSummaryResponse Summary { get; set; } = new();
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? CommonPaymentDeadlineUtc { get; set; }
    public AccountBookingSessionPaymentResponse? Payment { get; set; }
    public IReadOnlyList<AccountBookingSessionReservationResponse> Reservations { get; set; } = [];
}

public sealed class AccountBookingSessionPrimaryGuestResponse
{
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? Mobile { get; set; }
    public string? Email { get; set; }
    public string? NationalCode { get; set; }
}

public sealed class AccountBookingSessionListQuery
{
    [Range(1, int.MaxValue)]
    public int? PropertyId { get; set; }
    [EnumDataType(typeof(CommissionType))]
    public CommissionType? CommissionType { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 10;
}

public sealed class AccountBookingSessionListItemResponse
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    [JsonConverter(typeof(JsonNumberEnumConverter<CommissionType>))]
    public CommissionType? CommissionType { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<AccountBookingSessionReservationResponse>? Reservations { get; set; }
    public string SessionCode { get; set; } = string.Empty;
    public BookingSessionPropertyResponse Property { get; set; } = new();
    public DateOnly? CheckInDate { get; set; }
    public DateOnly? CheckOutDate { get; set; }
    public int ReservationCount { get; set; }
    public decimal TotalAmount { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    public string DerivedStatus { get; set; } = string.Empty;
    public PaymentStatus? PaymentStatus { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentDeadlineUtc { get; set; }
    public bool IsPaymentReady { get; set; }
}

public sealed class AccountBookingSessionPaymentResponse
{
    public int PaymentId { get; set; }
    public PaymentStatus Status { get; set; }
    public decimal Amount { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    public string? Provider { get; set; }
    public DateTime? AppliedAtUtc { get; set; }
}

public sealed class AccountBookingSessionReservationResponse
{
    public string ReservationNumber { get; set; } = string.Empty;
    public int RoomTypeId { get; set; }
    public int? RatePlanId { get; set; }
    public string? RatePlanName { get; set; }
    public string? MealPlanName { get; set; }
    public string RoomTypeName { get; set; } = string.Empty;
    public int? RoomId { get; set; }
    public string? RoomName { get; set; }
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public ReservationStatus Status { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentExpiresAtUtc { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ApprovalExpiresAtUtc { get; set; }
    public decimal FinalAmount { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    internal string? GuestNote { get; set; }
}

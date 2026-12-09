using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Kooch.Api.Entities;
using Kooch.Api.Serialization;

namespace Kooch.Api.Dtos.Reservations;

public class ManualBookingCreateResponse
{
    public int BookingSessionId { get; set; }
    public string SessionCode { get; set; } = string.Empty;
    public decimal TotalAmount { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = string.Empty;
    public IReadOnlyList<ReservationResponse> Reservations { get; set; } = [];
}

public class ReservationListItemResponse
{
    public int? BookingSessionId { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? BookingSessionCode { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? LinkedReservationCount { get; set; }
    public int ReservationId { get; set; }
    public int Id { get; set; }
    public string ReservationNumber { get; set; } = string.Empty;
    public int PropertyId { get; set; }
    public string PropertyName { get; set; } = string.Empty;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? PropertyCoverImageUrl { get; set; }
    public int RoomTypeId { get; set; }
    public string RoomTypeName { get; set; } = string.Empty;
    public int? RoomId { get; set; }
    public string? RoomName { get; set; }
    public int? GuestId { get; set; }
    public string GuestFullName { get; set; } = string.Empty;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? GuestMobile { get; set; }
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public int NightsCount { get; set; }
    public int Adults { get; set; }
    public int Children { get; set; }
    public int RoomCount { get; set; }
    public decimal CalculatedPrice { get; set; }
    public decimal ManualAdjustment { get; set; }
    public decimal TotalPrice { get; set; }
    public decimal FinalAmount { get; set; }
    public decimal PaidAmount { get; set; }
    public decimal RemainingAmount { get; set; }
    public string? CurrencyLabel { get; set; }
    public string Currency { get; set; } = "IRR";
    public ReservationStatus Status { get; set; }
    public bool HasPendingCancellationRequest { get; set; }
    public ReservationSource Source { get; set; }
    public DateTime CreatedAtUtc { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? PaymentExpiresAtUtc { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ApprovalExpiresAtUtc { get; set; }
    public bool IsPaymentExpired { get; set; }
    public bool IsPaymentEligible { get; set; }
    public int? RemainingPaymentSeconds { get; set; }

    public string GuestName
    {
        get => GuestFullName;
        set => GuestFullName = value;
    }
}

public class ReservationResponse : ReservationListItemResponse
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ReservationOccupancyResponse? OccupancyOverride { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ReservationOccupancyAdminResponse? OccupancyOverrideAdmin { get; set; }
    public CancellationPolicySnapshotResponse? CancellationPolicySnapshot { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? PropertySlug { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public GuestReservationPaymentSummary? GuestPaymentSummary { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public GuestReservationOrderSummary? GuestOrder { get; set; }
    public AdminReservationCancellationRequestResponse? CancellationRequest { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ReservationCancellationOutcomeResponse? CancellationOutcome { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ReservationCancellationFinancialStateResponse? CancellationFinancial { get; set; }
    public int? RatePlanId { get; set; }
    public string? RatePlanName { get; set; }
    public string? MealPlanName { get; set; }
    public PricingGuestType GuestType { get; set; } = PricingGuestType.Iranian;
    public string? GuestEmail { get; set; }
    public string? GuestNationalCode { get; set; }
    public string? GuestPassportNumber { get; set; }
    public string? GuestNationality { get; set; }
    public decimal BaseAmount { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal CouponDiscountAmount { get; set; }
    public decimal ExtraGuestAmount { get; set; }
    public decimal ServiceFeeAmount { get; set; }
    public decimal ChildAmount { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal PayableAmount { get; set; }
    public string? Notes { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? HoldUntilUtc { get; set; }
    public int? CreatedByUserId { get; set; }
    public string? CreatedBy { get; set; }
    public DateTime? ApprovedAtUtc { get; set; }
    public int? ApprovedByUserId { get; set; }
    public string? ApprovedBy { get; set; }
    public DateTime? PaidAtUtc { get; set; }
    public DateTime? ConfirmedAtUtc { get; set; }
    public DateTime? CancelledAtUtc { get; set; }
    public int? CancelledByUserId { get; set; }
    public ReservationCancellationReason? CancellationReason { get; set; }
    public string? CancellationNote { get; set; }
    public DateTime? ExpiredAtUtc { get; set; }
    public int? ChangedByUserId { get; set; }
    public DateTime? ChangedAtUtc { get; set; }
    public IReadOnlyList<ReservationStatus> AllowedStatusTransitions { get; set; } = [];
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool CanPrepareManualPayment { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public bool CanPrepareManualOrderPayment { get; set; }
    public IReadOnlyList<ReservationTimelineEventResponse> Timeline { get; set; } = [];
}

public sealed class GuestReservationPaymentSummary
{
    public decimal ConfirmedPaidAmount { get; set; }
    public decimal PendingReviewAmount { get; set; }
    public decimal UnpaidAmount { get; set; }
    public decimal CollectibleAmount { get; set; }
    public bool UsesOrderPayment { get; set; }
    public bool CanPayOrder { get; set; }
    public IReadOnlyList<GuestManualReceiptResponse> ManualReceipts { get; set; } = [];
}

public sealed class GuestManualReceiptResponse
{
    // For shared receipts this is this reservation's allocation, never the order total.
    public decimal Amount { get; set; }
    public string CurrencyLabel { get; set; } = string.Empty;
    public ManualPaymentMethod Method { get; set; }
    public string? Reference { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime RegisteredAtUtc { get; set; }
    public ManualPaymentVerificationStatus VerificationStatus { get; set; }
    public bool HasActiveReviewProtection { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime? ReviewProtectionExpiresAtUtc { get; set; }
}

public sealed class GuestReservationOrderSummary
{
    public string OrderCode { get; set; } = string.Empty;
    public bool IncludesAllReservations { get; set; }
    public IReadOnlyList<GuestOrderReservationResponse> Reservations { get; set; } = [];
}

public sealed record GuestOrderReservationResponse(string ReservationNumber, string RoomTypeName,
    ReservationStatus Status);

public enum ReservationTimelineEventType
{
    Created,
    Updated,
    Approved,
    PaymentLinkCreated,
    Paid,
    StatusChanged,
    Cancelled,
    PriceAdjusted,
    GuestRequested,
    AdminCreated,
    RequestApproved,
    PaymentPrepared,
    ManualReceiptSubmitted,
    PaymentApproved,
    PaymentRejected,
    Confirmed,
    PaymentExpired,
    ApprovalExpired,
    ExpirationRecorded
}

public class ReservationTimelineEventResponse
{
    public ReservationTimelineEventType Type { get; set; }
    public DateTime TimestampUtc { get; set; }
    public int? ActorUserId { get; set; }
    public string? Actor { get; set; }
    public ReservationStatus? Status { get; set; }
    public ReservationCancellationReason? CancellationReason { get; set; }
    public decimal? OldAmount { get; set; }
    public decimal? NewAmount { get; set; }
    public string? Note { get; set; }
}

public class ReservationListQuery
{
    public bool? RequiresPaymentPreparation { get; set; }
    public bool? PendingCancellationRequest { get; set; }
    public int? PropertyId { get; set; }
    public string? ReservationNumber { get; set; }
    public ReservationStatus? Status { get; set; }
    public int? RoomTypeId { get; set; }
    public int? RoomId { get; set; }
    public string? RoomSearch { get; set; }
    public string? GuestSearch { get; set; }
    public ReservationBookingModeFilter? BookingMode { get; set; }
    public DateOnly? CheckInFrom { get; set; }
    public DateOnly? CheckInTo { get; set; }
    public DateOnly? CheckOutFrom { get; set; }
    public DateOnly? CheckOutTo { get; set; }
    public DateTime? CreatedFrom { get; set; }
    public DateTime? CreatedTo { get; set; }
    public decimal? TotalPriceMin { get; set; }
    public decimal? TotalPriceMax { get; set; }
    public decimal? PaidAmountMin { get; set; }
    public decimal? PaidAmountMax { get; set; }
    public decimal? RemainingAmountMin { get; set; }
    public decimal? RemainingAmountMax { get; set; }
    public ReservationSource? Source { get; set; }
    public string? CreatedBy { get; set; }
    public PaymentStatus? PaymentStatus { get; set; }
    public DateTime? PaymentDeadlineFrom { get; set; }
    public DateTime? PaymentDeadlineTo { get; set; }
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 25;
    public string? Sort { get; set; }
}

public enum ReservationBookingModeFilter
{
    Instant,
    OnRequest
}

public class AvailableRoomResponse
{
    public int Id { get; set; }
    public int RoomTypeId { get; set; }
    public string Name { get; set; } = string.Empty;
    public int Capacity { get; set; }
    public bool AllowExtraGuest { get; set; }
    public int MaxExtraGuests { get; set; }
    public ReservationBookingModeFilter BookingMode { get; set; }
}

public sealed class ManualBookingAvailabilityResponse
{
    public IReadOnlyList<ManualBookingRoomTypeOption> Options { get; set; } = [];
    public IReadOnlyList<ManualBookingExcludedOption> Excluded { get; set; } = [];
}

public sealed class ManualBookingRoomTypeOption
{
    public int RoomTypeId { get; set; }
    public string Name { get; set; } = string.Empty;
    public InventoryMode InventoryMode { get; set; }
    public int AvailableCount { get; set; }
    public int? BaseCapacity { get; set; }
    public int? MaxExtraGuests { get; set; }
    public ReservationBookingModeFilter BookingMode { get; set; }
    public IReadOnlyList<AvailableRoomResponse> Rooms { get; set; } = [];
    public ManualRoomOptionEligibility Eligibility { get; set; } = new("Undetermined", ["MissingGuestCriteria"]);
}

// Feasibility only: Exceptional never grants or records an occupancy override.
public sealed record ManualRoomOptionEligibility(string Status, IReadOnlyList<string> Reasons);

public sealed class ManualBookingEligibilityQuery
{
    [Range(1, 100)]
    public int? Adults { get; set; }
    [Range(0, 100)]
    public int Children { get; set; }
    [Range(1, 100)]
    public int? RequestedRoomCount { get; set; }
    public List<int> ChildAges { get; set; } = [];
    public List<int> RoomIds { get; set; } = [];
    public List<ManualRoomTypeSelection> RoomTypeSelections { get; set; } = [];
}

public enum ManualBookingExclusionReason { NoAvailability, MissingNightlyPricing, NoEligibleNamedRooms, GuestCapacityExceeded }

public sealed record ManualBookingExcludedOption(int RoomTypeId, string Name,
    ManualBookingExclusionReason Reason, IReadOnlyList<DateOnly> MissingDates);

public sealed class ManualRoomTypeSelection
{
    [Range(1, int.MaxValue)]
    public int RoomTypeId { get; set; }
    [Range(1, 100)]
    public int Quantity { get; set; }
}

public class PagedResult<T>
{
    public IReadOnlyList<T> Items { get; set; } = [];
    public int TotalCount { get; set; }
    public int Page { get; set; }
    public int PageSize { get; set; }
    public int TotalPages { get; set; }
}

public class ReservationCreateRequest : IValidatableObject
{
    [MaxLength(200)]
    public string? IdempotencyKey { get; set; }
    public IReadOnlyList<ManualNegotiatedPriceRequest> NegotiatedPrices { get; set; } = [];
    public IReadOnlyList<ExplicitRoomGuestAllocation>? UnitGuestAllocations { get; set; }
    [MaxLength(64)]
    public string? OccupancyReviewHash { get; set; }
    [Range(1, int.MaxValue)]
    public int? CancellationPolicyId { get; set; }
    [MaxLength(64)]
    public string? CancellationPolicyReviewHash { get; set; }
    public Kooch.Api.Dtos.Payments.ManualOrderSettlementRequest? ReceivedPayment { get; set; }
    public IReadOnlyList<decimal>? ReviewedRoomAmounts { get; set; }

    [EnumDataType(typeof(ReservationStatus))]
    public ReservationStatus? Status { get; set; }

    [Range(1, int.MaxValue)]
    public int PropertyId { get; set; }

    public int RoomTypeId { get; set; }

    [Range(0, int.MaxValue)]
    public int RoomId { get; set; }

    [Range(1, int.MaxValue)]
    public int GuestId { get; set; }

    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }

    [Range(1, 100)]
    public int Adults { get; set; } = 1;

    [Range(0, 100)]
    public int Children { get; set; }

    public IReadOnlyList<int> ChildAges { get; set; } = [];

    [Range(1, 100)]
    public int RoomCount { get; set; } = 1;

    public IReadOnlyList<int> RoomIds { get; set; } = [];

    public IReadOnlyList<ManualRoomTypeSelection> RoomTypeSelections { get; set; } = [];

    public PricingGuestType GuestType { get; set; } = PricingGuestType.Iranian;

    [MaxLength(2000)]
    public string? Notes { get; set; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (CheckOutDate <= CheckInDate)
        {
            yield return new ValidationResult(
                "تاریخ خروج باید بعد از تاریخ ورود باشد.",
                new[] { nameof(CheckInDate), nameof(CheckOutDate) });
        }
    }
}

public sealed class ManualNegotiatedPriceRequest
{
    [Range(0, 99)] public int UnitIndex { get; set; }
    [Range(1, int.MaxValue)] public int RoomTypeId { get; set; }
    public int? RoomId { get; set; }
    public decimal OriginalAmount { get; set; }
    [Required, StringLength(3, MinimumLength = 3)] public string Currency { get; set; } = string.Empty;
    [Range(typeof(decimal), "0.01", "9999999999999999.99")] public decimal FinalAmount { get; set; }
    [Required, MaxLength(100)] public string Reason { get; set; } = string.Empty;
    public bool Confirmed { get; set; }
}

public class ReservationUpdateRequest : IValidatableObject
{
    [MaxLength(2000)]
    public string? Notes { get; set; }

    // Reject obsolete mutation payloads rather than silently accepting financial or stay edits.
    [JsonExtensionData]
    public Dictionary<string, System.Text.Json.JsonElement>? AdditionalFields { get; set; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (AdditionalFields is { Count: > 0 })
            yield return new ValidationResult(
                "ویرایش رزرو فقط برای یادداشت مجاز است؛ سایر اطلاعات قابل تغییر نیست.",
                AdditionalFields.Keys);
    }
}

public class ReservationStatusUpdateRequest
{
    public ReservationStatus Status { get; set; }

    [MaxLength(1000)]
    public string? Notes { get; set; }
}

public class ReservationCancellationRequest : IValidatableObject
{
    [Required]
    [EnumDataType(typeof(ReservationCancellationReason))]
    public ReservationCancellationReason? Reason { get; set; }

    [MaxLength(2000)]
    public string? Explanation { get; set; }

    [MaxLength(200)]
    public string? IdempotencyKey { get; set; }

    public ReservationCancellationFinancialRequest? FinancialResolution { get; set; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (string.IsNullOrWhiteSpace(Explanation))
        {
            yield return new ValidationResult(
                "Cancellation explanation is required.",
                [nameof(Explanation)]);
        }
    }
}

public sealed class ReservationCancellationFinancialRequest
{
    public CancellationFinancialResolutionMode Mode { get; set; }
    public decimal? GuestRefundAmount { get; set; }
    public decimal? FinalPropertyShare { get; set; }
    public decimal? FinalKoochShare { get; set; }
    public decimal? ForfeitedAmount { get; set; }
    public IReadOnlyList<Kooch.Api.Services.CancellationSourceDecision>? SourceDispositions { get; set; }
    [MaxLength(2000)]
    public string? Note { get; set; }
}

public sealed class ReservationCancellationOutcomeResponse
{
    public bool PaidCancellation { get; set; }
    public CancellationFinancialResolutionMode? FinancialMode { get; set; }
    public decimal? GrossPaidAmount { get; set; }
    public decimal? GuestRefundAmount { get; set; }
    public decimal? FinalPropertyShare { get; set; }
    public decimal? FinalKoochShare { get; set; }
    public bool RefundPending { get; set; }
    public bool AlreadyHandledByLegacyRefundV1 { get; set; }
    public bool IdempotentReplay { get; set; }
}

public sealed class ReservationCancellationFinancialStateResponse
{
    public CancellationFundingResponse? Funding { get; set; }
    public decimal GuestWalletRestoreAmount { get; set; }
    public decimal ForfeitedAmount { get; set; }
    public decimal CashRefundExecutedAmount { get; set; }
    public decimal CashRefundPendingAmount { get; set; }
    public bool PaidCancellation { get; set; }
    public decimal? GrossPaidAmount { get; set; }
    public string? Currency { get; set; }
    public CancellationFinancialResolutionMode? Mode { get; set; }
    public decimal? GuestRefundAmount { get; set; }
    public decimal? FinalPropertyShare { get; set; }
    public decimal? FinalKoochShare { get; set; }
    public bool RefundPending { get; set; }
    public bool AlreadyHandledByLegacyRefundV1 { get; set; }
}

public sealed record CancellationFundingResponse(decimal ExternalAmount, decimal WalletAmount,
    decimal WithdrawableWalletAmount, decimal NonWithdrawableWalletAmount,
    IReadOnlyList<CancellationFundingSourceResponse> Sources);

public sealed record CancellationFundingSourceResponse(string SourceToken, string SourceType,
    decimal FundedAmount, bool Withdrawable, DateTime? ExpiresAtUtc, bool Expired,
    decimal MaxCashRefundAmount, decimal MaxWalletRestoreAmount, decimal RemainingDispositionAmount,
    string? Reference, string? Reason, string? PaymentStatus, string? PaymentMethod,
    decimal CashRefundAmount, decimal WalletRestoreAmount, decimal NotReturnedAmount,
    decimal CashRefundExecutedAmount);

public class ReservationPriceAdjustmentRequest : IValidatableObject
{
    [Range(typeof(decimal), "-9999999999999999.99", "9999999999999999.99")]
    public decimal Amount { get; set; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Amount == 0)
        {
            yield return new ValidationResult(
                "Manual adjustment must be positive or negative.",
                [nameof(Amount)]);
        }
    }
}

public class ReservationPaymentLinkResponse
{
    public int ReservationId { get; set; }
    public string ReservationNumber { get; set; } = string.Empty;
    public string PaymentLink { get; set; } = string.Empty;
    public string? DevPaymentLink { get; set; }
    [JsonConverter(typeof(UtcDateTimeJsonConverter))]
    public DateTime ExpiresAtUtc { get; set; }
}

public class ReservationPricePreviewRequest : IValidatableObject
{
    public IReadOnlyList<ManualOccupancyGroupSelection>? OccupancyGroups { get; set; }
    public bool EvaluateOccupancyOnly { get; set; }
    public bool ForManualCreation { get; set; }
    public IReadOnlyList<ExplicitRoomGuestAllocation>? UnitGuestAllocations { get; set; }
    public IReadOnlyList<int> RoomIds { get; set; } = [];
    public IReadOnlyList<ManualRoomTypeSelection> RoomTypeSelections { get; set; } = [];
    [Range(1, int.MaxValue)]
    public int PropertyId { get; set; }

    [Range(1, int.MaxValue)]
    public int RoomTypeId { get; set; }

    public int? RatePlanId { get; set; }

    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }

    [Range(1, 100)]
    public int Adults { get; set; } = 1;

    [Range(0, 100)]
    public int Children { get; set; }

    public IReadOnlyList<int> ChildAges { get; set; } = [];

    [Range(1, 100)]
    public int RoomCount { get; set; } = 1;

    public PricingGuestType GuestType { get; set; } = PricingGuestType.Iranian;

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (CheckOutDate <= CheckInDate)
        {
            yield return new ValidationResult(
                "تاریخ خروج باید بعد از تاریخ ورود باشد.",
                new[] { nameof(CheckInDate), nameof(CheckOutDate) });
        }
    }
}

public class ReservationPricePreviewResponse
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ManualOccupancyEvaluation? OccupancyEvaluation { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? OccupancyReviewHash { get; set; }
    // Only the Admin manual multi-room preview populates this, in allocation order.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<ManualRoomPricePreview>? RoomPrices { get; set; }
    public int PropertyId { get; set; }
    public int RoomTypeId { get; set; }
    public PricingGuestType GuestType { get; set; } = PricingGuestType.Iranian;
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public int NightsCount { get; set; }
    public int Adults { get; set; }
    public int Children { get; set; }
    public int RoomCount { get; set; }
    public decimal BaseAmount { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal ExtraGuestAmount { get; set; }
    // Included in ExtraGuestAmount, not an additional amount to add to the total.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? ExceptionalGuestAmount { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<ExceptionalPricingWarning>? PricingWarnings { get; set; }
    public decimal ChildAmount { get; set; }
    public decimal ServiceFeeAmount { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal FinalAmount { get; set; }
    public decimal BasePrice => BaseAmount;
    public decimal ChildCharge => ChildAmount;
    public decimal ExtraGuestCharge => ExtraGuestAmount;
    public decimal PromotionDiscount => DiscountAmount;
    public decimal TotalPrice => FinalAmount;
    public string Currency { get; set; } = "IRR";
    public IReadOnlyList<ReservationNightPriceSnapshot> Nights { get; set; } = [];
}

public sealed record ManualRoomPricePreview(int Adults, int Children, decimal FinalAmount, string Currency)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? ExceptionalGuestAmount { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<ExceptionalPricingWarning>? PricingWarnings { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? OccupancyMode { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ReferencePricing { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? ActualAdults { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<int>? ActualChildAges { get; init; }
}

public sealed record ExceptionalPricingWarning(string Code, int RoomTypeId, IReadOnlyList<DateOnly> Dates,
    int? SelectedRoomIndex = null);

public class ReservationNightPriceSnapshot
{
    public DateOnly Date { get; set; }
    public decimal BasePrice { get; set; }
    public decimal ExtraGuestAmount { get; set; }
    // Subset of ExtraGuestAmount.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public decimal? ExceptionalGuestAmount { get; set; }
    public decimal ChildAmount { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal FinalAmount { get; set; }
}

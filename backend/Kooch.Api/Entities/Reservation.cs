namespace Kooch.Api.Entities;

public class Reservation : BaseEntity
{
    public string? ReservationNumber { get; set; }
    public int? BookingSessionId { get; set; }
    public int ClientId { get; set; }
    public int? GuestId { get; set; }
    // 1 = self, 2 = other; null identifies historical rows without a captured snapshot.
    public byte? TravelerSnapshotKind { get; set; }
    public string? TravelerFirstNameSnapshot { get; set; }
    public string? TravelerLastNameSnapshot { get; set; }
    public string? TravelerMobileSnapshot { get; set; }
    public string? TravelerEmailSnapshot { get; set; }
    public string? TravelerNationalCodeSnapshot { get; set; }
    public DateTime? TravelerSnapshotCapturedAtUtc { get; set; }
    public int PropertyId { get; set; }
    public int RoomTypeId { get; set; }
    public int? RoomId { get; set; }
    public int? RatePlanId { get; set; }
    public string? RatePlanNameSnapshot { get; set; }
    public string? MealPlanNameSnapshot { get; set; }
    public string? MealPlanSlugSnapshot { get; set; }
    public PriceModifierType? RatePlanPriceModifierTypeSnapshot { get; set; }
    public decimal? RatePlanPriceModifierValueSnapshot { get; set; }
    public string? CancellationPolicyNameSnapshot { get; set; }
    public string? CancellationPolicyDescriptionSnapshot { get; set; }
    public int? CancellationFreeDaysSnapshot { get; set; }
    public decimal? CancellationPenaltyPercentageSnapshot { get; set; }
    public DateTime? CancellationPolicyCapturedAtUtc { get; set; }
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public int AdultCount { get; set; }
    public string? OccupancyOverrideSnapshotJson { get; set; }
    public int ChildCount { get; set; }
    public decimal TotalPrice { get; set; }
    public decimal BaseAmount { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal ExtraGuestAmount { get; set; }
    public decimal ServiceFeeAmount { get; set; }
    public decimal ManualAdjustment { get; set; }
    public decimal FinalAmount { get; set; }
    public string Currency { get; set; } = "IRR";
    // Immutable display title captured from pricing.currencyLabel, independent of the financial code.
    public string? CurrencyLabel { get; set; }
    public CommissionType CommissionType { get; set; } = CommissionType.Direct;
    public ReservationStatus Status { get; set; }
    public ReservationSource Source { get; set; }
    public string? GuestNote { get; set; }
    public DateTime? HoldUntilUtc { get; set; }
    public DateTime? ApprovedAtUtc { get; set; }
    public int? ApprovedByUserId { get; set; }
    public DateTime? ApprovalExpiresAtUtc { get; set; }
    public DateTime? PaymentExpiresAtUtc { get; set; }
    public DateTime? PaidAtUtc { get; set; }
    public DateTime? ConfirmedAtUtc { get; set; }
    public DateTime? CancelledAtUtc { get; set; }
    public int? CancelledByUserId { get; set; }
    public ReservationCancellationReason? CancellationReason { get; set; }
    public string? CancellationNote { get; set; }
    public string? CancellationIdempotencyKey { get; set; }
    public string? CancellationRequestFingerprint { get; set; }
    public DateTime? ExpiredAtUtc { get; set; }
    public int? ChangedByUserId { get; set; }
    public DateTime? ChangedAtUtc { get; set; }
    public byte[] RowVersion { get; set; } = [];

    public BookingSession? BookingSession { get; set; }
    public User Client { get; set; } = null!;
    public User? ApprovedByUser { get; set; }
    public User? CancelledByUser { get; set; }
    public Guest? Guest { get; set; }
    public Property Property { get; set; } = null!;
    public RoomType RoomType { get; set; } = null!;
    public Room? Room { get; set; }
    public RatePlan? RatePlan { get; set; }
    public ICollection<Payment> Payments { get; set; } = [];
    public ICollection<PaymentItem> PaymentItems { get; set; } = [];
    public ICollection<ReservationPaymentLinkToken> PaymentLinkTokens { get; set; } = [];
    public ICollection<Review> Reviews { get; set; } = [];
    public ICollection<NotificationLog> NotificationLogs { get; set; } = [];
    public ICollection<ReservationActivity> Activities { get; set; } = [];
}

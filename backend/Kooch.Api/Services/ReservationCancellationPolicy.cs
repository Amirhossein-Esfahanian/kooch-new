using System.Security.Cryptography;
using System.Text.Json;
using Kooch.Api.Dtos.Reservations;
using Kooch.Api.Entities;

namespace Kooch.Api.Services;

internal static class ReservationCancellationPolicy
{
    internal const string ChangedMessage = "شرایط لغو تغییر کرده است؛ شرایط به‌روز را بررسی و دوباره ثبت کنید.";
    internal static void ValidateParameters(int? freeDays, decimal? penaltyPercentage)
    {
        if (freeDays is < 0)
            throw new ArgumentException("تعداد روزهای لغو رایگان نباید منفی باشد.");
        if (penaltyPercentage is < 0 or > 100 ||
            penaltyPercentage.HasValue && decimal.Round(penaltyPercentage.Value, 2) != penaltyPercentage.Value)
            throw new ArgumentException("درصد جریمه باید بین ۰ تا ۱۰۰ و دارای حداکثر دو رقم اعشار باشد.");
    }

    internal static void ValidateSelection(CancellationPolicySelectionMode? selection, int? policyId)
    {
        if (selection.HasValue && (!Enum.IsDefined(selection.Value) ||
            selection == CancellationPolicySelectionMode.Inherit && policyId.HasValue ||
            selection == CancellationPolicySelectionMode.ExplicitPolicy && policyId is not > 0))
            throw new ArgumentException("انتخاب سیاست لغو معتبر نیست؛ ارث‌بری بدون شناسه و انتخاب صریح با شناسهٔ سیاست انجام می‌شود.");
    }
    internal static CancellationPolicyTerms? Terms(CancellationPolicy? policy) => policy is null ? null :
        new(policy.Name, policy.Description, policy.FreeCancellationDays, policy.PenaltyPercentage);
    internal static string Hash(CancellationPolicy? policy) => Convert.ToHexString(
        SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(Terms(policy))));
    internal static void ValidateReview(CancellationPolicy? policy, string? reviewedHash)
    {
        // Older no-policy callers remain valid; an actual policy always requires review.
        if ((policy is not null || reviewedHash is not null) && reviewedHash != Hash(policy))
            throw new InvalidOperationException(ChangedMessage);
    }
    internal static void Capture(Reservation reservation, CancellationPolicy? policy, DateTime atUtc)
    {
        if (reservation.CancellationPolicyCapturedAtUtc.HasValue)
            throw new InvalidOperationException("Cancellation policy snapshot has already been captured.");
        reservation.CancellationPolicyNameSnapshot = policy?.Name;
        reservation.CancellationPolicyDescriptionSnapshot = policy?.Description;
        reservation.CancellationFreeDaysSnapshot = policy?.FreeCancellationDays;
        reservation.CancellationPenaltyPercentageSnapshot = policy?.PenaltyPercentage;
        reservation.CancellationPolicyCapturedAtUtc = atUtc;
    }
    internal static CancellationPolicySnapshotResponse Read(Reservation reservation) => new(
        reservation.CancellationPolicyCapturedAtUtc,
        reservation.CancellationPolicyCapturedAtUtc.HasValue && reservation.CancellationPolicyNameSnapshot is { } name
            ? new(name, reservation.CancellationPolicyDescriptionSnapshot ?? string.Empty,
                reservation.CancellationFreeDaysSnapshot, reservation.CancellationPenaltyPercentageSnapshot) : null);
}

namespace Kooch.Api.Dtos.Reservations;

public sealed record CancellationPolicyTerms(string Name, string Description, int? FreeCancellationDays, decimal? PenaltyPercentage);
public sealed record CancellationPolicySnapshotResponse(
    [property: System.Text.Json.Serialization.JsonConverter(typeof(Kooch.Api.Serialization.UtcDateTimeJsonConverter))]
    DateTime? CapturedAtUtc, CancellationPolicyTerms? Policy);
public sealed record CancellationPolicyOption(int Id, CancellationPolicyTerms Policy, string ReviewHash);

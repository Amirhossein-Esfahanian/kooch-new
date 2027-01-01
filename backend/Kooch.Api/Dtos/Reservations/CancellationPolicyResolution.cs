namespace Kooch.Api.Dtos.Reservations;

public enum CancellationPolicySource { RatePlan, Property, Global }
public enum CancellationPolicyResolutionStatus { Resolved, Unconfigured, LegacyNoPolicy }

// Selection metadata only: a resolved policy is not a cancellation estimate or permission to refund.
public sealed record CancellationPolicyResolution(
    CancellationPolicyResolutionStatus Status, CancellationPolicySource? Source,
    int? PolicyId, CancellationPolicyTerms? Policy);

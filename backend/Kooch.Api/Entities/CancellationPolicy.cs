namespace Kooch.Api.Entities;

public class CancellationPolicy : BaseEntity
{
    // Null is a global policy; existing property-owned policies retain their scope.
    public int? PropertyId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public int? FreeCancellationDays { get; set; }
    public decimal? PenaltyPercentage { get; set; }

    public Property? Property { get; set; }
    public ICollection<RatePlan> RatePlans { get; set; } = [];
}

public enum CancellationPolicySelectionMode { Inherit = 1, ExplicitPolicy = 2 }

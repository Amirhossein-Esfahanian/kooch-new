using System.ComponentModel.DataAnnotations;

namespace Kooch.Api.Dtos.Admin;

public sealed class AdminPropertyLookupQuery : IValidatableObject
{
    [Required]
    [StringLength(200, MinimumLength = 3)]
    public string Search { get; set; } = string.Empty;

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Search?.Trim().Length is not (>= 3 and <= 200))
            yield return new ValidationResult("عبارت جست‌وجو باید بین ۳ تا ۲۰۰ کاراکتر باشد.", [nameof(Search)]);
    }
}

public sealed record AdminPropertyLookupItemResponse(int Id, string Name, string City);

public sealed class AdminPropertySearchQuery
{
    [MaxLength(200)]
    public string? Search { get; set; }

    [Range(1, int.MaxValue)]
    public int Page { get; set; } = 1;

    [Range(1, 25)]
    public int PageSize { get; set; } = 10;
}

public sealed class AdminPropertySearchItemResponse
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? EnglishName { get; set; }
    public string City { get; set; } = string.Empty;
    public string OwnerName { get; set; } = string.Empty;
    public string OwnerEmail { get; set; } = string.Empty;
}

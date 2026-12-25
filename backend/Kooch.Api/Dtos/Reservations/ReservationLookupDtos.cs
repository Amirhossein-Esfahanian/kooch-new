using System.ComponentModel.DataAnnotations;
using Kooch.Api.Entities;

namespace Kooch.Api.Dtos.Reservations;

public sealed class ReservationLookupQuery : IValidatableObject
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

public sealed record ReservationLookupItemResponse(
    int ReservationId, string ReservationNumber, int PropertyId, string PropertyName,
    DateOnly CheckInDate, DateOnly CheckOutDate, ReservationStatus Status);

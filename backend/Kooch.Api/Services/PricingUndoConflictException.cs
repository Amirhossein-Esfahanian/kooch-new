using Kooch.Api.Dtos.Pricing;

namespace Kooch.Api.Services;

public sealed class PricingUndoConflictException(PricingUndoPreview preview, bool stale = false)
    : InvalidOperationException(stale ? "اطلاعات بازگردانی قیمت تغییر کرده است؛ پیش‌نمایش را دوباره بررسی کنید."
        : "بازگردانی قیمت ایمن نیست؛ هیچ تغییری ثبت نشد.")
{
    public string Code => stale ? "PricingUndoReviewChanged" : "PricingUndoConflict";
    public PricingUndoPreview Preview { get; } = preview;
}

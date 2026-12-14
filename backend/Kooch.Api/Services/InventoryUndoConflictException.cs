using Kooch.Api.Dtos.Availability;

namespace Kooch.Api.Services;

public sealed class InventoryUndoConflictException(InventoryUndoPreview preview, bool stale = false)
    : InvalidOperationException(stale ? "اطلاعات بازگردانی تغییر کرده است؛ پیش‌نمایش را دوباره بررسی کنید."
        : "بازگردانی این عملیات ایمن نیست؛ هیچ تغییری ثبت نشد.")
{
    public string Code => stale ? "InventoryUndoReviewChanged" : "InventoryUndoConflict";
    public InventoryUndoPreview Preview { get; } = preview;
}

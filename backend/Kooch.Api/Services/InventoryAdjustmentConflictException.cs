using Kooch.Api.Dtos.Availability;

namespace Kooch.Api.Services;

public sealed class InventoryAdjustmentConflictException(InventoryAdjustmentPreview preview, bool stale = false)
    : ArgumentException(stale
        ? "پیشنهاد موجودی تغییر کرده است؛ مقادیر جدید را بررسی و دوباره تأیید کنید."
        : "موجودی درخواستی برای برخی روزها قابل اعمال نیست؛ پیشنهاد تعدیل را بررسی و صریحاً تأیید کنید.")
{
    public InventoryAdjustmentPreview Preview { get; } = preview;
    public bool IsStale { get; } = stale;
    public string Code => IsStale ? "InventoryAdjustmentChanged" : "InventoryCapacityConflict";
}

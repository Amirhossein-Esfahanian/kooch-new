using Kooch.Api.Dtos.Properties;

namespace Kooch.Api.Services;

public sealed class RoomPhysicalCapacityConflictException(RoomPhysicalCapacityPreview preview, bool stale = false)
    : ArgumentException(!preview.CanApply ? "تعداد واحد فیزیکی نمی‌تواند کمتر از تعهدات فعال یا محافظت‌شده باشد."
        : stale ? "موجودی تغییر کرده است؛ پیشنهاد جدید را بررسی و دوباره تأیید کنید."
        : "کاهش تعداد واحد فیزیکی نیازمند تأیید تعدیل موجودی روزهای آینده است.")
{
    public RoomPhysicalCapacityPreview Preview { get; } = preview;
    public bool IsStale { get; } = stale;
    public string Code => !Preview.CanApply ? "PhysicalCapacityClaimsConflict"
        : IsStale ? "PhysicalCapacityAdjustmentChanged" : "PhysicalCapacityAdjustmentRequired";
}

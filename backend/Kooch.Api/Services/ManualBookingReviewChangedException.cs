namespace Kooch.Api.Services;

public sealed class ManualBookingReviewChangedException(bool occupancy = false)
    : InvalidOperationException(occupancy
        ? "تخصیص مهمانان، شرایط استثنای ظرفیت یا قیمت مرجع تغییر کرده است؛ پیش‌نمایش را دوباره دریافت و بررسی کنید."
        : "قیمت یا ارز سفارش تغییر کرده است؛ پیش‌نمایش را دوباره دریافت و بررسی کنید.");

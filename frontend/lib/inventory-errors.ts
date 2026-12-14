import { ApiRequestError } from "@/lib/owner-api";
import { getCalendarDateParts, type CalendarType } from "@/lib/date-utils";

/** Localize only structured inventory errors; ISO payloads and unrelated error text stay untouched. */
export function formatInventoryError(error: unknown, calendar: CalendarType = "jalali") {
  const fallback = error instanceof Error ? error.message : "ذخیره تغییرات انجام نشد.";
  if (!(error instanceof ApiRequestError) || !error.body || typeof error.body !== "object") return fallback;
  const body = error.body as { code?: string; inventory?: { date?: string; roomTypeName?: string; physicalCapacity?: number } };
  const inventory = body.inventory;
  if (!inventory?.date || !/^\d{4}-\d{2}-\d{2}$/.test(inventory.date)) return fallback;
  const date = getCalendarDateParts(inventory.date, calendar).date;
  const context = `اتاق ${inventory.roomTypeName ?? ""} در تاریخ ${date}`;
  const physical = inventory.physicalCapacity?.toLocaleString("fa-IR") ?? "—";
  switch (body.code) {
    case "InventoryInconsistentState": return `موجودی فعلی ${context} با ظرفیت یا رزروهای فعال سازگار نیست؛ بررسی دستی لازم است.`;
    case "InventoryRequestedAbovePhysical": return `موجودی درخواستی نمی‌تواند بیشتر از ظرفیت فیزیکی ${physical} باشد. (${context})`;
    case "InventoryConfiguredAbovePhysical": return `ظرفیت انتخاب‌شده نمی‌تواند بیشتر از ${physical} باشد. (${context})`;
    case "InventoryBelowClaims": return `ظرفیت تنظیم‌شدهٔ ${context} نمی‌تواند کمتر از ظرفیت رزروهای فعال یا محافظت‌شده باشد.`;
    default: return fallback;
  }
}

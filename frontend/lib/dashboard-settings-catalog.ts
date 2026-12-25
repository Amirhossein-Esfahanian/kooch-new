import type { PermissionGroup, PropertyResponse, RoomTypeResponse } from "@/lib/owner-api";

type SettingLocation =
  | { component: "PropertyWizard"; step: 0 | 1 | 7 | 8; fields: readonly (keyof PropertyResponse)[] }
  | { component: "RoomManagement"; step: 0 | 1; fields: readonly (keyof RoomTypeResponse)[] }
  | { component: "OwnerPricingGrid"; dialogState: "guestPricingRulesOpen"; fields: readonly (keyof PropertyResponse)[] }
  | { component: "CalendarSelectionEditor"; tab: "inventory"; fields: readonly ["remainingCapacity"] }
  | { component: "AdminReservationSettingsPage"; fields: readonly string[]; controlIds?: readonly string[] };

type SettingDefinition = {
  key: string;
  title: string;
  aliases: readonly string[];
  keywords: readonly string[];
  kind: "setting" | "information";
  scope: "workspace" | "property" | "room";
  parent: "property" | "rooms" | "pricing" | "inventory" | "reservation-settings";
  permission?: { group: PermissionGroup; platformPermission: string; action?: "view" | "edit" };
  location: SettingLocation;
};

const propertyPermission = { group: "Properties", platformPermission: "ManageProperties" } as const;
const roomsPermission = { group: "Rooms", platformPermission: "ManageRooms" } as const;
const definitions = [
  { key: "child-rate", title: "نرخ کودک", aliases: ["قیمت کودک", "تعرفه کودک", "هزینه کودک"], keywords: ["کودکان", "قیمت‌گذاری کودک"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 8, fields: ["childPrice"] } },
  { key: "extra-guest-rate", title: "نرخ نفر اضافه", aliases: ["قیمت نفر اضافه", "تعرفه مهمان اضافه", "هزینه نفر اضافی"], keywords: ["تخت اضافه", "بزرگسال اضافه", "نفر اضافه"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 8, fields: ["extraGuestPrice"] } },
  { key: "free-child-rules", title: "قوانین کودک رایگان اقامتگاه", aliases: ["سن کودک رایگان", "تعداد کودک رایگان"], keywords: ["حداکثر کودک", "رایگان", "کودک"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 8, fields: ["freeChildAgeLimit", "maxFreeChildren"] } },
  { key: "foreign-guest-pricing", title: "قیمت مهمان خارجی متفاوت است", aliases: ["قیمت خارجی", "تفکیک قیمت ایرانی و خارجی"], keywords: ["مهمان خارجی", "قیمت‌گذاری خارجی"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 8, fields: ["hasSeparateForeignPricing"] } },
  { key: "guest-pricing-rules", title: "قوانین قیمت مهمانان", aliases: ["قواعد قیمت مهمان", "نمایش تعرفه مهمانان"], keywords: ["نرخ کودک", "نرخ نفر اضافه", "قوانین قیمت‌گذاری"],
    kind: "information", scope: "property", parent: "pricing", permission: { group: "Pricing", platformPermission: "ManagePricing", action: "edit" },
    location: { component: "OwnerPricingGrid", dialogState: "guestPricingRulesOpen", fields: ["childPrice", "extraGuestPrice"] } },
  { key: "payment-deadline", title: "مهلت پرداخت", aliases: ["زمان پرداخت", "مدت پرداخت", "فرصت پرداخت"], keywords: ["پرداخت رزرو", "دقیقه", "مهلت"],
    kind: "setting", scope: "workspace", parent: "reservation-settings",
    location: { component: "AdminReservationSettingsPage", fields: ["paymentWindowMinutes"], controlIds: ["reservation-payment-window"] } },
  { key: "owner-approval-deadline", title: "مهلت تأیید مالک", aliases: ["زمان تایید مالک", "فرصت تأیید اقامتگاه"], keywords: ["رزرو استعلامی", "تایید رزرو", "مهلت"],
    kind: "setting", scope: "workspace", parent: "reservation-settings",
    location: { component: "AdminReservationSettingsPage", fields: ["ownerApprovalWindowMinutes"], controlIds: ["reservation-owner-approval-window"] } },
  { key: "approval-reminder", title: "فاصله یادآوری تأیید مالک", aliases: ["یادآوری تایید رزرو", "زمان یادآوری مالک"], keywords: ["اعلان", "رزرو استعلامی", "دقیقه"],
    kind: "setting", scope: "workspace", parent: "reservation-settings",
    location: { component: "AdminReservationSettingsPage", fields: ["ownerApprovalReminderIntervalMinutes"], controlIds: ["reservation-owner-approval-reminder"] } },
  { key: "default-child-pricing", title: "قوانین قیمت‌گذاری کودک", aliases: ["تنظیمات کودک سامانه", "درصد کودک نیم‌بها", "سن کودک نیم بها"], keywords: ["پیش‌فرض کودک", "نیم‌بها", "کودک رایگان"],
    kind: "setting", scope: "workspace", parent: "reservation-settings",
    location: { component: "AdminReservationSettingsPage", fields: ["freeChildMaxAge", "halfPriceChildMinAge", "halfPriceChildMaxAge", "halfPriceChildRate"] } },
  { key: "booking-rules", title: "قوانین و زمان‌های رزرو اقامتگاه", aliases: ["تنظیمات رزرو اقامتگاه", "قوانین رزرو", "رزرو امشب"], keywords: ["رزرو شب جاری", "مهلت رزرو قطعی", "مهلت نهایی رزرو", "ساعات پذیرش"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 7, fields: ["regularReceptionFrom", "regularReceptionUntil", "sameNightInstantBookingTime", "sameNightInstantBookingDayOffset", "sameNightFinalBookingTime", "sameNightFinalBookingDayOffset"] } },
  { key: "check-in-out", title: "ساعت ورود و خروج", aliases: ["ساعت تحویل اتاق", "زمان ورود", "زمان خروج"], keywords: ["چک این", "چک اوت", "پذیرش"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 7, fields: ["checkInTime", "checkOutTime"] } },
  { key: "physical-capacity", title: "تعداد واحد فیزیکی", aliases: ["تعداد اتاق فیزیکی", "سقف موجودی اتاق"], keywords: ["ظرفیت فیزیکی", "تعداد واحد", "اتاق"],
    kind: "setting", scope: "room", parent: "rooms", permission: roomsPermission,
    location: { component: "RoomManagement", step: 0, fields: ["totalInventory"] } },
  { key: "adult-capacity", title: "ظرفیت بزرگسال اتاق", aliases: ["ظرفیت پایه اتاق", "تعداد بزرگسال اتاق"], keywords: ["ظرفیت", "بزرگسال"],
    kind: "setting", scope: "room", parent: "rooms", permission: roomsPermission,
    location: { component: "RoomManagement", step: 0, fields: ["maxAdults"] } },
  { key: "child-capacity", title: "ظرفیت کودک اتاق", aliases: ["تعداد کودک اتاق", "ظرفیت مستقل کودک"], keywords: ["ظرفیت", "کودک"],
    kind: "setting", scope: "room", parent: "rooms", permission: roomsPermission,
    location: { component: "RoomManagement", step: 0, fields: ["maxChildren"] } },
  { key: "room-extra-guests", title: "ظرفیت نفر اضافه اتاق", aliases: ["اجازه نفر اضافه", "حداکثر نفر اضافه اتاق"], keywords: ["نفر اضافه", "ظرفیت", "سیاست اتاق"],
    kind: "setting", scope: "room", parent: "rooms", permission: roomsPermission,
    location: { component: "RoomManagement", step: 1, fields: ["allowExtraGuest", "maxExtraGuests"] } },
  { key: "sellable-capacity", title: "ظرفیت قابل فروش", aliases: ["موجودی قابل فروش", "ظرفیت باقی‌مانده", "موجودی باقی مانده"], keywords: ["تقویم ظرفیت", "باز کردن فروش", "موجودی روزانه"],
    kind: "setting", scope: "property", parent: "inventory", permission: { group: "Inventory", platformPermission: "ManageAvailability" },
    location: { component: "CalendarSelectionEditor", tab: "inventory", fields: ["remainingCapacity"] } },
  { key: "property-configuration", title: "اطلاعات پایه اقامتگاه", aliases: ["تنظیمات اقامتگاه", "پیکربندی اقامتگاه", "نام اقامتگاه"], keywords: ["ویرایش اقامتگاه", "مشخصات اقامتگاه"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 0, fields: ["name", "englishName", "type"] } },
  { key: "property-location", title: "موقعیت اقامتگاه", aliases: ["آدرس اقامتگاه", "نشانی اقامتگاه", "نقشه اقامتگاه"], keywords: ["مختصات", "موقعیت مکانی"],
    kind: "setting", scope: "property", parent: "property", permission: propertyPermission,
    location: { component: "PropertyWizard", step: 1, fields: ["address", "latitude", "longitude"] } },
] as const satisfies readonly SettingDefinition[];

export type DashboardSettingId = `${"admin" | "owner"}.${typeof definitions[number]["key"]}`;

export type DashboardSettingTarget = SettingDefinition & {
  id: DashboardSettingId;
  workspace: "admin" | "owner";
  parentDestination: string;
  /** Source identifiers are not necessarily DOM IDs or supported URL parameters. */
  requiresDeepLink: boolean;
};

export const dashboardSettingsCatalog: readonly DashboardSettingTarget[] = definitions.flatMap(definition => {
  const workspaces = definition.scope === "workspace" ? ["admin"] as const : ["admin", "owner"] as const;
  return workspaces.map(workspace => ({
    ...definition,
    id: `${workspace}.${definition.key}` as DashboardSettingId,
    workspace,
    parentDestination: definition.parent === "reservation-settings" ? "/admin/reservation-settings"
      : workspace === "admin" ? "/admin/properties"
      : `/owner/properties/{propertyId}${definition.parent === "property" ? "" : `/${definition.parent}`}`,
    requiresDeepLink: definition.location.component !== "PropertyWizard",
  }));
});

/** Only verified catalog fields can be addressed, never arbitrary selectors or steps. */
export function getPropertyWizardSettingTarget(workspace: "admin" | "owner", id: string, field?: string | null) {
  const target = dashboardSettingsCatalog.find(item => item.id === id && item.workspace === workspace);
  if (!target || target.location.component !== "PropertyWizard") return null;
  const fields = target.location.fields;
  const selectedField = fields.find(item => item === (field ?? fields[0]));
  return selectedField ? { target, step: target.location.step, field: selectedField } : null;
}

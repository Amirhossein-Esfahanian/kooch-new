import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PropertyCompletionResponse,
  PropertyResponse,
  RoomTypeResponse,
} from "@/lib/owner-api";
import { ApiRequestError } from "@/lib/owner-api";

const api = vi.hoisted(() => ({
  request: vi.fn(),
  replaceCommonAreas: vi.fn(),
}));
const access = vi.hoisted(() => ({ propertyId: 17, canView: true, adminPermission: true }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock("@/components/auth/AuthSessionProvider", () => ({
  useAuthSession: () => ({
    authenticated: true,
    loading: false,
    workspaces: ["owner", "admin"],
    platformRole: "AdminAssistant",
    platformPermissions: access.adminPermission ? ["ManageProperties"] : [],
    propertyMemberships: [{ propertyId: access.propertyId, isActive: true, membershipStatus: "Active",
      effectivePermissions: { Properties: { view: access.canView, edit: true } } }],
  }),
}));

vi.mock("@/components/owner/PropertyImageManager", () => ({
  PropertyImageManager: () => (
    <div data-testid="property-image-manager">مدیریت تصاویر</div>
  ),
}));

vi.mock("@/components/property/PropertyLocationPicker", () => ({
  PropertyLocationPicker: ({
    onChange,
    value,
  }: {
    onChange: (value: { latitude: number; longitude: number } | null) => void;
    value: { latitude: number; longitude: number } | null;
  }) => (
    <div
      data-coordinates={value ? JSON.stringify(value) : "null"}
      data-testid="property-location-picker"
    >
      <button
        onClick={() => onChange({ latitude: 35.123456, longitude: 50.654321 })}
        type="button"
      >
        انتخاب موقعیت آزمایشی
      </button>
      <button onClick={() => onChange(null)} type="button">
        پاک کردن موقعیت
      </button>
    </div>
  ),
}));

vi.mock("@/lib/owner-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner-api")>();
  return {
    ...actual,
    apiRequest: api.request,
    listMealPlans: () => api.request("/meal-plans"),
    replacePropertyCommonAreas: api.replaceCommonAreas,
  };
});

import { PropertyWizard } from "@/components/owner/PropertyWizard";
import { PropertyCashbackSettings } from "@/components/admin/PropertyCashbackSettings";
import { PropertyCompletionCard } from "@/components/property/PropertyCompletionCard";

const property: PropertyResponse = {
  id: 17,
  ownerId: 1,
  ownerName: "مالک",
  ownerEmail: "owner@example.com",
  createdAtUtc: "2030-01-01T00:00:00Z",
  destinationId: 1,
  destinationName: "کاشان",
  name: "سرای آزمون",
  englishName: "Test House",
  slug: "test-house",
  description: "معرفی اقامتگاه",
  seoTitle: null,
  seoDescription: null,
  address: "نشانی",
  city: "شیراز",
  country: "Iran",
  latitude: null,
  longitude: null,
  status: "Draft",
  type: "TraditionalHouse",
  inventoryMode: "NamedRooms",
  checkInTime: "14:00",
  checkOutTime: "12:00",
  regularReceptionFrom: null,
  regularReceptionUntil: null,
  sameNightInstantBookingTime: null,
  sameNightInstantBookingDayOffset: null,
  sameNightFinalBookingTime: null,
  sameNightFinalBookingDayOffset: null,
  defaultMealPlanId: null,
  defaultMealPlanName: null,
  defaultMealPlanSlug: null,
  totalAreaM2: null,
  landAreaM2: null,
  floorsCount: 1,
  stairCount: null,
  hasElevator: false,
  isWheelchairAccessible: false,
  hasGroundFloorRoom: false,
  hasAccessibleBathroom: false,
  freeChildAgeLimit: null,
  maxFreeChildren: null,
  childPrice: null,
  extraGuestPrice: null,
  hasSeparateForeignPricing: false,
};

let loadedProperty = property;
let loadedRoomTypes: Array<Pick<RoomTypeResponse, "isActive" | "allowExtraGuest" | "maxExtraGuests">> = [];

const completion = {
  propertyId: 17,
  completionPercentage: 20,
  healthStatus: "NeedsAttention",
  sections: [
    {
      key: "basic",
      label: "اطلاعات پایه",
      status: "Complete",
      missingItems: [],
      actionTarget: "basic",
    },
    {
      key: "descriptions",
      label: "توضیحات اقامتگاه",
      status: "Incomplete",
      missingItems: ["توضیحات اقامتگاه"],
      actionTarget: "descriptions",
    },
    {
      key: "location",
      label: "نشانی و موقعیت",
      status: "Incomplete",
      missingItems: ["کشور", "شهر", "نشانی"],
      actionTarget: "location",
    },
    {
      key: "images",
      label: "تصاویر اقامتگاه",
      status: "Incomplete",
      missingItems: ["حداقل یک تصویر"],
      actionTarget: "images",
    },
    {
      key: "policies",
      label: "زمان‌های اقامت",
      status: "Incomplete",
      missingItems: ["ساعت ورود", "ساعت خروج"],
      actionTarget: "policies",
    },
  ],
  warnings: [],
  completedSections: ["basic"],
  missingSections: ["descriptions", "location", "images", "policies"],
  canActivate: false,
} satisfies PropertyCompletionResponse;

const existingCommonAreas = [
  {
    id: 1,
    propertyId: 17,
    name: "حیاط",
    description: "کنار حوض",
    sortOrder: 1,
  },
  { id: 2, propertyId: 17, name: "بام", description: null, sortOrder: 2 },
];

const amenityCategory = {
  id: 2,
  name: "خدمات پایه",
  slug: "base-services",
  sortOrder: 1,
  icon: "/svgs/amenity-categories/base-services.svg",
  isActive: true,
};

const wifiAmenity = {
  id: 7,
  amenityCategoryId: amenityCategory.id,
  categoryName: amenityCategory.name,
  categorySlug: amenityCategory.slug,
  categorySortOrder: amenityCategory.sortOrder,
  name: "اینترنت بی‌سیم",
  slug: "wifi",
  description: null,
  icon: "/svgs/amenities/wifi.svg",
  scope: "Both" as const,
  sortOrder: 1,
};

const bathroomCategory = {
  id: 3,
  name: "Bathroom",
  slug: "bathroom",
  sortOrder: 2,
  icon: "/uploads/amenity-categories/3/bathroom.svg",
  isActive: true,
};

const showerAmenity = {
  id: 8,
  amenityCategoryId: bathroomCategory.id,
  categoryName: bathroomCategory.name,
  categorySlug: bathroomCategory.slug,
  categorySortOrder: bathroomCategory.sortOrder,
  name: "Shower",
  slug: "shower",
  description: null,
  icon: "/uploads/amenities/8/shower.svg",
  scope: "Both" as const,
  sortOrder: 1,
};

let loadedAmenityCategories = [amenityCategory];
let loadedAmenities = [wifiAmenity];
let loadedPropertyAmenities = [
  {
    amenityId: wifiAmenity.id,
    name: wifiAmenity.name,
    amenityCategoryId: amenityCategory.id,
    categoryName: amenityCategory.name,
  },
];

const propertySettingCatalog = [
  {
    id: 1,
    name: "بافت تاریخی",
    slug: "historic-district",
    sortOrder: 10,
    isActive: true,
  },
  {
    id: 2,
    name: "محدوده بازار",
    slug: "bazaar-area",
    sortOrder: 20,
    isActive: true,
  },
  {
    id: 3,
    name: "بافت روستایی",
    slug: "rural-setting",
    sortOrder: 30,
    isActive: true,
  },
  {
    id: 4,
    name: "بافت کویری",
    slug: "desert-setting",
    sortOrder: 40,
    isActive: true,
  },
  {
    id: 5,
    name: "مرکز شهر",
    slug: "city-center",
    sortOrder: 50,
    isActive: true,
  },
  {
    id: 6,
    name: "منطقه کوهستانی",
    slug: "mountainous-area",
    sortOrder: 60,
    isActive: true,
  },
  {
    id: 7,
    name: "بافت مسکونی",
    slug: "residential-area",
    sortOrder: 70,
    isActive: true,
  },
  {
    id: 8,
    name: "حاشیه شهر",
    slug: "city-outskirts",
    sortOrder: 80,
    isActive: true,
  },
];
const inactiveAssignedPropertySetting = {
  id: 9,
  name: "بافت قدیمی غیرفعال",
  slug: "inactive-historic",
  isActive: false,
};
const inactiveUnassignedPropertySetting = {
  id: 10,
  name: "گزینه غیرفعال انتخاب‌نشده",
  slug: "inactive-unassigned",
  sortOrder: 90,
  isActive: false,
};

let loadedPropertySettings = propertySettingCatalog;
let loadedAssignedPropertySettings: Array<{
  id: number;
  name: string;
  slug: string;
  isActive: boolean;
}> = [];
let propertySettingsPutError: Error | null = null;
let deferStatusUpdate = false;
let resolveStatusUpdate: (() => void) | null = null;
let statusUpdateError: Error | null = null;

describe("PropertyWizard media and common areas", () => {
  async function renderBookingSettings(isAdmin = false, mode: "create" | "edit" = "edit") {
    window.history.replaceState({}, "", "?step=7");
    render(<PropertyWizard isAdmin={isAdmin} mode={mode} propertyId={mode === "edit" ? 17 : undefined} />);
    await screen.findByRole("heading", { name: "قوانین و زمان‌ها" });
  }

  function lastBookingSettingsPayload(isAdmin = false, full = false) {
    const base = isAdmin ? "/admin" : "/owner";
    const path = full ? `${base}/properties/17` : `${base}/properties/17/sections/rules`;
    const call = api.request.mock.calls.findLast(([url, init]) => url === path && init?.method === "PUT");
    return call ? JSON.parse(String(call[1]?.body)) as Record<string, unknown> : null;
  }

  function enableReception(from: string, until: string) {
    fireEvent.click(screen.getByRole("checkbox", { name: "تعیین ساعات معمول پذیرش" }));
    fireEvent.change(screen.getByLabelText("شروع ساعت معمول پذیرش"), { target: { value: from } });
    fireEvent.change(screen.getByLabelText("پایان ساعت معمول پذیرش"), { target: { value: until } });
  }

  function enableDeadline(kind: "instant" | "final", time: string, day: string) {
    const instant = kind === "instant";
    fireEvent.click(screen.getByRole("checkbox", {
      name: instant ? "مهلت رزرو قطعی برای امشب" : "آخرین مهلت ثبت رزرو برای امشب",
    }));
    fireEvent.change(screen.getByLabelText(instant ? "ساعت مهلت رزرو قطعی" : "ساعت آخرین مهلت ثبت رزرو"),
      { target: { value: time } });
    fireEvent.change(screen.getByLabelText(instant ? "روز مهلت رزرو قطعی" : "روز آخرین مهلت ثبت رزرو"),
      { target: { value: day } });
  }

  it.each([false, true])("hydrates unconfigured %s Owner/Admin rules and sends null pairs", async (isAdmin) => {
    await renderBookingSettings(isAdmin);
    expect((screen.getByRole("checkbox", { name: "تعیین ساعات معمول پذیرش" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("checkbox", { name: "مهلت رزرو قطعی برای امشب" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("checkbox", { name: "آخرین مهلت ثبت رزرو برای امشب" }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText("شروع ساعت معمول پذیرش")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastBookingSettingsPayload(isAdmin)).toMatchObject({
      regularReceptionFrom: null, regularReceptionUntil: null,
      sameNightInstantBookingTime: null, sameNightInstantBookingDayOffset: null,
      sameNightFinalBookingTime: null, sameNightFinalBookingDayOffset: null,
    }));
  });

  it.each([["14:00", "23:00"], ["22:00", "06:00"]])(
    "accepts regular reception %s–%s including overnight", async (from, until) => {
      await renderBookingSettings();
      enableReception(from, until);
      expect(screen.getByText(/اگر مهمان خارج از این بازه برسد/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
      await waitFor(() => expect(lastBookingSettingsPayload()).toMatchObject({
        regularReceptionFrom: from, regularReceptionUntil: until,
      }));
    },
  );

  it("rejects incomplete or equal reception times with associated inline errors", async () => {
    await renderBookingSettings();
    fireEvent.click(screen.getByRole("checkbox", { name: "تعیین ساعات معمول پذیرش" }));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(screen.getByLabelText(/شروع ساعت معمول پذیرش/).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText(/پایان ساعت معمول پذیرش/).getAttribute("aria-describedby")).toBe("reception-until-error");
    expect(lastBookingSettingsPayload()).toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: "ذخیره" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/شروع ساعت معمول پذیرش/), { target: { value: "22:00" } });
    fireEvent.change(screen.getByLabelText(/پایان ساعت معمول پذیرش/), { target: { value: "22:00" } });
    expect(screen.getAllByText("ساعت پایان پذیرش باید با ساعت شروع متفاوت باشد.").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(lastBookingSettingsPayload()).toBeNull();
  });

  it("requires time and day for both enabled deadlines", async () => {
    await renderBookingSettings();
    fireEvent.click(screen.getByRole("checkbox", { name: "مهلت رزرو قطعی برای امشب" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "آخرین مهلت ثبت رزرو برای امشب" }));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    for (const label of ["ساعت مهلت رزرو قطعی", "روز مهلت رزرو قطعی", "ساعت آخرین مهلت ثبت رزرو", "روز آخرین مهلت ثبت رزرو"])
      expect(screen.getByLabelText(new RegExp(label)).getAttribute("aria-invalid")).toBe("true");
    expect(lastBookingSettingsPayload()).toBeNull();
  });

  it.each([false, true])("serializes same-day instant and next-day final for %s Owner/Admin", async (isAdmin) => {
    await renderBookingSettings(isAdmin);
    enableDeadline("instant", "23:00", "0");
    enableDeadline("final", "02:00", "1");
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastBookingSettingsPayload(isAdmin)).toMatchObject({
      sameNightInstantBookingTime: "23:00", sameNightInstantBookingDayOffset: 0,
      sameNightFinalBookingTime: "02:00", sameNightFinalBookingDayOffset: 1,
    }));
  });

  it("rejects instant after final, then accepts equal deadlines", async () => {
    await renderBookingSettings();
    enableDeadline("instant", "23:00", "1");
    enableDeadline("final", "02:00", "1");
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(screen.getAllByText("مهلت رزرو قطعی نمی‌تواند بعد از آخرین مهلت ثبت رزرو باشد.").length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/ساعت آخرین مهلت ثبت رزرو/).getAttribute("aria-invalid")).toBe("true");
    expect(lastBookingSettingsPayload()).toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: "ذخیره" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText(/ساعت آخرین مهلت ثبت رزرو/), { target: { value: "23:00" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastBookingSettingsPayload()).toMatchObject({
      sameNightInstantBookingTime: "23:00", sameNightInstantBookingDayOffset: 1,
      sameNightFinalBookingTime: "23:00", sameNightFinalBookingDayOffset: 1,
    }));
  });

  it.each([false, true])("hydrates existing settings and clears disabled groups for %s Owner/Admin", async (isAdmin) => {
    loadedProperty = {
      ...property, regularReceptionFrom: "22:00:00", regularReceptionUntil: "06:00:00",
      sameNightInstantBookingTime: "23:00:00", sameNightInstantBookingDayOffset: 0,
      sameNightFinalBookingTime: "02:00:00", sameNightFinalBookingDayOffset: 1,
    };
    await renderBookingSettings(isAdmin);
    expect((screen.getByLabelText("شروع ساعت معمول پذیرش") as HTMLInputElement).value).toBe("22:00");
    expect((screen.getByLabelText("روز مهلت رزرو قطعی") as HTMLSelectElement).value).toBe("0");
    expect((screen.getByLabelText("روز آخرین مهلت ثبت رزرو") as HTMLSelectElement).value).toBe("1");
    fireEvent.click(screen.getByRole("checkbox", { name: "تعیین ساعات معمول پذیرش" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "مهلت رزرو قطعی برای امشب" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "آخرین مهلت ثبت رزرو برای امشب" }));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastBookingSettingsPayload(isAdmin)).toMatchObject({
      regularReceptionFrom: null, regularReceptionUntil: null,
      sameNightInstantBookingTime: null, sameNightInstantBookingDayOffset: null,
      sameNightFinalBookingTime: null, sameNightFinalBookingDayOffset: null,
    }));
  });

  it.each([false, true])("preserves configured settings through unrelated full %s update", async (isAdmin) => {
    loadedProperty = {
      ...property, defaultMealPlanId: 7,
      regularReceptionFrom: "14:00:00", regularReceptionUntil: "23:00:00",
      sameNightInstantBookingTime: "23:00:00", sameNightInstantBookingDayOffset: 0,
      sameNightFinalBookingTime: "02:00:00", sameNightFinalBookingDayOffset: 1,
    };
    await renderBookingSettings(isAdmin);
    fireEvent.change(screen.getByLabelText("وعده غذایی پیش‌فرض نرخ استاندارد"), { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(lastBookingSettingsPayload(isAdmin, true)).toMatchObject({
      defaultMealPlanId: 8,
      regularReceptionFrom: "14:00", regularReceptionUntil: "23:00",
      sameNightInstantBookingTime: "23:00", sameNightInstantBookingDayOffset: 0,
      sameNightFinalBookingTime: "02:00", sameNightFinalBookingDayOffset: 1,
    }));
  });

  it("creates with every optional booking setting null by default", async () => {
    window.history.replaceState({}, "", "?step=0");
    render(<PropertyWizard mode="create" />);
    fireEvent.change(await screen.findByLabelText("نام فارسی"), { target: { value: "اقامتگاه آزمایشی" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([url, init]) => url === "/owner/properties" && init?.method === "POST");
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        regularReceptionFrom: null, regularReceptionUntil: null,
        sameNightInstantBookingTime: null, sameNightInstantBookingDayOffset: null,
        sameNightFinalBookingTime: null, sameNightFinalBookingDayOffset: null,
      });
    });
  });

  it("places the Admin Cashback slot in rules, never in Location", async () => {
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17}
      adminCashbackSettings={<div data-testid="cashback-slot">کش‌بک این اقامتگاه</div>} />);
    await screen.findByRole("heading", { name: "موقعیت و نشانی" });
    expect(screen.queryByTestId("cashback-slot")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /قوانین و زمان‌ها/ }));
    const rules = (await screen.findByRole("heading", { name: "قوانین و زمان‌ها" })).closest("section");
    expect(rules?.querySelector('[data-testid="cashback-slot"]')).toBeTruthy();
  });

  it("never mounts or fetches Admin Cashback in the Owner rules step", async () => {
    window.history.replaceState({}, "", "?step=7");
    render(<PropertyWizard mode="edit" propertyId={17}
      adminCashbackSettings={<PropertyCashbackSettings propertyId={17} />} />);
    await screen.findByRole("heading", { name: "قوانین و زمان‌ها" });
    expect(screen.queryByText("کش‌بک این اقامتگاه")).toBeNull();
    expect(screen.queryByRole("button", { name: "تنظیمات" })).toBeNull();
    expect(api.request.mock.calls.some(([path]) => String(path).includes("/cashback"))).toBe(false);
  });

  it("saves the Admin-only guest phone toggle through the existing rules section", async () => {
    window.history.replaceState({}, "", "?step=7");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);
    const toggle = await screen.findByRole("checkbox", { name: "نمایش شماره تماس مهمان به اقامتگاه" });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    expect(toggle.getAttribute("aria-describedby")).toBe("guest-phone-visibility-help");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([path, init]) =>
        path === "/admin/properties/17/sections/rules" && init?.method === "PUT");
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ showGuestPhoneToPropertyUsers: true });
    });
  });

  it.each([false, true])("omits obsolete breakfast controls and fields in the %s rules update", async (isAdmin) => {
    window.history.replaceState({}, "", "?step=7");
    render(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
    await screen.findByRole("heading", { name: "قوانین و زمان‌ها" });
    expect(screen.queryByLabelText("صبحانه")).toBeNull();
    expect(screen.queryByLabelText(/هزینه صبحانه/)).toBeNull();
    expect(screen.queryByText("قیمت صبحانه را وارد کنید.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const base = isAdmin ? "/admin" : "/owner";
      const call = api.request.mock.calls.find(([path, init]) =>
        path === `${base}/properties/17/sections/rules` && init?.method === "PUT");
      const payload = JSON.parse(String(call?.[1]?.body));
      expect(payload).not.toHaveProperty("breakfastOption");
      expect(payload).not.toHaveProperty("breakfastPrice");
    });
  });

  it("does not expose or send the guest phone setting in the Owner rules form", async () => {
    loadedProperty = { ...property, showGuestPhoneToPropertyUsers: true };
    window.history.replaceState({}, "", "?step=7");
    render(<PropertyWizard mode="edit" propertyId={17} />);
    await screen.findByRole("heading", { name: "قوانین و زمان‌ها" });
    expect(screen.queryByRole("checkbox", { name: "نمایش شماره تماس مهمان به اقامتگاه" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([path, init]) =>
        path === "/owner/properties/17/sections/rules" && init?.method === "PUT");
      expect(JSON.parse(String(call?.[1]?.body))).not.toHaveProperty("showGuestPhoneToPropertyUsers");
    });
  });
  beforeEach(() => {
    access.propertyId = 17;
    access.canView = true;
    access.adminPermission = true;
    loadedProperty = property;
    loadedRoomTypes = [];
    loadedAmenityCategories = [];
    loadedAmenities = [];
    loadedPropertyAmenities = [];
    loadedPropertySettings = propertySettingCatalog;
    loadedAssignedPropertySettings = [];
    propertySettingsPutError = null;
    deferStatusUpdate = false;
    resolveStatusUpdate = null;
    statusUpdateError = null;
    api.request.mockReset();
    api.replaceCommonAreas.mockReset();
    api.request.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/amenity-categories")
        return Promise.resolve(loadedAmenityCategories);
      if (path === "/amenities") return Promise.resolve(loadedAmenities);
      if (path === "/property-settings")
        return Promise.resolve(loadedPropertySettings);
      if (path === "/meal-plans")
        return Promise.resolve([
          { id: 7, name: "صبحانه شامل قیمت", slug: "breakfast-included" },
          { id: 8, name: "فقط اقامت", slug: "room-only" },
        ]);
      if (path === "/owner/properties" && init?.method === "POST") {
        return Promise.resolve(loadedProperty);
      }
      if ((path === "/owner/properties/17" || path === "/admin/properties/17") && init?.method === "PUT") {
        const payload = JSON.parse(String(init.body));
        loadedProperty = { ...loadedProperty, ...payload };
        return Promise.resolve(loadedProperty);
      }
      if (path === "/owner/properties/17")
        return Promise.resolve(loadedProperty);
      if (path === "/admin/properties/17")
        return Promise.resolve(loadedProperty);
      if (path === "/owner/properties/17/completion")
        return Promise.resolve(completion);
      if (path === "/admin/properties/17/completion")
        return Promise.resolve(completion);
      if (path === "/owner/properties/17/descriptions") {
        return init?.method === "POST"
          ? Promise.resolve({
              id: 10,
              propertyId: 17,
              sectionType: "PropertyIntroduction",
              title: "معرفی اقامتگاه",
              content: "معرفی اقامتگاه",
              sortOrder: 1,
            })
          : Promise.resolve([]);
      }
      if (path === "/owner/properties/17/images") return Promise.resolve([]);
      if (path === "/owner/properties/17/amenities")
        return Promise.resolve(loadedPropertyAmenities);
      if (path === "/owner/properties/17/common-areas")
        return Promise.resolve(existingCommonAreas);
      if (path === "/owner/properties/17/nearby-places")
        return Promise.resolve([]);
      if (path === "/owner/properties/17/settings") {
        if (init?.method !== "PUT") {
          return Promise.resolve(loadedAssignedPropertySettings);
        }
        if (propertySettingsPutError)
          return Promise.reject(propertySettingsPutError);
        const ids = (JSON.parse(String(init.body)).propertySettingIds ??
          []) as number[];
        const candidates = [
          ...loadedPropertySettings,
          ...loadedAssignedPropertySettings,
        ];
        loadedAssignedPropertySettings = ids
          .map((id) => candidates.find((setting) => setting.id === id))
          .filter((setting): setting is NonNullable<typeof setting> =>
            Boolean(setting),
          )
          .map(({ id, name, slug, isActive }) => ({
            id,
            name,
            slug,
            isActive,
          }));
        return Promise.resolve(loadedAssignedPropertySettings);
      }
      if (path === "/owner/properties/17/room-types")
        return Promise.resolve(loadedRoomTypes);
      if (path === "/owner/properties/17/sections/description")
        return Promise.resolve(property);
      if ((path === "/owner/properties/17/sections/basic" || path === "/admin/properties/17/sections/basic") && init?.method === "PUT") {
        loadedProperty = { ...loadedProperty, ...JSON.parse(String(init.body)) };
        return Promise.resolve(loadedProperty);
      }
      if (
        path === "/owner/properties/17/sections/location" &&
        init?.method === "PUT"
      ) {
        const payload = JSON.parse(String(init.body));
        return Promise.resolve({ ...loadedProperty, ...payload });
      }
      if (
        path === "/admin/properties/17/sections/location" &&
        init?.method === "PUT"
      ) {
        const payload = JSON.parse(String(init.body));
        return Promise.resolve({ ...loadedProperty, ...payload });
      }
      if (path === "/admin/properties/17/status" && init?.method === "PUT") {
        if (statusUpdateError) return Promise.reject(statusUpdateError);
        const payload = JSON.parse(String(init.body)) as {
          status: PropertyResponse["status"];
        };
        if (deferStatusUpdate) {
          return new Promise<PropertyResponse>((resolve) => {
            resolveStatusUpdate = () => {
              loadedProperty = { ...loadedProperty, status: payload.status };
              resolve(loadedProperty);
            };
          });
        }
        loadedProperty = { ...loadedProperty, status: payload.status };
        return Promise.resolve(loadedProperty);
      }
      if (
        path === "/owner/properties/17/sections/financial" &&
        init?.method === "PUT"
      ) {
        const payload = JSON.parse(String(init.body));
        return Promise.resolve({ ...property, ...payload });
      }
      throw new Error(`Unexpected API request: ${path}`);
    });
    api.replaceCommonAreas.mockResolvedValue([
      {
        id: 3,
        propertyId: 17,
        name: "حیاط مرکزی",
        description: "کنار حوض",
        sortOrder: 1,
      },
      { id: 4, propertyId: 17, name: "ایوان", description: null, sortOrder: 2 },
    ]);
  });

  it("loads global MealPlans in rules while keeping the basic step free of the field", async () => {
    window.history.replaceState({}, "", "?step=0");
    const { unmount } = render(<PropertyWizard mode="create" />);
    await screen.findByLabelText("نام فارسی");
    expect(screen.queryByLabelText("وعده غذایی پیش‌فرض نرخ استاندارد")).toBeNull();
    unmount();
    window.history.replaceState({}, "", "?step=7");
    render(<PropertyWizard mode="edit" propertyId={17} />);
    const rules = (await screen.findByRole("heading", { name: "قوانین و زمان‌ها" })).closest("section");
    expect(rules).toBeTruthy();
    const selector = await screen.findByLabelText("وعده غذایی پیش‌فرض نرخ استاندارد");
    await waitFor(() => expect(screen.getByRole("option", { name: "صبحانه شامل قیمت" })).toBeTruthy());
    expect(api.request).toHaveBeenCalledWith("/meal-plans");
    expect(screen.queryByLabelText("صبحانه")).toBeNull();
    expect(screen.queryByLabelText(/هزینه صبحانه/)).toBeNull();
    expect(api.request.mock.calls.some(([path]) => /\/owner\/properties\/\d+\/meal-plans/.test(path))).toBe(false);
    expect(screen.queryByText("breakfast-included")).toBeNull();
    expect(screen.queryByText("7")).toBeNull();

    expect(rules?.contains(selector)).toBe(true);
  });

  it("creates with null when the global MealPlan selector is untouched", async () => {
    window.history.replaceState({}, "", "?step=0");
    render(<PropertyWizard mode="create" />);
    fireEvent.change(await screen.findByLabelText("نام فارسی"), { target: { value: "آزمون" } });
    fireEvent.change(screen.getByLabelText("نام انگلیسی"), { target: { value: "Test Stay" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره و ادامه" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([path, init]) => path === "/owner/properties" && init?.method === "POST");
      expect(JSON.parse(String(call?.[1]?.body)).defaultMealPlanId).toBeNull();
    });
  });

  it("keeps English name optional in the basic step and permits create without it", async () => {
    window.history.replaceState({}, "", "?step=0");
    render(<PropertyWizard mode="create" />);
    const englishName = await screen.findByLabelText("نام انگلیسی") as HTMLInputElement;
    expect(englishName.required).toBe(false);
    expect(englishName.value).toBe("");
    fireEvent.change(screen.getByLabelText("نام فارسی"), { target: { value: "اقامتگاه آزمایشی" } });
    expect(screen.getByRole("button", { name: /اطلاعات پایه/ }).textContent).not.toContain("ناقص");

    fireEvent.click(screen.getByRole("button", { name: "ذخیره و ادامه" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([path, init]) => path === "/owner/properties" && init?.method === "POST");
      expect(JSON.parse(String(call?.[1]?.body)).englishName).toBeNull();
    });
    expect(screen.queryByText("نام فارسی و انگلیسی را وارد کنید.")).toBeNull();
  });

  it("treats empty amenities as a recommendation, not an incomplete wizard step", async () => {
    window.history.replaceState({}, "", "?step=3");
    render(<PropertyWizard mode="edit" propertyId={17} />);
    await screen.findByRole("heading", { name: "امکانات" });
    const section = screen.getByRole("button", { name: /امکانات/ });
    expect(section.textContent).toContain("اختیاری");
    expect(section.textContent).not.toContain("ناقص");
    expect(section.getAttribute("title")).toBeNull();
  });

  it("shows optional-content warnings in the existing completion card", () => {
    render(<PropertyCompletionCard completion={{
      ...completion,
      completionPercentage: 100,
      healthStatus: "Ready",
      canActivate: true,
      sections: [],
      missingSections: [],
      warnings: ["نام انگلیسی اقامتگاه ثبت نشده است.", "امکانات اقامتگاه ثبت نشده است."],
    }} />);
    expect(screen.getByText("نام انگلیسی اقامتگاه ثبت نشده است.")).toBeTruthy();
    expect(screen.getByText("امکانات اقامتگاه ثبت نشده است.")).toBeTruthy();
  });

  it("uses backend approval gaps and marks floors, nearby places and financial settings optional", async () => {
    loadedProperty = { ...property, floorsCount: null, extraGuestPrice: null };
    loadedRoomTypes = [];
    window.history.replaceState({}, "", "?step=2");
    render(<PropertyWizard mode="edit" propertyId={17} />);
    await screen.findByLabelText("تعداد طبقات");
    expect(screen.getByRole("button", { name: /اطلاعات پایه/ }).textContent).toContain("✓");
    // Local description/common areas cannot override the persisted backend requirement.
    expect(screen.getByRole("button", { name: /توضیحات و فضاها/ }).textContent).toContain("ناقص");
    for (const label of [/ساختمان و دسترسی/, /مکان‌های نزدیک/, /کودک و نفر اضافه/]) {
      expect(screen.getByRole("button", { name: label }).textContent).toContain("اختیاری");
    }
    expect(screen.getByRole("button", { name: /موقعیت/ }).getAttribute("title")).toBe("کشور، شهر، نشانی");
  });

  it.each([false, true])("round-trips the selected MealPlan through %s full update and permits clearing", async (isAdmin) => {
    window.history.replaceState({}, "", "?step=7");
    loadedProperty = { ...property, defaultMealPlanId: 7, defaultMealPlanName: "صبحانه شامل قیمت" };
    render(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
    const selector = await screen.findByLabelText("وعده غذایی پیش‌فرض نرخ استاندارد") as HTMLSelectElement;
    await waitFor(() => expect(selector.value).toBe("7"));
    fireEvent.change(selector, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const path = isAdmin ? "/admin/properties/17" : "/owner/properties/17";
      const call = api.request.mock.calls.find(([url, init]) => url === path && init?.method === "PUT");
      const payload = JSON.parse(String(call?.[1]?.body));
      expect(payload.defaultMealPlanId).toBeNull();
      expect(payload).not.toHaveProperty("breakfastOption");
      expect(payload).not.toHaveProperty("breakfastPrice");
      expect(payload.name).toBe(property.name);
      if (isAdmin) expect(payload).toMatchObject({ ownerId: 1, status: "Draft" });
    });
  });

  it.each([false, true])("preserves an existing MealPlan during an unrelated %s edit", async (isAdmin) => {
    window.history.replaceState({}, "", "?step=0");
    loadedProperty = { ...property, defaultMealPlanId: 7, defaultMealPlanName: "صبحانه شامل قیمت" };
    render(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
    await screen.findByLabelText("نام فارسی");
    expect(screen.queryByLabelText("وعده غذایی پیش‌فرض نرخ استاندارد")).toBeNull();
    fireEvent.change(screen.getByLabelText("نام فارسی"), { target: { value: "نام جدید" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const path = isAdmin ? "/admin/properties/17/sections/basic" : "/owner/properties/17/sections/basic";
      expect(api.request.mock.calls.some(([url, init]) => url === path && init?.method === "PUT")).toBe(true);
    });
    expect(loadedProperty.defaultMealPlanId).toBe(7);
    expect(api.request.mock.calls.some(([url, init]) =>
      (url === "/admin/properties/17" || url === "/owner/properties/17") && init?.method === "PUT",
    )).toBe(false);
  });

  it("sends a newly selected MealPlan on Owner edit", async () => {
    window.history.replaceState({}, "", "?step=7");
    loadedProperty = { ...property, defaultMealPlanId: 7 };
    render(<PropertyWizard mode="edit" propertyId={17} />);
    const selector = await screen.findByLabelText("وعده غذایی پیش‌فرض نرخ استاندارد") as HTMLSelectElement;
    await waitFor(() => expect(selector.value).toBe("7"));
    fireEvent.change(selector, { target: { value: "8" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([url, init]) => url === "/owner/properties/17" && init?.method === "PUT");
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        defaultMealPlanId: 8,
      });
    });
  });

  it("restores amenity selection and saves the same selected ID payload", async () => {
    loadedAmenityCategories = [amenityCategory];
    loadedAmenities = [wifiAmenity];
    loadedPropertyAmenities = [
      {
        amenityId: wifiAmenity.id,
        name: wifiAmenity.name,
        amenityCategoryId: amenityCategory.id,
        categoryName: amenityCategory.name,
      },
    ];
    window.history.replaceState({}, "", "?step=3");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const card = await screen.findByRole("button", { name: wifiAmenity.name });
    await waitFor(() => expect(card.getAttribute("aria-pressed")).toBe("true"));
    expect(
      screen.queryByRole("checkbox", { name: wifiAmenity.name }),
    ).toBeNull();
    expect(screen.getByRole("heading", { name: "امکانات" })).toBeTruthy();
    expect(screen.queryByText("چشم‌انداز")).toBeNull();
    expect(
      api.request.mock.calls.some(([path]) => String(path).endsWith("/views")),
    ).toBe(false);

    fireEvent.click(card);
    expect(card.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/amenities" && init?.method === "PUT",
      );
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ amenityIds: [] });
    });
    expect(
      api.request.mock.calls.some(([path]) => String(path).endsWith("/views")),
    ).toBe(false);
    expect(
      api.request.mock.calls.some(
        ([path, init]) =>
          path === "/owner/properties/17/settings" && init?.method === "PUT",
      ),
    ).toBe(false);
  });

  it("loads the active PropertySetting catalog in backend order and starts create mode unselected", async () => {
    loadedPropertySettings = [
      ...propertySettingCatalog,
      inactiveUnassignedPropertySetting,
    ];
    window.history.replaceState({}, "", "?step=1");
    const { container } = render(<PropertyWizard mode="create" />);

    expect(
      await screen.findByRole("heading", { name: "بافت و موقعیت محیطی" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "ویژگی‌های محیط و محدوده‌ای که اقامتگاه در آن قرار دارد را انتخاب کنید.",
      ),
    ).toBeTruthy();
    const grid = container.querySelector(
      '[data-property-setting-selection-grid="true"]',
    );
    expect(grid?.className).toContain("grid-cols-2");
    expect(grid?.className).toContain("sm:grid-cols-3");
    expect(grid?.className).toContain("lg:grid-cols-4");
    const cards = propertySettingCatalog.map((setting) =>
      screen.getByRole("button", { name: setting.name }),
    );
    expect(Array.from(grid?.children ?? [])).toEqual(cards);
    expect(
      cards.every((card) => card.getAttribute("aria-pressed") === "false"),
    ).toBe(true);
    expect(
      screen.queryByText(inactiveUnassignedPropertySetting.name),
    ).toBeNull();

    fireEvent.click(cards[0]);
    fireEvent.click(cards[2]);
    expect(cards[0].getAttribute("aria-pressed")).toBe("true");
    expect(cards[2].getAttribute("aria-pressed")).toBe("true");
  });

  it("saves create and edit selections as exact full-replacement ID payloads", async () => {
    window.history.replaceState({}, "", "?step=0");
    const { unmount } = render(<PropertyWizard mode="create" />);

    fireEvent.change(await screen.findByLabelText("نام فارسی"), {
      target: { value: "اقامتگاه آزمایشی" },
    });
    fireEvent.change(screen.getByLabelText("نام انگلیسی"), {
      target: { value: "Test Stay" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره و ادامه" }));
    await screen.findByRole("heading", { name: "بافت و موقعیت محیطی" });
    fireEvent.click(
      screen.getByRole("button", { name: propertySettingCatalog[1].name }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: propertySettingCatalog[3].name }),
    );
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/settings" && init?.method === "PUT",
      );
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        propertySettingIds: [2, 4],
      });
    });

    unmount();
    api.request.mockClear();
    loadedAssignedPropertySettings = [
      propertySettingCatalog[0],
      propertySettingCatalog[2],
    ];
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const first = await screen.findByRole("button", {
      name: propertySettingCatalog[0].name,
    });
    const third = screen.getByRole("button", {
      name: propertySettingCatalog[2].name,
    });
    await waitFor(() =>
      expect(first.getAttribute("aria-pressed")).toBe("true"),
    );
    expect(third.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(first);
    fireEvent.click(
      screen.getByRole("button", { name: propertySettingCatalog[4].name }),
    );
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/settings" && init?.method === "PUT",
      );
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        propertySettingIds: [3, 5],
      });
    });
  });

  it("keeps an assigned inactive setting visible and removable without offering inactive unassigned settings", async () => {
    loadedPropertySettings = [
      ...propertySettingCatalog,
      inactiveUnassignedPropertySetting,
    ];
    loadedAssignedPropertySettings = [inactiveAssignedPropertySetting];
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const inactiveCard = await screen.findByRole("button", {
      name: new RegExp(inactiveAssignedPropertySetting.name),
    });
    expect(inactiveCard.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("دیگر فعال نیست")).toBeTruthy();
    expect(
      screen.queryByText(inactiveUnassignedPropertySetting.name),
    ).toBeNull();
    fireEvent.click(inactiveCard);
    expect(inactiveCard.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(inactiveCard);
    expect(inactiveCard.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(inactiveCard);
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/settings" && init?.method === "PUT",
      );
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        propertySettingIds: [],
      });
      expect(
        screen.queryByText(inactiveAssignedPropertySetting.name),
      ).toBeNull();
    });
  });

  it("preserves selection and reports an assignment save failure", async () => {
    propertySettingsPutError = new Error("ذخیره بافت و موقعیت انجام نشد.");
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const card = await screen.findByRole("button", {
      name: propertySettingCatalog[0].name,
    });
    fireEvent.click(card);
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    expect(
      await screen.findByText("ذخیره بافت و موقعیت انجام نشد."),
    ).toBeTruthy();
    expect(card.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps PropertySetting out of amenities while selection clears its recommendation", async () => {
    loadedAmenityCategories = [amenityCategory];
    loadedAmenities = [wifiAmenity];
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    fireEvent.click(
      await screen.findByRole("button", {
        name: propertySettingCatalog[0].name,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /بازبینی/ }));
    expect(
      screen.getByRole("button", { name: /^امکانات/ }).textContent,
    ).toContain("اختیاری");

    fireEvent.click(screen.getByRole("button", { name: /^امکانات/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: wifiAmenity.name }),
    );
    fireEvent.click(screen.getByRole("button", { name: /بازبینی/ }));
    expect(
      screen.getByRole("button", { name: /^امکانات/ }).textContent,
    ).toContain("اختیاری");
    expect(
      api.request.mock.calls.some(([path]) => String(path).endsWith("/views")),
    ).toBe(false);
  });

  it("renders one compact authoritative completion summary on Review", async () => {
    loadedRoomTypes = [{ isActive: true, allowExtraGuest: true, maxExtraGuests: 2 }];
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    expect(await screen.findByText("20% تکمیل شده")).toBeTruthy();
    expect(screen.getByText("توضیحات اقامتگاه")).toBeTruthy();
    expect(screen.getByText("نشانی و موقعیت")).toBeTruthy();
    expect(screen.getByText("تصاویر اقامتگاه")).toBeTruthy();
    expect(screen.queryByText("اتاق‌های فعال")).toBeNull();
    expect(screen.queryByText("قیمت‌گذاری اقامتگاه")).toBeNull();
    expect(screen.getByText("1 بخش ناقص دیگر")).toBeTruthy();
    expect(screen.queryByText(/میزان تکمیل اطلاعات/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "موارد ناقص" })).toBeNull();

    expect(screen.getByText("راهنمای قیمت‌گذاری نفر اضافه")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "دسترسی" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "مشاهده صفحه عمومی" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "بازگشت به لیست اقامتگاه‌ها" }),
    ).toBeNull();
  });

  it("renders ordered categories as one continuous amenity grid", async () => {
    loadedAmenityCategories = [
      amenityCategory,
      { ...bathroomCategory, id: 99, name: "Empty Category" },
      bathroomCategory,
    ];
    loadedAmenities = [wifiAmenity, showerAmenity];
    loadedPropertyAmenities = [];
    window.history.replaceState({}, "", "?step=3");
    const { container } = render(
      <PropertyWizard mode="edit" propertyId={17} />,
    );

    const wifiCard = await screen.findByRole("button", {
      name: wifiAmenity.name,
    });
    const showerCard = screen.getByRole("button", {
      name: showerAmenity.name,
    });
    const grids = container.querySelectorAll("[data-amenity-selection-grid]");
    expect(grids).toHaveLength(1);
    expect(grids[0]?.className).toContain("grid-cols-2");
    expect(Array.from(grids[0]?.children ?? [])).toEqual([
      wifiCard,
      showerCard,
    ]);
    expect(screen.queryByText(amenityCategory.name)).toBeNull();
    expect(screen.queryByText(bathroomCategory.name)).toBeNull();
    expect(screen.queryByText("Empty Category")).toBeNull();
    expect(
      screen.getAllByRole("button", { name: wifiAmenity.name }),
    ).toHaveLength(1);
    expect(
      wifiCard.querySelector('[data-amenity-category-icon="decorative"]')
        ?.innerHTML,
    ).toContain(amenityCategory.icon);
    expect(
      showerCard.querySelector('[data-amenity-category-icon="decorative"]')
        ?.innerHTML,
    ).toContain(bathroomCategory.icon);

    fireEvent.click(wifiCard);
    fireEvent.click(showerCard);
    expect(wifiCard.getAttribute("aria-pressed")).toBe("true");
    expect(showerCard.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(wifiCard);
    expect(wifiCard.getAttribute("aria-pressed")).toBe("false");
    expect(showerCard.getAttribute("aria-pressed")).toBe("true");
  });

  it("uses the same continuous amenity grid in create mode", async () => {
    loadedAmenityCategories = [amenityCategory, bathroomCategory];
    loadedAmenities = [wifiAmenity, showerAmenity];
    window.history.replaceState({}, "", "?step=3");
    const { container } = render(<PropertyWizard mode="create" />);

    const grid = await waitFor(() => {
      const element = container.querySelector("[data-amenity-selection-grid]");
      expect(element).toBeTruthy();
      return element;
    });
    expect(grid?.children).toHaveLength(2);
    expect(screen.queryByText(amenityCategory.name)).toBeNull();
    expect(screen.queryByText(bathroomCategory.name)).toBeNull();
    expect(
      screen
        .getByRole("button", { name: wifiAmenity.name })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      screen
        .getByRole("button", { name: showerAmenity.name })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("does not expose the legacy inventory model while creating an accommodation", async () => {
    window.history.replaceState({}, "", "?step=0");
    render(<PropertyWizard mode="create" />);

    await screen.findByRole("heading", { name: "اطلاعات پایه" });
    expect(screen.queryByLabelText("مدل موجودی")).toBeNull();
    expect(screen.queryByRole("option", { name: "اتاق نام‌دار" })).toBeNull();
    expect(screen.getByLabelText("نوع اقامتگاه")).toBeTruthy();
  });

  it("preserves the stored city when editing an existing accommodation", async () => {
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const city = await screen.findByLabelText("شهر");
    await waitFor(() => expect((city as HTMLInputElement).value).toBe("شیراز"));
  });

  it("prefills a valid coordinate pair without saving on mount", async () => {
    loadedProperty = {
      ...property,
      latitude: 33.987654,
      longitude: 51.412345,
    };
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const picker = await screen.findByTestId("property-location-picker");
    await waitFor(() =>
      expect(picker.getAttribute("data-coordinates")).toBe(
        JSON.stringify({ latitude: 33.987654, longitude: 51.412345 }),
      ),
    );
    expect(
      api.request.mock.calls.some(
        ([path, init]) =>
          path === "/owner/properties/17/sections/location" &&
          init?.method === "PUT",
      ),
    ).toBe(false);
  });

  it("passes null coordinates to the edit picker", async () => {
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const picker = await screen.findByTestId("property-location-picker");
    expect(picker.getAttribute("data-coordinates")).toBe("null");
  });

  it("saves a selected owner location without changing city or address", async () => {
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const city = await screen.findByLabelText("شهر");
    const address = screen.getByLabelText("نشانی");
    fireEvent.click(
      screen.getByRole("button", { name: "انتخاب موقعیت آزمایشی" }),
    );
    expect((city as HTMLInputElement).value).toBe("شیراز");
    expect((address as HTMLInputElement).value).toBe("نشانی");
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/sections/location" &&
          init?.method === "PUT",
      );
      const payload = JSON.parse(String(call?.[1]?.body));
      expect(payload).toMatchObject({
        address: "نشانی",
        city: "شیراز",
        latitude: 35.123456,
        longitude: 50.654321,
      });
    });
  });

  it("saves a cleared owner location as a null pair", async () => {
    loadedProperty = {
      ...property,
      latitude: 33.987654,
      longitude: 51.412345,
    };
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    await screen.findByTestId("property-location-picker");
    fireEvent.click(screen.getByRole("button", { name: "پاک کردن موقعیت" }));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/sections/location" &&
          init?.method === "PUT",
      );
      const payload = JSON.parse(String(call?.[1]?.body));
      expect(payload.latitude).toBeNull();
      expect(payload.longitude).toBeNull();
    });
  });

  it("uses the existing admin location endpoint for admin edit", async () => {
    loadedProperty = {
      ...property,
      latitude: 33.987654,
      longitude: 51.412345,
    };
    window.history.replaceState({}, "", "?step=1");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);

    const picker = await screen.findByTestId("property-location-picker");
    await waitFor(() =>
      expect(picker.getAttribute("data-coordinates")).toBe(
        JSON.stringify({ latitude: 33.987654, longitude: 51.412345 }),
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "انتخاب موقعیت آزمایشی" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/admin/properties/17/sections/location" &&
          init?.method === "PUT",
      );
      const payload = JSON.parse(String(call?.[1]?.body));
      expect(payload).toMatchObject({
        latitude: 35.123456,
        longitude: 50.654321,
      });
    });
  });

  it("keeps only the established uploader in the media step", async () => {
    window.history.replaceState({}, "", "?step=4");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    expect(await screen.findByTestId("property-image-manager")).toBeTruthy();
    expect(screen.queryByText("افزودن تصویر با نشانی")).toBeNull();
    expect(screen.queryByPlaceholderText("نشانی تصویر")).toBeNull();
  });

  it("creates, updates and deletes common areas through one collection replacement", async () => {
    window.history.replaceState({}, "", "?step=5");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    await screen.findByRole("heading", { name: "توضیحات و فضاها" });
    fireEvent.change(screen.getByDisplayValue("حیاط"), {
      target: { value: " حیاط مرکزی " },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "حذف" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "افزودن فضای مشترک" }));

    const emptyNameInput = screen.getAllByPlaceholderText("حیاط مرکزی").at(-1)!;
    fireEvent.change(emptyNameInput, { target: { value: " ایوان " } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() =>
      expect(api.replaceCommonAreas).toHaveBeenCalledWith(17, [
        { name: "حیاط مرکزی", description: "کنار حوض", sortOrder: 1 },
        { name: "ایوان", description: null, sortOrder: 2 },
      ]),
    );
    expect(api.replaceCommonAreas).toHaveBeenCalledOnce();
  });

  it("keeps pricing-only currency details and the financial warning out of early steps", async () => {
    window.history.replaceState({}, "", "?step=0");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    expect(
      await screen.findByRole("heading", { name: "اطلاعات پایه" }),
    ).toBeTruthy();
    expect(screen.queryByText(/واحد پول:/)).toBeNull();
    expect(screen.queryByText("راهنمای قیمت‌گذاری نفر اضافه")).toBeNull();
  });

  it("shows the financial warning only on final review when settings are incomplete", async () => {
    loadedRoomTypes = [{ isActive: true, allowExtraGuest: true, maxExtraGuests: 2 }];
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    expect(await screen.findByText("راهنمای قیمت‌گذاری نفر اضافه")).toBeTruthy();
  });

  it("leaves Admin navigation actions to the property page header and breadcrumb", async () => {
    loadedRoomTypes = [{ isActive: true, allowExtraGuest: true, maxExtraGuests: 2 }];
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);

    expect(await screen.findByText("راهنمای قیمت‌گذاری نفر اضافه")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "مدیریت اتاق‌ها" })).toBeNull();
    expect(
      screen.queryByRole("link", { name: "بازگشت به لیست اقامتگاه‌ها" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "مشاهده صفحه عمومی" }),
    ).toBeNull();
  });

  it("updates non-approved Admin statuses immediately and marks the current status", async () => {
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);

    const draft = await screen.findByRole("button", { name: "پیش‌نویس" });
    const rejected = screen.getByRole("button", { name: "رد شده" });
    for (const label of [
      "پیش‌نویس",
      "در انتظار بررسی",
      "تایید شده",
      "رد شده",
      "تعلیق شده",
    ]) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
    expect(draft.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "ذخیره وضعیت" })).toBeNull();
    expect(
      screen.queryByRole("combobox", { name: "وضعیت اقامتگاه" }),
    ).toBeNull();

    fireEvent.click(draft);
    expect(
      api.request.mock.calls.filter(
        ([path, init]) =>
          path === "/admin/properties/17/status" && init?.method === "PUT",
      ),
    ).toHaveLength(0);

    fireEvent.click(rejected);
    await waitFor(() => {
      const statusCall = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/admin/properties/17/status" && init?.method === "PUT",
      );
      expect(JSON.parse(String(statusCall?.[1]?.body))).toEqual({
        status: "Rejected",
      });
      expect(rejected.getAttribute("aria-pressed")).toBe("true");
    });
  });

  it("requires confirmation before transitioning into Approved", async () => {
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);

    fireEvent.click(await screen.findByRole("button", { name: "تایید شده" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(
      api.request.mock.calls.some(
        ([path, init]) =>
          path === "/admin/properties/17/status" && init?.method === "PUT",
      ),
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      api.request.mock.calls.some(
        ([path, init]) =>
          path === "/admin/properties/17/status" && init?.method === "PUT",
      ),
    ).toBe(false);

    deferStatusUpdate = true;
    fireEvent.click(screen.getByRole("button", { name: "تایید شده" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "تأیید و تغییر وضعیت" }),
    );
    await waitFor(() => {
      const statusCall = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/admin/properties/17/status" && init?.method === "PUT",
      );
      expect(JSON.parse(String(statusCall?.[1]?.body))).toEqual({
        status: "Approved",
      });
    });
    for (const statusButton of screen.getAllByRole("button", {
      name: /پیش‌نویس|در انتظار بررسی|تایید شده|رد شده|تعلیق شده/,
    })) {
      expect(statusButton.hasAttribute("disabled")).toBe(true);
    }
    fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    resolveStatusUpdate?.();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("submits approval with empty English name and amenities when backend permits it", async () => {
    loadedProperty = { ...property, englishName: null };
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);
    fireEvent.click(await screen.findByRole("button", { name: "تایید شده" }));
    fireEvent.click(await screen.findByRole("button", { name: "تأیید و تغییر وضعیت" }));

    await waitFor(() => {
      expect(api.request.mock.calls.some(([path, init]) =>
        path === "/admin/properties/17/status" && init?.method === "PUT" &&
        JSON.parse(String(init.body)).status === "Approved")).toBe(true);
      expect(screen.getByRole("button", { name: "تایید شده" }).getAttribute("aria-pressed")).toBe("true");
    });
    expect(screen.queryByRole("dialog", { name: "فعال‌سازی انجام نشد" })).toBeNull();
  });

  it("shows every incomplete backend section after rejected approval without changing status", async () => {
    const rejectedCompletion: PropertyCompletionResponse = {
      ...completion,
      completionPercentage: 40,
      sections: [
        { key: "basic", label: "اطلاعات پایه", status: "Incomplete", missingItems: ["نام فارسی"], actionTarget: "basic" },
        { key: "descriptions", label: "توضیحات اقامتگاه", status: "Incomplete", missingItems: ["توضیحات اقامتگاه"], actionTarget: "descriptions" },
        { key: "images", label: "تصاویر", status: "Incomplete", missingItems: ["حداقل یک تصویر"], actionTarget: "images" },
        { key: "location", label: "نشانی و موقعیت", status: "Complete", missingItems: [], actionTarget: "location" },
        { key: "policies", label: "قوانین و زمان‌ها", status: "Complete", missingItems: [], actionTarget: "policies" },
      ],
    };
    statusUpdateError = new ApiRequestError("اطلاعات اقامتگاه برای فعال‌سازی کامل نیست.", 400, {
      message: "اطلاعات اقامتگاه برای فعال‌سازی کامل نیست.",
      completion: rejectedCompletion,
    });
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);
    fireEvent.click(await screen.findByRole("button", { name: "تایید شده" }));
    fireEvent.click(await screen.findByRole("button", { name: "تأیید و تغییر وضعیت" }));
    const dialog = await screen.findByRole("dialog", { name: "فعال‌سازی انجام نشد" });
    expect(within(dialog).getByText("اطلاعات اقامتگاه برای فعال‌سازی کامل نیست.")).toBeTruthy();
    expect(within(dialog).getByText("40% تکمیل شده")).toBeTruthy();
    for (const label of ["اطلاعات پایه", "توضیحات اقامتگاه", "تصاویر"]) {
      expect(within(dialog).getByText(label)).toBeTruthy();
    }
    for (const missing of ["نام فارسی", "توضیحات اقامتگاه", "حداقل یک تصویر"]) {
      expect(dialog.textContent).toContain(missing);
    }
    expect(within(dialog).queryByText("نشانی و موقعیت")).toBeNull();
    expect(within(dialog).queryByText("قوانین و زمان‌ها")).toBeNull();
    expect(dialog.textContent).not.toContain('"completionPercentage"');
    expect(within(dialog).getAllByRole("button", { name: "تکمیل" })).toHaveLength(3);
    expect(screen.getByRole("button", { name: "پیش‌نویس" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "تایید شده" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(within(dialog).getAllByRole("button", { name: "تکمیل" })[0]);
    expect(screen.getByRole("heading", { name: "اطلاعات پایه" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "فعال‌سازی انجام نشد" })).toBeNull();
  });

  it("keeps generic approval failures visible without a completion dialog", async () => {
    statusUpdateError = new ApiRequestError("خطای موقت سرور", 500, { message: "خطای موقت سرور" });
    window.history.replaceState({}, "", "?step=10");
    render(<PropertyWizard isAdmin mode="edit" propertyId={17} />);
    fireEvent.click(await screen.findByRole("button", { name: "تایید شده" }));
    fireEvent.click(await screen.findByRole("button", { name: "تأیید و تغییر وضعیت" }));
    expect(await screen.findByText("خطای موقت سرور")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "فعال‌سازی انجام نشد" })).toBeNull();
    expect(screen.getByRole("button", { name: "تایید شده" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "پیش‌نویس" }).getAttribute("aria-pressed")).toBe("true");
  });

  it.each([
    ["no rooms", []],
    ["inactive capable room", [{ isActive: false, allowExtraGuest: true, maxExtraGuests: 2 }]],
    ["disabled extra guests", [{ isActive: true, allowExtraGuest: false, maxExtraGuests: 2 }]],
    ["zero extra capacity", [{ isActive: true, allowExtraGuest: true, maxExtraGuests: 0 }]],
  ])("does not require financial values with %s", async (_case, rooms) => {
    loadedRoomTypes = rooms;
    window.history.replaceState({}, "", "?step=8");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    expect(await screen.findByRole("heading", { name: "قوانین کودک و نفر اضافه" })).toBeTruthy();
    expect(screen.getByLabelText("سن کودک رایگان تا")).toBeTruthy();
    expect(screen.getByLabelText("حداکثر تعداد کودک رایگان")).toBeTruthy();
    expect(screen.getByLabelText(/نرخ کودک/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: /کودک و نفر اضافه/ }).textContent).toContain("اختیاری"));
    expect(screen.getByText(/برای تأیید اقامتگاه الزامی نیست/)).toBeTruthy();
  });

  it("keeps extra guest price optional for approval with active capable rooms and accepts explicit zero", async () => {
    loadedRoomTypes = [{ isActive: true, allowExtraGuest: true, maxExtraGuests: 2 }];
    window.history.replaceState({}, "", "?step=8");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    expect(await screen.findByRole("heading", { name: "قوانین کودک و نفر اضافه" })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: /کودک و نفر اضافه/ }).textContent).toContain("اختیاری"));
    expect(screen.getByText(/برای تأیید اقامتگاه الزامی نیست/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/نرخ نفر اضافه/), { target: { value: "۰" } });
    expect(screen.getByRole("button", { name: /کودک و نفر اضافه/ }).textContent).toContain("اختیاری");
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => {
      const call = api.request.mock.calls.find(([path, init]) =>
        path === "/owner/properties/17/sections/financial" && init?.method === "PUT");
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        freeChildAgeLimit: null, maxFreeChildren: null, childPrice: null, extraGuestPrice: 0,
      });
    });
  });

  describe("catalog deep-link navigation", () => {
    function navigate(setting: string, field?: string, step = 8) {
      window.history.replaceState({}, "", `?step=${step}&setting=${setting}${field ? `&field=${field}` : ""}`);
    }
    function writes() {
      return api.request.mock.calls.filter(([, init]) => init?.method && init.method !== "GET");
    }

    it.each([false, true])("waits for loaded property data, then focuses the exact Owner/Admin field (%s)", async isAdmin => {
      navigate(`${isAdmin ? "admin" : "owner"}.child-rate`);
      const request = api.request.getMockImplementation()!;
      let release!: (value: PropertyResponse) => void;
      api.request.mockImplementation((path: string, init?: RequestInit) =>
        path === `/${isAdmin ? "admin" : "owner"}/properties/17`
          ? new Promise<PropertyResponse>(resolve => { release = resolve; }) : request(path, init));
      render(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      expect(screen.queryByLabelText(/نرخ کودک/)).toBeNull();
      release({ ...property, childPrice: 1200 });
      const field = await screen.findByLabelText(/نرخ کودک/);
      await waitFor(() => expect(document.activeElement).toBe(field));
      expect((field as HTMLInputElement).value).toBe("۱٬۲۰۰");
      expect(field.className).toContain("destination");
      expect(writes()).toHaveLength(0);
    });

    it.each([false, true])("changes targets in one mounted wizard without refetching, saving or losing drafts (%s)", async isAdmin => {
      const workspace = isAdmin ? "admin" : "owner";
      navigate(`${workspace}.property-configuration`);
      const view = render(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      const name = await screen.findByLabelText("نام فارسی");
      fireEvent.change(name, { target: { value: "نام ذخیره‌نشده" } });
      const reads = api.request.mock.calls.length;
      navigate(`${workspace}.child-rate`);
      view.rerender(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      const child = await screen.findByLabelText(/نرخ کودک/);
      fireEvent.change(child, { target: { value: "۴۲۰۰" } });
      navigate(`${workspace}.free-child-rules`, "maxFreeChildren");
      view.rerender(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("حداکثر تعداد کودک رایگان")));
      expect((child as HTMLInputElement).value).toBe("۴٬۲۰۰");
      navigate(`${workspace}.foreign-guest-pricing`);
      view.rerender(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("قیمت مهمان خارجی متفاوت است")));
      navigate(`${workspace}.extra-guest-rate`);
      view.rerender(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/نرخ نفر اضافه/)));
      navigate(`${workspace}.property-configuration`, "name");
      view.rerender(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      expect((await screen.findByLabelText("نام فارسی") as HTMLInputElement).value).toBe("نام ذخیره‌نشده");
      expect(api.request.mock.calls.length).toBe(reads);
      expect(writes()).toHaveLength(0);
    });

    it("does not enable conditional rules and focuses their exact field once the user reveals it", async () => {
      navigate("owner.booking-rules", "sameNightInstantBookingTime");
      render(<PropertyWizard mode="edit" propertyId={17} />);
      const toggle = await screen.findByRole("checkbox", { name: "مهلت رزرو قطعی برای امشب" });
      expect((toggle as HTMLInputElement).checked).toBe(false);
      expect(document.activeElement).toBe(toggle);
      expect(screen.getByRole("status").textContent).toContain("هیچ تنظیمی تغییر نکرده");
      fireEvent.click(toggle);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("ساعت مهلت رزرو قطعی")));
      expect(screen.queryByRole("status")).toBeNull();
      expect(writes()).toHaveLength(0);
    });

    it.each([
      ["", undefined], ["owner.unknown", undefined], ["admin.child-rate", undefined],
      ["owner.child-rate", "checkOutTime"], ["owner.physical-capacity", undefined],
      ["owner.child-rate", '"] input'],
    ])("rejects invalid or foreign targets without trusting step=8: %s %s", async (id, field) => {
      navigate(id!, field);
      render(<PropertyWizard mode="edit" propertyId={17} />);
      await screen.findByLabelText("نام فارسی");
      expect(screen.queryByLabelText(/نرخ کودک/)).toBeNull();
      expect(document.querySelector('[class*="destination"]')).toBeNull();
      expect(writes()).toHaveLength(0);
    });

    it.each(["owner-scope", "owner-permission", "admin-scope", "admin-permission"])("rejects unauthorized deep-link context: %s", async scenario => {
      const isAdmin = scenario.startsWith("admin");
      if (scenario.endsWith("scope")) access.propertyId = 99;
      else if (isAdmin) access.adminPermission = false;
      else access.canView = false;
      navigate(`${isAdmin ? "admin" : "owner"}.child-rate`);
      render(<PropertyWizard isAdmin={isAdmin} mode="edit" propertyId={17} />);
      await screen.findByLabelText("نام فارسی");
      expect(screen.queryByLabelText(/نرخ کودک/)).toBeNull();
      expect(writes()).toHaveLength(0);
    });

    it("focuses configured conditional fields without changing values", async () => {
      loadedProperty = { ...property, regularReceptionFrom: "10:00", regularReceptionUntil: "20:00" };
      navigate("owner.booking-rules", "regularReceptionUntil");
      render(<PropertyWizard mode="edit" propertyId={17} />);
      const field = await screen.findByLabelText("پایان ساعت معمول پذیرش");
      expect(document.activeElement).toBe(field);
      expect((field as HTMLInputElement).value).toBe("20:00");
      expect(writes()).toHaveLength(0);
    });
  });

  it("formats financial inputs in Persian while sending separator-free numbers", async () => {
    window.history.replaceState({}, "", "?step=8");
    render(<PropertyWizard mode="edit" propertyId={17} />);

    const childPrice = await screen.findByLabelText(/نرخ کودک/);
    const extraGuestPrice = screen.getByLabelText(/نرخ نفر اضافه/);
    fireEvent.change(childPrice, { target: { value: "۱٬۲۳۴٬۵۶۷" } });
    fireEvent.change(extraGuestPrice, { target: { value: "۲٬۰۰۰٬۰۰۰" } });

    expect((childPrice as HTMLInputElement).value).toBe("۱٬۲۳۴٬۵۶۷");
    expect((extraGuestPrice as HTMLInputElement).value).toBe("۲٬۰۰۰٬۰۰۰");
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));

    await waitFor(() => {
      const call = api.request.mock.calls.find(
        ([path, init]) =>
          path === "/owner/properties/17/sections/financial" &&
          init?.method === "PUT",
      );
      const payload = JSON.parse(String(call?.[1]?.body));
      expect(payload).toMatchObject({
        childPrice: 1_234_567,
        extraGuestPrice: 2_000_000,
      });
    });
  });
});

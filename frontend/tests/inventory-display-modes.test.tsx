import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import dayjs from "dayjs";
import { OwnerInventoryGrid } from "@/components/owner/OwnerInventoryGrid";
import { OwnerPricingGrid } from "@/components/owner/OwnerPricingGrid";
import { readCalendarOperationHistory, synchronizeCalendarHistoryUser } from "@/lib/calendar-operation-history";

const mocks = vi.hoisted(() => ({ api: vi.fn(), preview: vi.fn(), pricingPreview: vi.fn(),
  pricing: true, inventory: true, memberPropertyId: 10, platformRole: "SuperAdmin", platformPermissions: ["ManagePricing", "ManageAvailability"] }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ authenticated: true, loading: false, user: { userId: 7 },
  platformRole: mocks.platformRole, platformPermissions: mocks.platformPermissions,
  propertyMemberships: [{ propertyId: mocks.memberPropertyId, isActive: true, membershipStatus: "Active",
    effectivePermissions: { Pricing: { edit: mocks.pricing }, Inventory: { edit: mocks.inventory } } }] }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));
vi.mock("@/components/owner/useInventoryReservations", () => ({ useInventoryReservations: () => ({
  canView: true, indicator: () => <button type="button">رزروهای روز</button>, overlay: null,
}) }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(),
  apiRequest: mocks.api, previewInventoryUndo: mocks.preview, previewPricingUndo: mocks.pricingPreview }));
const operationId = "00000000-0000-4000-8000-000000000001";
const today = dayjs().format("YYYY-MM-DD");
const historyScope = { userId: 7, propertyId: 10, calendarType: "inventory" as const };
const writes = () => mocks.api.mock.calls.filter(([url]) => url.endsWith("/inventory/bulk-cells"));
const day = { availabilityId: 1, roomTypeId: 20, date: today, configuredCapacity: 2, claimedCapacity: 1,
  remainingCapacity: 1, availableCount: 1, configuredStatus: "Available", status: "Available", isClosed: false };

beforeEach(() => {
  mocks.pricing = true; mocks.inventory = true; mocks.memberPropertyId = 10; mocks.platformRole = "SuperAdmin";
  mocks.platformPermissions = ["ManagePricing", "ManageAvailability"];
  vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear(); synchronizeCalendarHistoryUser(7);
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  mocks.api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/inventory/bulk-cells/preview")) return { propertyId: 10, items: [], conflicts: [], hasConflicts: false };
    if (url.endsWith("/pricing/bulk-cells")) return [{ id: 1, roomTypeId: 20, date: today, basePrice: JSON.parse(String(init?.body)).basePrice, guestType: JSON.parse(String(init?.body)).guestType, pricingOperationId: operationId }];
    if (init?.method === "POST") return [{ ...day, remainingCapacity: 2, availableCount: 2, inventoryOperationId: operationId }];
    if (url.includes("/pricing?")) return { propertyId: 10, guestType: "Iranian", roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [{ id: 1, roomTypeId: 20, date: today, basePrice: 300000, guestType: "Iranian" }] }] };
    if (url.endsWith("/pricing/history") || url.endsWith("/room-types")) return [];
    if (url === "/site-settings/management") return {};
    if (url === "/owner/properties/10") return { id: 10, hasSeparateForeignPricing: false, extraGuestPrice: 100, childPrice: 100 };
    return { propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 4, inventoryMode: "TypeBasedInventory", days: [day] }] };
  });
  mocks.preview.mockResolvedValue({ propertyId: 10, operationId, canUndo: true, reviewHash: "A".repeat(64), conflicts: [],
    cells: [{ roomTypeId: 20, date: today, restoreRecordExists: true, configuredCapacity: 2, status: "Available", isClosed: false }] });
  mocks.pricingPreview.mockResolvedValue({ propertyId: 10, operationId, canUndo: true, reviewHash: "A".repeat(64), conflicts: [],
    cells: [{ roomTypeId: 20, date: today, guestType: "Iranian", restoreRecordExists: true, basePrice: 300000 }] });
});

async function openView(mode: "پیش‌فرض" | "جدول" | "تقویم") {
  render(<OwnerInventoryGrid propertyId={10} />);
  await screen.findByRole("button", { name: "اتاق تست" });
  fireEvent.click(screen.getByRole("button", { name: `نمایش ${mode}` }));
  if (mode === "تقویم") await waitFor(() => expect((screen.getByRole("button", { name: /اتاق تست،.*موجودی باقی‌مانده ۱$/ }) as HTMLButtonElement).disabled).toBe(false));
  if (mode === "تقویم" && mocks.pricing) await screen.findByText("۳۰۰");
}
function selectDay(mode: "جدول" | "تقویم") {
  fireEvent.click(screen.getByRole("button", { name: mode === "جدول"
    ? `اتاق تست، ${today}، موجودی باقی‌مانده ۱` : /اتاق تست،.*موجودی باقی‌مانده ۱$/ }));
}
function edit(value = "2") {
  fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
  fireEvent.change(screen.getByLabelText("موجودی باقی‌مانده"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
}

async function openCombined(host: "inventory" | "pricing") {
  if (host === "inventory") await openView("تقویم");
  else {
    render(<OwnerPricingGrid propertyId={10} initialRoomTypeId={20} />);
    await waitFor(() => expect((screen.getByRole("button", { name: /اتاق تست،.*نرخ ۳۰۰٬۰۰۰ تومان$/ }) as HTMLButtonElement).disabled).toBe(false));
  }
  return screen.getByRole("button", { name: host === "inventory" ? /اتاق تست،.*موجودی باقی‌مانده ۱$/ : /اتاق تست،.*نرخ ۳۰۰٬۰۰۰ تومان$/ });
}

it.each((["inventory", "pricing"] as const).flatMap(host => (["پیش‌فرض", "جدول", "تقویم"] as const).map(mode => ({ host, mode }))))(
  "uses canonical editing typography in the $host $mode view", async ({ host, mode }) => {
    if (host === "inventory") await openView(mode);
    else {
      render(<OwnerPricingGrid propertyId={10} />);
      await screen.findByRole("button", { name: "اتاق تست" });
      fireEvent.click(screen.getByRole("button", { name: `نمایش ${mode}` }));
    }
    const cell = () => mode === "تقویم"
      ? screen.getByRole("button", { name: host === "inventory" ? /اتاق تست،.*موجودی باقی‌مانده ۱$/ : /اتاق تست،.*نرخ ۳۰۰٬۰۰۰ تومان$/ })
      : mode === "جدول" && host === "inventory"
        ? screen.getByRole("button", { name: `اتاق تست، ${today}، موجودی باقی‌مانده ۱` })
        : [...document.querySelectorAll<HTMLButtonElement>("td > button")].find(button => button.firstElementChild?.textContent?.trim() === (host === "inventory" ? "۱" : "۳۰۰٬۰۰۰"))!;
    await waitFor(() => expect(cell()).toBeTruthy());
    fireEvent.doubleClick(cell());
    expect(screen.getByRole("heading", { name: host === "inventory" ? "ویرایش ظرفیت" : "ویرایش قیمت" }).className).toContain("text-base font-bold leading-6");
    const count = screen.getAllByText("۱ اتاق/روز انتخاب شده").find(element => !element.closest('[aria-hidden="true"]'))!;
    expect(count.className).toContain("text-xs font-medium leading-4");
    expect(screen.getByLabelText(host === "inventory" ? "موجودی باقی‌مانده" : "نرخ اتاق").className).toContain("text-sm font-bold leading-5");
    expect(screen.getByRole("button", { name: "ذخیره" }).className).toContain("text-sm");
    expect(mocks.api.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  },
);

it.each(["inventory", "pricing"] as const)("right-aligns currency/rules and uses the final shared calendar title on %s", async host => {
  await openCombined(host);
  expect(screen.getByText("تقویم نرخ و موجودی")).toBeTruthy();
  expect(screen.queryByText("تقویم آزمایشی نرخ و موجودی")).toBeNull();
  const rules = screen.getByRole("button", { name: /قوانین قیمت مهمانان/ });
  const section = rules.parentElement!;
  expect(section.className).toContain("order-first");
  expect(section.className).toContain("gap-3");
  expect(section.textContent).toContain("واحد قیمت:");
  expect(section.parentElement?.getAttribute("dir")).toBe("rtl");
  fireEvent.click(rules);
  expect(await screen.findByRole("dialog", { name: /قوانین قیمت/ })).toBeTruthy();
});

it("keeps the same inventory history trigger and header footprint while disabling it on the pricing tab", async () => {
  const cell = await openCombined("inventory");
  const trigger = screen.getByRole("button", { name: "تغییرات اخیر" }) as HTMLButtonElement;
  const panelRoot = trigger.parentElement!;
  const classes = trigger.className;
  const panelId = trigger.getAttribute("aria-controls")!;
  fireEvent.doubleClick(cell);
  const modes = screen.getByRole("group", { name: "نوع ویرایش" });
  fireEvent.click(within(modes).getByRole("button", { name: "قیمت" }));
  expect(screen.getByRole("button", { name: "تغییرات اخیر" })).toBe(trigger);
  expect(trigger.parentElement).toBe(panelRoot);
  expect(trigger.className).toBe(classes);
  expect(trigger.disabled).toBe(true);
  expect(document.getElementById(panelId)?.hasAttribute("inert")).toBe(true);
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: "Enter" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "بازگردانی" })).toBeNull();
  fireEvent.click(within(modes).getByRole("button", { name: "ظرفیت" }));
  expect(screen.getByRole("button", { name: "تغییرات اخیر" })).toBe(trigger);
  expect(trigger.className).toBe(classes);
  expect(trigger.disabled).toBe(false);
  fireEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(cell.getAttribute("aria-pressed")).toBe("true");
  expect(mocks.api.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
});

it.each(["inventory", "pricing"] as const)("reuses the combined editor with %s priority, host default and stable tab selection", async host => {
  const cell = await openCombined(host);
  expect(cell.querySelector(`[data-calendar-primary="${host}"]`)?.textContent).toBe(host === "inventory" ? "۱" : "۳۰۰");
  fireEvent.doubleClick(cell);
  const modes = screen.getByRole("group", { name: "نوع ویرایش" });
  const own = within(modes).getByRole("button", { name: host === "inventory" ? "ظرفیت" : "قیمت" });
  const other = within(modes).getByRole("button", { name: host === "inventory" ? "قیمت" : "ظرفیت" });
  expect(own.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(other);
  expect(other.getAttribute("aria-pressed")).toBe("true");
  expect(cell.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(own);
  expect(own.getAttribute("aria-pressed")).toBe("true");
  expect(cell.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  expect(cell.getAttribute("aria-pressed")).toBe("true");
  expect(mocks.api.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
});

it.each(["inventory", "pricing"] as const)("routes cross-editing on %s to one authorized save and the correct history scope", async host => {
  const cell = await openCombined(host); fireEvent.doubleClick(cell);
  const target = host === "inventory" ? "pricing" : "inventory";
  fireEvent.click(within(screen.getByRole("group", { name: "نوع ویرایش" })).getByRole("button", { name: target === "pricing" ? "قیمت" : "ظرفیت" }));
  fireEvent.change(screen.getByLabelText(target === "pricing" ? "نرخ اتاق" : "موجودی باقی‌مانده"), { target: { value: target === "pricing" ? "400000" : "2" } });
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  const committed = () => mocks.api.mock.calls.filter(([url, init]) => init?.method === "POST" && !url.endsWith("/preview"));
  await waitFor(() => expect(committed()).toHaveLength(1));
  expect(committed()[0][0]).toBe(`/owner/properties/10/${target}/bulk-cells`);
  expect(JSON.parse(committed()[0][1].body)).toMatchObject({ items: [{ roomTypeId: 20, date: today }],
    ...(target === "pricing" ? { guestType: "Iranian", basePrice: 400000 } : { remainingCapacity: 2 }) });
  const targetScope = target === "pricing" ? { ...historyScope, calendarType: "pricing" as const, guestType: "Iranian" as const } : historyScope;
  await waitFor(() => expect(readCalendarOperationHistory(targetScope)).toHaveLength(1));
  expect(readCalendarOperationHistory(target === "pricing" ? historyScope : { ...historyScope, calendarType: "pricing", guestType: "Iranian" })).toHaveLength(0);
  await waitFor(() => expect(cell.getAttribute("aria-pressed")).toBe("false"));
});

it.each(["inventory", "pricing"] as const)("does not offer or load the other operation without its independent %s-host permission", async host => {
  mocks.platformRole = "AdminAssistant";
  mocks.pricing = host === "pricing"; mocks.inventory = host === "inventory";
  const cell = await openCombined(host); fireEvent.doubleClick(cell);
  expect(screen.queryByRole("group", { name: "نوع ویرایش" })).toBeNull();
  expect(screen.getByLabelText(host === "pricing" ? "نرخ اتاق" : "موجودی باقی‌مانده")).toBeTruthy();
  expect(screen.queryByLabelText(host === "pricing" ? "موجودی باقی‌مانده" : "نرخ اتاق")).toBeNull();
  expect(mocks.api.mock.calls.some(([url]) => url.includes(host === "pricing" ? "/inventory?" : "/pricing?"))).toBe(false);
});

it("keeps cross-edit selection and values on a failed pricing save", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((url, init) => url.endsWith("/pricing/bulk-cells") ? Promise.reject(new Error("ذخیره آزمایشی ناموفق")) : original(url, init));
  const cell = await openCombined("inventory"); fireEvent.doubleClick(cell);
  fireEvent.click(within(screen.getByRole("group", { name: "نوع ویرایش" })).getByRole("button", { name: "قیمت" }));
  fireEvent.change(screen.getByLabelText("نرخ اتاق"), { target: { value: "400000" } });
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  await screen.findByText("ذخیره آزمایشی ناموفق");
  expect(cell.getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByLabelText("نرخ اتاق") as HTMLInputElement).value).toContain("۴۰۰");
  expect(readCalendarOperationHistory({ ...historyScope, calendarType: "pricing", guestType: "Iranian" })).toHaveLength(0);
});

it("keeps multi-room matrix coordinates through both calendar tabs and one cross-price save", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (url, init) => {
    const result = await original(url, init);
    if (url.includes("/inventory?")) return { ...result, roomTypes: [...result.roomTypes, { ...result.roomTypes[0], roomTypeId: 21, name: "اتاق دوم", days: [{ ...day, roomTypeId: 21 }] }] };
    return result;
  });
  await openView("جدول"); selectDay("جدول");
  fireEvent.click(screen.getByRole("button", { name: `اتاق دوم، ${today}، موجودی باقی‌مانده ۱` }));
  fireEvent.click(screen.getByRole("button", { name: "نمایش تقویم" }));
  await screen.findByText("۳۰۰");
  const first = screen.getByRole("button", { name: /اتاق تست،.*موجودی باقی‌مانده ۱$/ });
  const second = screen.getByRole("button", { name: /اتاق دوم،.*موجودی باقی‌مانده ۱$/ });
  expect(first.getAttribute("aria-pressed")).toBe("true");
  expect(second.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
  fireEvent.click(within(screen.getByRole("group", { name: "نوع ویرایش" })).getByRole("button", { name: "قیمت" }));
  fireEvent.change(screen.getByLabelText("نرخ اتاق"), { target: { value: "400000" } });
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  const priceWrites = () => mocks.api.mock.calls.filter(([url]) => url.endsWith("/pricing/bulk-cells"));
  await waitFor(() => expect(priceWrites()).toHaveLength(1));
  expect(JSON.parse(priceWrites()[0][1].body).items).toEqual([{ roomTypeId: 20, date: today }, { roomTypeId: 21, date: today }]);
  expect(writes()).toHaveLength(0);
  await waitFor(() => expect(first.getAttribute("aria-pressed")).toBe("false"));
  expect(second.getAttribute("aria-pressed")).toBe("false");
});

it("uses the existing foreign guest pricing and history scope from the inventory host", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (url, init) => {
    const result = await original(url, init);
    if (url === "/owner/properties/10") return { ...result, hasSeparateForeignPricing: true };
    if (url.includes("guestType=Foreign")) return { ...result, guestType: "Foreign", roomTypes: result.roomTypes.map((room: { days: object[] }) => ({ ...room, days: room.days.map(date => ({ ...date, guestType: "Foreign" })) })) };
    return result;
  });
  await openCombined("inventory");
  fireEvent.click(screen.getByRole("button", { name: "خارجی" }));
  await waitFor(() => expect(mocks.api.mock.calls.some(([url]) => url.includes("guestType=Foreign"))).toBe(true));
  const cell = await screen.findByRole("button", { name: /اتاق تست،.*موجودی باقی‌مانده ۱$/ });
  await waitFor(() => expect((cell as HTMLButtonElement).disabled).toBe(false));
  fireEvent.doubleClick(cell);
  fireEvent.click(within(screen.getByRole("group", { name: "نوع ویرایش" })).getByRole("button", { name: "قیمت" }));
  mocks.pricingPreview.mockResolvedValue({ propertyId: 10, operationId, canUndo: true, reviewHash: "A".repeat(64), conflicts: [], cells: [{ roomTypeId: 20, date: today, guestType: "Foreign" }] });
  fireEvent.change(screen.getByLabelText("نرخ اتاق"), { target: { value: "400000" } });
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  const scope = { ...historyScope, calendarType: "pricing" as const, guestType: "Foreign" as const };
  await waitFor(() => expect(readCalendarOperationHistory(scope)).toHaveLength(1));
  const write = mocks.api.mock.calls.find(([url]) => url.endsWith("/pricing/bulk-cells"))!;
  expect(JSON.parse(write[1].body).guestType).toBe("Foreign");
  expect(readCalendarOperationHistory({ ...scope, guestType: "Iranian" })).toHaveLength(0);
});

it("does not borrow cross-edit permissions from another property", async () => {
  mocks.platformRole = "AdminAssistant"; mocks.memberPropertyId = 99;
  render(<OwnerPricingGrid propertyId={10} initialRoomTypeId={20} />);
  expect(screen.queryByRole("group", { name: "نوع ویرایش" })).toBeNull();
  expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  await waitFor(() => expect(mocks.api).toHaveBeenCalled());
  expect(mocks.api.mock.calls.some(([url]) => url.includes("/pricing?") || url.includes("/inventory?"))).toBe(false);
});

it("keeps the existing AdminAssistant platform ceiling on both cross-edit permissions", async () => {
  mocks.platformRole = "AdminAssistant"; mocks.platformPermissions = [];
  render(<OwnerPricingGrid propertyId={10} initialRoomTypeId={20} />);
  await waitFor(() => expect(mocks.api).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  expect(mocks.api.mock.calls.some(([url]) => url.includes("/pricing?") || url.includes("/inventory?"))).toBe(false);
});

it("preserves the existing availableCount compatibility fallback without inventing zero capacity", async () => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation(async (url, init) => {
    const result = await original(url, init);
    if (url.includes("/inventory?")) return { ...result, roomTypes: result.roomTypes.map((room: { days: object[] }) => ({ ...room,
      days: room.days.map(date => ({ ...date, remainingCapacity: undefined })) })) };
    return result;
  });
  const cell = await openCombined("inventory");
  expect(cell.querySelector('[data-calendar-primary="inventory"]')?.textContent).toBe("۱");
  fireEvent.doubleClick(cell);
  expect((screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement).value).toBe("۱");
});

it.each(["پیش‌فرض", "جدول", "تقویم"] as const)("renders real %s view and hides dots without changing data or fetching", async mode => {
  await openView(mode);
  expect(screen.getByRole("button", { name: `نمایش ${mode}` }).getAttribute("aria-pressed")).toBe("true");
  if (mode === "جدول") expect(screen.getByRole("table")).toBeTruthy();
  if (mode === "تقویم") expect(screen.getByRole("button", { name: "انتخاب همه" })).toBeTruthy();
  const toggle = screen.getByRole("switch", { name: "نمایش رزروها" });
  expect((toggle as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole("group", { name: "نوع نمایش موجودی" }).parentElement?.contains(toggle)).toBe(false);
  expect(screen.getAllByRole("button", { name: "رزروهای روز" }).length).toBeGreaterThan(0);
  const requests = mocks.api.mock.calls.length;
  fireEvent.click(toggle); expect(screen.queryByRole("button", { name: "رزروهای روز" })).toBeNull();
  fireEvent.click(toggle); expect(screen.getAllByRole("button", { name: "رزروهای روز" }).length).toBeGreaterThan(0);
  expect(mocks.api.mock.calls).toHaveLength(requests);
});

it("shows the handle instruction only in the horizontal inventory range mode", async () => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  await openView("پیش‌فرض");
  const hint = "روی یک سلول کلیک کنید و بازه را با دستگیره‌ها تغییر دهید.";
  expect(screen.getByText(hint)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب تکی" }));
  expect(screen.queryByText(hint)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "انتخاب بازه‌ای" }));
  expect(screen.getByText(hint)).toBeTruthy();
  for (const mode of ["جدول", "تقویم"]) {
    fireEvent.click(screen.getByRole("button", { name: `نمایش ${mode}` }));
    expect(screen.queryByText(hint)).toBeNull();
  }
  fireEvent.click(screen.getByRole("button", { name: "نمایش پیش‌فرض" }));
  expect(screen.getByText(hint)).toBeTruthy();
  expect(writes()).toHaveLength(0);
});

it("hides range-handle help in the mobile single-selection view", async () => {
  await openView("پیش‌فرض");
  expect(screen.queryByText("روی یک سلول کلیک کنید و بازه را با دستگیره‌ها تغییر دهید.")).toBeNull();
});

it("keeps compact inventory select-all reversible, accessible and free of writes", async () => {
  await openView("تقویم");
  const selectAll = screen.getByRole("button", { name: "انتخاب همه" });
  const editableDays = screen.getAllByRole("button", { name: /^اتاق تست،.*موجودی باقی‌مانده/ }).filter(button => !(button as HTMLButtonElement).disabled);
  expect(editableDays.length).toBeGreaterThan(0);
  expect(selectAll.className).toContain("text-primary");
  expect(selectAll.className).toContain("!min-h-7");
  expect(selectAll.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(selectAll);
  expect(selectAll.getAttribute("aria-pressed")).toBe("true");
  expect(editableDays.every(button => button.getAttribute("aria-pressed") === "true")).toBe(true);
  fireEvent.click(selectAll);
  expect(selectAll.getAttribute("aria-pressed")).toBe("false");
  expect(editableDays.every(button => button.getAttribute("aria-pressed") === "false")).toBe(true);
  expect(writes()).toHaveLength(0);
});

it.each(["پیش‌فرض", "جدول", "تقویم"] as const)("toggles pricing reservations in %s without refetching or changing selection", async mode => {
  const original = mocks.api.getMockImplementation()!;
  mocks.api.mockImplementation((url, init) => {
    if (url.includes("/pricing?")) return Promise.resolve({ propertyId: 10, guestType: "Iranian", roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [{ id: 1, date: today, basePrice: 100 }] }] });
    if (url === "/site-settings/management") return Promise.resolve({});
    if (url.endsWith("/room-types") || url.endsWith("/pricing/history")) return Promise.resolve([]);
    if (url.includes("/inventory?")) return original(url, init);
    return Promise.resolve({ id: 10, hasSeparateForeignPricing: false, extraGuestPrice: 100, childPrice: 100 });
  });
  render(<OwnerPricingGrid propertyId={10} />);
  await screen.findByRole("button", { name: "اتاق تست" });
  fireEvent.click(screen.getByRole("button", { name: `نمایش ${mode}` }));
  const toggle = await screen.findByRole("switch", { name: "نمایش رزروها" });
  expect((toggle as HTMLInputElement).checked).toBe(true);
  await waitFor(() => expect(screen.getAllByRole("button", { name: "رزروهای روز" }).length).toBeGreaterThan(0));
  const requests = mocks.api.mock.calls.length;
  fireEvent.click(toggle); expect(screen.queryByRole("button", { name: "رزروهای روز" })).toBeNull();
  fireEvent.click(toggle); expect(screen.getAllByRole("button", { name: "رزروهای روز" }).length).toBeGreaterThan(0);
  expect(mocks.api.mock.calls).toHaveLength(requests);
  expect(writes()).toHaveLength(0);
});

it.each(["جدول", "تقویم"] as const)("edits remaining inventory through existing preview/write/history in %s", async mode => {
  await openView(mode); selectDay(mode); edit();
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(JSON.parse(writes()[0][1].body)).toMatchObject({ remainingCapacity: 2, items: [{ roomTypeId: 20, date: today }] });
  expect(JSON.parse(writes()[0][1].body).basePrice).toBeUndefined();
  await waitFor(() => expect(readCalendarOperationHistory(historyScope)).toHaveLength(1));
  expect(readCalendarOperationHistory(historyScope)[0]).toMatchObject({ operationId, affectedRoomDayCount: 1 });
  await waitFor(() => expect(screen.queryByText("۱ اتاق/روز انتخاب شده")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "تغییرات اخیر" }));
  expect(screen.getByRole("button", { name: "بازگردانی" })).toBeTruthy();
  expect(screen.getByLabelText("ردیف ۱")).toBeTruthy();
});

it("keeps matrix selection when switching to the room calendar", async () => {
  await openView("جدول"); selectDay("جدول");
  fireEvent.click(screen.getByRole("button", { name: "نمایش تقویم" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /اتاق تست،.*موجودی باقی‌مانده ۱$/ }).getAttribute("aria-pressed")).toBe("true"));
  expect(screen.getAllByText("۱ اتاق/روز انتخاب شده").length).toBeGreaterThan(0);
  expect(writes()).toHaveLength(0);
});

it.each(["جدول", "تقویم"] as const)("rejects inventory above the physical ceiling before preview in %s", async mode => {
  await openView(mode); selectDay(mode); edit("5");
  await screen.findByText(mode === "تقویم" ? "موجودی انتخاب‌شده نمی‌تواند بیشتر از ۴ باشد." : "ظرفیت انتخاب‌شده نمی‌تواند بیشتر از ۴ باشد.");
  expect(writes()).toHaveLength(0);
  expect(mocks.api.mock.calls.filter(([url]) => url.endsWith("/inventory/bulk-cells/preview"))).toHaveLength(0);
  expect(screen.getAllByText("۱ اتاق/روز انتخاب شده").length).toBeGreaterThan(0);
});

it.each(["جدول", "تقویم"] as const)("preserves adjustment cancellation, selection and explicit confirmation in %s", async mode => {
  const original = mocks.api.getMockImplementation()!;
  const cell = { roomTypeId: 20, date: today, physicalCapacity: 4, configuredCapacity: 3, claimedCapacity: 3,
    currentRemainingCapacity: 0, requestedRemainingCapacity: 2, maximumRemainingCapacity: 1,
    proposedRemainingCapacity: 1, proposedConfiguredCapacity: 4, hasInventoryRecord: true,
    configuredStatus: "Available", isClosed: false, proposedStatus: "Available", proposedIsClosed: false, isAdjusted: true };
  mocks.api.mockImplementation((url, init) => url.endsWith("/inventory/bulk-cells/preview")
    ? Promise.resolve({ propertyId: 10, requestedRemainingCapacity: 2, reviewHash: "B".repeat(64), items: [cell], conflicts: [cell], hasConflicts: true,
      affectedRoomTypeCount: 1, affectedDateCount: 1, affectedCellCount: 1, conflictingDateCount: 1, conflictingCellCount: 1 }) : original(url, init));
  await openView(mode); selectDay(mode); edit();
  let review = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
  fireEvent.click(within(review).getByRole("button", { name: "انصراف" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "ذخیره" }) as HTMLButtonElement).disabled).toBe(false));
  expect(writes()).toHaveLength(0);
  expect(screen.getAllByText("۱ اتاق/روز انتخاب شده").length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
  review = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
  fireEvent.click(within(review).getByRole("button", { name: "اعمال موجودی مجاز" }));
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(JSON.parse(writes()[0][1].body)).toMatchObject({ confirmAdjustedCapacity: true, adjustmentReviewHash: "B".repeat(64) });
});

it.each((["inventory", "pricing"] as const).flatMap(kind => (["پیش‌فرض", "جدول", "تقویم"] as const).map(mode => ({ kind, mode }))))(
  "opens only one $kind cell in the real $mode page and preserves authoritative save/history", async ({ kind, mode }) => {
    if (kind === "pricing") {
      const original = mocks.api.getMockImplementation()!;
      const pricingDay = { id: 1, roomTypeId: 20, date: today, basePrice: 100, guestType: "Iranian", pricingOperationId: operationId };
      mocks.api.mockImplementation((url, init) => {
        if (url.endsWith("/pricing/bulk-cells")) return Promise.resolve([{ ...pricingDay, basePrice: 250 }]);
        if (url.includes("/pricing?")) return Promise.resolve({ propertyId: 10, guestType: "Iranian", roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [pricingDay] }] });
        if (url === "/site-settings/management") return Promise.resolve({});
        if (url.endsWith("/room-types") || url.endsWith("/pricing/history")) return Promise.resolve([]);
        if (url.includes("/inventory?")) return original(url, init);
        return Promise.resolve({ id: 10, hasSeparateForeignPricing: false, extraGuestPrice: 100, childPrice: 100 });
      });
      mocks.pricingPreview.mockResolvedValue({ propertyId: 10, operationId, canUndo: true, reviewHash: "A".repeat(64), conflicts: [],
        cells: [{ roomTypeId: 20, date: today, guestType: "Iranian", restoreRecordExists: true, basePrice: 100 }] });
      render(<OwnerPricingGrid propertyId={10} />);
      await screen.findByRole("button", { name: "اتاق تست" });
      fireEvent.click(screen.getByRole("button", { name: `نمایش ${mode}` }));
    } else await openView(mode);
    const target = () => {
      if (mode === "تقویم") return screen.getByRole("button", { name: kind === "pricing" ? /اتاق تست،.*نرخ ۱۰۰ تومان$/ : /اتاق تست،.*موجودی باقی‌مانده ۱$/ });
      if (mode === "جدول" && kind === "inventory") return screen.getByRole("button", { name: `اتاق تست، ${today}، موجودی باقی‌مانده ۱` });
      return [...document.querySelectorAll<HTMLButtonElement>("td > button")].find(button => button.firstElementChild?.textContent?.trim() === (kind === "pricing" ? "۱۰۰" : "۱"))!;
    };
    await waitFor(() => expect(target()).toBeTruthy());
    fireEvent.doubleClick(target());
    const save = await screen.findByRole("button", { name: "ذخیره" });
    const financialWrites = () => mocks.api.mock.calls.filter(([url, init]) => init?.method === "POST" && !url.endsWith("/preview"));
    expect(financialWrites()).toHaveLength(0);
    expect(screen.getAllByRole("button", { name: "ذخیره" })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(kind === "pricing" ? "نرخ اتاق" : "موجودی باقی‌مانده"), { target: { value: kind === "pricing" ? "250" : "2" } });
    fireEvent.click(save);
    await waitFor(() => expect(financialWrites()).toHaveLength(1));
    expect(JSON.parse(financialWrites()[0][1].body).items).toEqual([{ roomTypeId: 20, date: today }]);
    const scope = kind === "inventory" ? historyScope : { ...historyScope, calendarType: "pricing" as const, guestType: "Iranian" as const };
    await waitFor(() => expect(readCalendarOperationHistory(scope)).toHaveLength(1));
    expect(readCalendarOperationHistory(scope)[0]).toMatchObject({ operationId, affectedRoomDayCount: 1 });
  },
);

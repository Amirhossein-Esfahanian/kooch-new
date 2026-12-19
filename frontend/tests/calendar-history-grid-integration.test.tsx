import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import dayjs from "dayjs";
import { OwnerInventoryGrid } from "@/components/owner/OwnerInventoryGrid";
import { OwnerPricingGrid } from "@/components/owner/OwnerPricingGrid";
import { synchronizeCalendarHistoryUser, readCalendarOperationHistory } from "@/lib/calendar-operation-history";
import type { CalendarRangeApplyPayload } from "@/components/CalendarRangeGridEditor";
import type { PricingBulkEditDialogProps } from "@/components/pricing/PricingBulkEditDialog";

const mocks = vi.hoisted(() => ({ api: vi.fn(), inventoryPreview: vi.fn(), pricingPreview: vi.fn(), success: vi.fn(), error: vi.fn(), rangeHint: vi.fn() }));
vi.mock("@/components/pricing/PricingBulkEditDialog", () => ({ default: ({ open, onSubmit }: PricingBulkEditDialogProps) => open ?
  <button onClick={() => onSubmit({ startDate: dayjs().format("YYYY-MM-DD"), endDate: dayjs().add(1, "day").format("YYYY-MM-DD"),
    weekdays: ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    roomPrices: [{ roomId: 20, roomLabel: "اتاق تست", basePrice: 100 }, { roomId: 21, roomLabel: "اتاق دوم", basePrice: 200 }] })}>ثبت گروهی آزمایشی</button> : null }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ authenticated: true, loading: false, platformRole: "SuperAdmin", user: { userId: 7 }, propertyMemberships: [] }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(),
  apiRequest: mocks.api, previewInventoryUndo: mocks.inventoryPreview, previewPricingUndo: mocks.pricingPreview }));
vi.mock("@/components/CalendarRangeGridEditor", async original => ({ ...await original<typeof import("@/components/CalendarRangeGridEditor")>(),
  CalendarRangeGridEditor: ({ onApplyRange, onCopyPricing, renderCellOverlay, toolbarEnd, rangeSelectionHint }: { rangeSelectionHint?: React.ReactNode; toolbarEnd?: React.ReactNode; onApplyRange: (payload: CalendarRangeApplyPayload) => unknown; onCopyPricing?: (payload: CalendarRangeApplyPayload) => void; renderCellOverlay?: (row: { roomTypeId: number; label: string; days: { date: string }[] }, date: string) => React.ReactNode }) => {
    mocks.rangeHint(rangeSelectionHint);
    const date = dayjs().format("YYYY-MM-DD");
    const payload = { rowId: 20, startDate: date, endDate: date, value: 3, basePrice: 100, items: [{ rowId: 20, date }], selectionRangeCount: 1 };
    return <>{toolbarEnd}<button onClick={() => onApplyRange(payload)}>ثبت آزمایشی</button>
      {renderCellOverlay?.({ roomTypeId: 20, label: "اتاق تست", days: [] }, date)}
      {onCopyPricing && <button onClick={() => onCopyPricing(payload)}>بازکردن کپی</button>}</>;
  } }));
const inventoryId = "00000000-0000-4000-8000-000000000001";
const pricingId = "00000000-0000-4000-8000-000000000002";
const copyId = "00000000-0000-4000-8000-000000000003";
const baseScope = { userId: 7, propertyId: 10 };
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear(); synchronizeCalendarHistoryUser(7);
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  const date = dayjs().format("YYYY-MM-DD");
  const inventoryDay = { availabilityId: 1, roomTypeId: 20, date, availableCount: 1, remainingCapacity: 1,
    configuredCapacity: 1, claimedCapacity: 0, configuredStatus: "Available", status: "Available", isClosed: false };
  const pricingDay = { id: 1, roomTypeId: 20, date, basePrice: 100, guestType: "Iranian" };
  mocks.api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      if (url.endsWith("/inventory/bulk-cells/preview")) return { propertyId: 10, items: [], conflicts: [], hasConflicts: false };
      if (url.endsWith("/inventory/bulk-cells")) return [{ ...inventoryDay, inventoryOperationId: inventoryId }];
      if (url.endsWith("/pricing/bulk-cells")) return [{ ...pricingDay, pricingOperationId: pricingId }];
      if (url.endsWith("/pricing/copy")) return [{ ...pricingDay, guestType: "Foreign", pricingOperationId: copyId }];
    }
    if (url.includes("/pricing?")) return { propertyId: 10, guestType: "Iranian", roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [pricingDay] }] };
    if (url.includes("/inventory?")) return { propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 4, inventoryMode: "TypeBasedInventory", days: [inventoryDay] }] };
    if (url.endsWith("/room-types") || url.endsWith("/pricing/history")) return [];
    return { id: 10, hasSeparateForeignPricing: true, extraGuestPrice: 100, childPrice: 100 };
  });
  mocks.inventoryPreview.mockImplementation(async (propertyId, operationId) => ({ propertyId, operationId, canUndo: true,
    cells: [{ roomTypeId: 20, date }, { roomTypeId: 20, date }, { roomTypeId: 21, date }], conflicts: [], reviewHash: "A".repeat(64) }));
  mocks.pricingPreview.mockImplementation(async (property, op) => ({ ...await mocks.inventoryPreview(property, op),
    cells: [{ roomTypeId: 20, date, guestType: op === copyId ? "Foreign" : "Iranian" },
      { roomTypeId: 21, date, guestType: op === copyId ? "Foreign" : "Iranian" }] }));
});

it("records committed inventory writes using preview cells rather than returned rows", async () => {
  render(<OwnerInventoryGrid propertyId={10} />);
  const display = screen.getByRole("group", { name: "نوع نمایش موجودی" });
  expect(within(display).getAllByRole("button")).toHaveLength(3);
  expect(within(display).getByRole("button", { name: "نمایش پیش‌فرض" }).getAttribute("aria-pressed")).toBe("true");
  expect((within(display).getByRole("button", { name: "نمایش جدول" }) as HTMLButtonElement).disabled).toBe(false);
  const toggle = screen.getByRole("switch", { name: "نمایش رزروها" });
  expect((toggle as HTMLInputElement).checked).toBe(true);
  await screen.findByRole("button", { name: "ثبت آزمایشی" });
  const dots = document.querySelector<HTMLElement>("[data-calendar-reservation-control]")!;
  expect(dots.hidden).toBe(false);
  const requests = mocks.api.mock.calls.length;
  fireEvent.click(toggle); expect(dots.hidden).toBe(true);
  fireEvent.click(toggle); expect(dots.hidden).toBe(false);
  expect(mocks.api.mock.calls).toHaveLength(requests);
  expect(screen.getByRole("button", { name: "تغییرات اخیر" }).closest("[data-inventory-history-slot]")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "ثبت آزمایشی" }));
  await waitFor(() => expect(readCalendarOperationHistory({ ...baseScope, calendarType: "inventory" })).toHaveLength(1));
  expect(readCalendarOperationHistory({ ...baseScope, calendarType: "inventory" })[0]).toMatchObject({ operationId: inventoryId, affectedRoomDayCount: 2 });
  expect(mocks.inventoryPreview).toHaveBeenCalledWith(10, inventoryId);
  fireEvent.click(screen.getByRole("button", { name: "تغییرات اخیر" }));
  expect(screen.getByRole("region", { name: "تغییرات اخیر تقویم" })).toBeTruthy();
  expect(screen.queryByText("تقویم ظرفیت اتاق‌ها")).toBeNull();
  expect(screen.getByRole("button", { name: "بازگردانی" })).toBeTruthy();
  expect(mocks.rangeHint).toHaveBeenCalledWith("روی یک سلول کلیک کنید و بازه را با دستگیره‌ها تغییر دهید.");
});

it("records pricing writes and price copy in the destination guest scope", async () => {
  render(<OwnerPricingGrid propertyId={10} />);
  fireEvent.click(await screen.findByRole("button", { name: "ثبت آزمایشی" }));
  await waitFor(() => expect(readCalendarOperationHistory({ ...baseScope, calendarType: "pricing", guestType: "Iranian" })).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "بازکردن کپی" }));
  const dialog = await screen.findByRole("alertdialog", { name: "کپی قیمت‌ها" });
  fireEvent.click(within(dialog).getByRole("button", { name: "کپی قیمت‌ها" }));
  await waitFor(() => expect(readCalendarOperationHistory({ ...baseScope, calendarType: "pricing", guestType: "Foreign" })).toHaveLength(1));
  expect(readCalendarOperationHistory({ ...baseScope, calendarType: "pricing", guestType: "Foreign" })[0]).toMatchObject({ operationId: copyId, kind: "pricingCopy", affectedRoomDayCount: 2 });
  expect(mocks.pricingPreview).toHaveBeenCalledWith(10, copyId);
});

it("records a confirmed inventory adjustment, but never a cancelled review", async () => {
  const original = mocks.api.getMockImplementation()!;
  const date = dayjs().format("YYYY-MM-DD");
  const cell = { roomTypeId: 20, date, physicalCapacity: 4, configuredCapacity: 1, claimedCapacity: 1,
    currentRemainingCapacity: 0, requestedRemainingCapacity: 3, maximumRemainingCapacity: 2,
    proposedRemainingCapacity: 2, proposedConfiguredCapacity: 3, hasInventoryRecord: true,
    configuredStatus: "Available", isClosed: false, proposedStatus: "Available", proposedIsClosed: false, isAdjusted: true };
  mocks.api.mockImplementation((url, init) => url.endsWith("/inventory/bulk-cells/preview")
    ? Promise.resolve({ propertyId: 10, requestedRemainingCapacity: 3, reviewHash: "A".repeat(64), items: [cell], conflicts: [cell], hasConflicts: true,
      affectedRoomTypeCount: 1, affectedDateCount: 1, affectedCellCount: 1, conflictingDateCount: 1, conflictingCellCount: 1 }) : original(url, init));
  render(<OwnerInventoryGrid propertyId={10} />); fireEvent.click(await screen.findByRole("button", { name: "ثبت آزمایشی" }));
  let dialog = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
  fireEvent.click(within(dialog).getByRole("button", { name: "انصراف" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "ماه قبل" }) as HTMLButtonElement).disabled).toBe(false));
  expect(readCalendarOperationHistory({ ...baseScope, calendarType: "inventory" })).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "ثبت آزمایشی" }));
  dialog = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
  fireEvent.click(within(dialog).getByRole("button", { name: "اعمال موجودی مجاز" }));
  await waitFor(() => expect(readCalendarOperationHistory({ ...baseScope, calendarType: "inventory" })).toHaveLength(1));
  const writes = mocks.api.mock.calls.filter(([url]) => url.endsWith("/inventory/bulk-cells"));
  expect(writes).toHaveLength(1); expect(JSON.parse(writes[0][1].body)).toMatchObject({ confirmAdjustedCapacity: true, adjustmentReviewHash: "A".repeat(64) });
});

it("records each independently committed room-price bulk operation in reverse order", async () => {
  const original = mocks.api.getMockImplementation()!;
  const otherId = "00000000-0000-4000-8000-000000000004";
  mocks.api.mockImplementation(async (url, init) => {
    const result = await original(url, init);
    if (url.endsWith("/pricing/bulk-cells") && JSON.parse(init.body).items[0].roomTypeId === 21)
      return result.map((row: object) => ({ ...row, roomTypeId: 21, pricingOperationId: otherId }));
    return result;
  });
  render(<OwnerPricingGrid propertyId={10} />);
  await screen.findByRole("button", { name: "ثبت آزمایشی" });
  await waitFor(() => expect((screen.getByRole("button", { name: "قیمت‌گذاری گروهی" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "قیمت‌گذاری گروهی" }));
  fireEvent.click(await screen.findByRole("button", { name: "ثبت گروهی آزمایشی" }));
  await waitFor(() => expect(readCalendarOperationHistory({ ...baseScope, calendarType: "pricing", guestType: "Iranian" })).toHaveLength(2));
  expect(readCalendarOperationHistory({ ...baseScope, calendarType: "pricing", guestType: "Iranian" }).map(item => item.operationId)).toEqual([otherId, pricingId]);
});

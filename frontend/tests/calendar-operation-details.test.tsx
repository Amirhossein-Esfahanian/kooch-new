import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CalendarRecentChanges, type CalendarDetailsContext } from "@/components/owner/CalendarRecentChanges";
import { InventoryRecentChangesPanel } from "@/components/owner/InventoryRecentChangesPanel";
import type { useCalendarOperationHistory } from "@/components/owner/useCalendarOperationHistory";
import type { CalendarOperationDetails, InventoryOperationCellDetails, PricingOperationCellDetails } from "@/lib/owner-api";

const mocks = vi.hoisted(() => ({ inventory: vi.fn(), pricing: vi.fn(), undo: vi.fn(), userId: 7 }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ authenticated: true, loading: false, user: { userId: mocks.userId } }) }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(),
  getInventoryOperationDetails: mocks.inventory, getPricingOperationDetails: mocks.pricing }));
const id = "00000000-0000-4000-8000-000000000001";
const history: ReturnType<typeof useCalendarOperationHistory> = {
  items: [1, 2].map(n => ({ operationId: id.slice(0, -1) + n, kind: "inventoryUpdate", recordedAt: "2026-12-01T10:00:00Z", affectedRoomDayCount: 1 })),
  busy: false, undoing: false, undo: mocks.undo, startWrite: () => null,
};
const inventoryCell: InventoryOperationCellDetails = {
  roomTypeId: 20, currentRoomName: "نام جدید", historicalRoomName: null, date: "2026-12-01", physicalCapacity: 4, claimedCapacity: 1,
  before: { recordExists: false, configuredCapacity: null, remainingCapacity: null, status: null, isClosed: null, minNightsOverride: null, price: null, originalPrice: null },
  after: { recordExists: true, configuredCapacity: 1, remainingCapacity: 0, status: "Available", isClosed: false, minNightsOverride: 0, price: 0, originalPrice: null },
};
function inventory(page = 1): CalendarOperationDetails<InventoryOperationCellDetails> {
  return { operationId: id, propertyId: 10, occurredAtUtc: "2026-12-01T09:30:00Z", operationType: "InventoryUpdate", detailsAvailable: true,
    unavailableReason: null, page, pageSize: 25, totalCount: 26, items: [{ ...inventoryCell, date: page === 1 ? "2026-12-01" : "2026-12-02" }] };
}
function pricing(): CalendarOperationDetails<PricingOperationCellDetails> {
  return { ...inventory(), operationType: "Copy", totalCount: 1, items: [{ roomTypeId: 20, currentRoomName: "نام جدید", historicalRoomName: "نام قدیم",
    date: "2026-12-01", guestType: "Iranian", before: { recordExists: false, basePrice: null }, after: { recordExists: true, basePrice: 0 } }] };
}
function Harness({ propertyId = 10, panel = false, guestType, empty = false }: { propertyId?: number; panel?: boolean; guestType?: "Iranian" | "Foreign"; empty?: boolean }) {
  const context: CalendarDetailsContext = guestType ? { propertyId, calendarType: "pricing", guestType } : { propertyId, calendarType: "inventory" };
  const data = empty ? { ...history, items: [] } : history;
  return <><input aria-label="انتخاب تقویم" defaultValue="انتخاب محفوظ" />{panel
    ? <InventoryRecentChangesPanel history={data} propertyId={propertyId} />
    : <CalendarRecentChanges history={data} context={context} />}</>;
}
const open = () => fireEvent.click(screen.getByRole("button", { name: "جزئیات موجودی، ردیف ۱" }));
beforeEach(() => {
  vi.clearAllMocks(); mocks.userId = 7;
  mocks.inventory.mockImplementation(async (_property, operationId, page) => ({ ...inventory(page), operationId }));
  mocks.pricing.mockResolvedValue(pricing());
});

it("fetches only on activation and exposes keyboard-native dialog buttons for every listed operation", async () => {
  render(<Harness />); expect(mocks.inventory).not.toHaveBeenCalled();
  const buttons = screen.getAllByRole("button", { name: /جزئیات موجودی/ });
  expect(buttons).toHaveLength(2);
  expect(buttons.every(button => button.tagName === "BUTTON" && button.getAttribute("type") === "button" && button.tabIndex === 0)).toBe(true);
  buttons[1].focus(); expect(document.activeElement).toBe(buttons[1]);
  fireEvent.click(buttons[1]); await screen.findByRole("table");
  expect(mocks.inventory).toHaveBeenCalledWith(10, id.slice(0, -1) + "2", 1, expect.any(AbortSignal));
  expect(mocks.undo).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "بازگردانی" })).toBeNull();
});

it("renders authoritative timestamp, historical remaining zero and missing versus existing values", async () => {
  render(<Harness />); open(); const table = await screen.findByRole("table");
  expect(screen.getByText("تغییر موجودی")).toBeTruthy();
  expect(document.querySelector('time[datetime="2026-12-01T09:30:00Z"]')).toBeTruthy();
  expect(within(table).getByText("رکورد وجود نداشت")).toBeTruthy();
  expect(within(table).getByText("باقی‌مانده تاریخی: ۰")).toBeTruthy();
  expect(within(table).getByText("قیمت: ۰")).toBeTruthy();
  expect(within(table).getByText("نام جدید (نام فعلی)")).toBeTruthy();
  expect(within(table).queryByText(/قیمت اولیه/)).toBeNull();
  expect(within(table).queryByText(/ظرفیت تنظیم‌شده|ظرفیت فیزیکی|شناسه اتاق/)).toBeNull();
  const timestamp = document.querySelector('time[datetime="2026-12-01T09:30:00Z"]')!;
  expect(timestamp.children).toHaveLength(2);
  expect(Array.from(timestamp.children).every(child => child.className === "block")).toBe(true);
});

it("renders pricing guest type, exact decimals and current/historical room names without inventing currency", async () => {
  const response = pricing(); response.items[0].after.basePrice = 1200.25;
  mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const table = await screen.findByRole("table");
  expect(within(table).getByText("ایرانی")).toBeTruthy();
  expect(within(table).getByText("۱٬۲۰۰٫۲۵")).toBeTruthy();
  expect(within(table).getByText("نام قدیم")).toBeTruthy();
  expect(within(table).queryByText(/نام جدید/)).toBeNull();
  expect(screen.getByText("کپی نرخ")).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "صفحه‌بندی جزئیات" })).toBeNull();
  expect(mocks.inventory).not.toHaveBeenCalled();
});

it("distinguishes an explicit zero price record from an absent price record", async () => {
  render(<Harness guestType="Iranian" />); open(); const table = await screen.findByRole("table");
  expect(within(table).getByText("۰")).toBeTruthy();
  expect(within(table).getByText("رکورد وجود نداشت")).toBeTruthy();
});

it("paginates through the API and never displays previous-page cells during loading", async () => {
  render(<Harness />); open(); await screen.findByRole("table");
  let respond!: (value: ReturnType<typeof inventory>) => void;
  mocks.inventory.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "صفحه بعد" }));
  expect(screen.queryByRole("table")).toBeNull(); expect(screen.getByRole("status")).toBeTruthy();
  await act(async () => respond(inventory(2)));
  expect(mocks.inventory).toHaveBeenLastCalledWith(10, id, 2, expect.any(AbortSignal));
  expect(document.querySelector('time[datetime="2026-12-02"]')).toBeTruthy();
  expect((screen.getByRole("button", { name: "صفحه بعد" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "صفحه قبل" }));
  await screen.findByRole("table");
  expect(mocks.inventory).toHaveBeenLastCalledWith(10, id, 1, expect.any(AbortSignal));
});

it("shows loading, recoverable server errors and unsupported details without consulting Undo", async () => {
  mocks.inventory.mockRejectedValueOnce(new Error("دسترسی به جزئیات مجاز نیست."));
  render(<Harness />); open(); expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByText("دسترسی به جزئیات مجاز نیست.")).toBeTruthy();
  mocks.inventory.mockResolvedValueOnce({ ...inventory(), detailsAvailable: false, unavailableReason: "اطلاعات تاریخی کامل نیست.", items: [], totalCount: 0 });
  fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" }));
  await screen.findByText("اطلاعات تاریخی کامل نیست.");
  expect(screen.queryByRole("table")).toBeNull(); expect(mocks.undo).not.toHaveBeenCalled();
});

it.each(["property", "user", "guestType"])("aborts and ignores old responses across %s scope changes and return navigation", async change => {
  let respond!: (value: ReturnType<typeof inventory>) => void;
  mocks.inventory.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  const view = render(<Harness />); open();
  const signal = mocks.inventory.mock.calls[0][3] as AbortSignal;
  if (change === "user") mocks.userId = 8;
  view.rerender(<Harness propertyId={change === "property" ? 11 : 10} guestType={change === "guestType" ? "Foreign" : undefined} />);
  expect(signal.aborted).toBe(true); expect(screen.queryByRole("dialog")).toBeNull();
  mocks.userId = 7; view.rerender(<Harness />);
  await act(async () => respond(inventory()));
  expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.queryByRole("table")).toBeNull();
});

it("rejects mismatching response coordinates and guest type", async () => {
  mocks.pricing.mockResolvedValueOnce({ ...pricing(), items: pricing().items.map(cell => ({ ...cell, guestType: "Foreign" })) });
  render(<Harness guestType="Iranian" />); open();
  await screen.findByText("نوع مهمان جزئیات با تقویم انتخاب‌شده مطابقت ندارد.");
  expect(screen.queryByRole("table")).toBeNull();
});

it("preserves panel state and calendar selection during portal interactions and dialog Escape", async () => {
  render(<Harness panel />);
  fireEvent.click(screen.getByRole("button", { name: "تغییرات اخیر" })); open();
  const dialog = await screen.findByRole("dialog"); await screen.findByRole("table");
  fireEvent.pointerDown(dialog);
  expect(screen.getByRole("button", { name: "بستن تغییرات اخیر" }).getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "بستن تغییرات اخیر" }).getAttribute("aria-expanded")).toBe("true");
  expect((screen.getByRole("textbox", { name: "انتخاب تقویم" }) as HTMLInputElement).value).toBe("انتخاب محفوظ");
});

it("right-aligns the exact RTL empty message without changing panel sizing", () => {
  render(<Harness panel empty />); fireEvent.click(screen.getByRole("button", { name: "تغییرات اخیر" }));
  const message = screen.getByText("تغییرات اخیر در این بخش نمایش داده می‌شوند.");
  expect(message.getAttribute("dir")).toBe("rtl"); expect(message.className).toContain("w-full text-right");
});

it("shows only changed inventory fields with remaining capacity first and no forced table width", async () => {
  const response = inventory();
  response.items[0] = { ...inventoryCell, before: { ...inventoryCell.after, remainingCapacity: 0, configuredCapacity: 1 },
    after: { ...inventoryCell.after, remainingCapacity: 2, configuredCapacity: 3 } };
  mocks.inventory.mockResolvedValue(response);
  render(<Harness />); open(); const table = await screen.findByRole("table");
  expect(within(table).getByText("باقی‌مانده تاریخی: ۰")).toBeTruthy();
  expect(within(table).getByText("باقی‌مانده تاریخی: ۲")).toBeTruthy();
  expect(within(table).queryByText(/وضعیت:|حداقل شب:|فروش بسته:|قیمت:|ظرفیت روز:/)).toBeNull();
  expect(table.className).toContain("!min-w-0 table-fixed");
});

it("keeps closure-only changes visible without repeating unchanged capacity", async () => {
  const response = inventory(); response.items[0] = { ...inventoryCell,
    before: inventoryCell.after, after: { ...inventoryCell.after, isClosed: true } };
  mocks.inventory.mockResolvedValue(response);
  render(<Harness />); open(); const table = await screen.findByRole("table");
  expect(within(table).getByText("فروش بسته: خیر")).toBeTruthy();
  expect(within(table).getByText("فروش بسته: بله")).toBeTruthy();
  expect(within(table).queryByText(/باقی‌مانده تاریخی:/)).toBeNull();
});

it("summarizes unique room names only for a complete operation, not a paginated subset", async () => {
  const response = pricing(); response.totalCount = 3;
  response.items = [response.items[0], { ...response.items[0], date: "2026-12-02" },
    { ...response.items[0], roomTypeId: 21, historicalRoomName: null, currentRoomName: "اتاق دوم" }];
  mocks.pricing.mockResolvedValue(response);
  const view = render(<Harness guestType="Iranian" />); open(); await screen.findByRole("table");
  const summary = screen.getByText("نام اتاق‌ها").nextElementSibling!;
  expect(summary.textContent).toBe("نام قدیم، اتاق دوم (نام فعلی)");
  view.unmount(); render(<Harness />); open(); await screen.findByRole("table");
  expect(screen.getByText("فهرست کامل نام اتاق‌ها در پاسخ موجود نیست.")).toBeTruthy();
  expect(mocks.inventory).toHaveBeenCalledTimes(1);
});

it("omits unchanged pricing rows while keeping zero-price changes", async () => {
  const response = pricing(); response.totalCount = 2;
  response.items.push({ ...response.items[0], roomTypeId: 21, historicalRoomName: "اتاق بدون تغییر", date: "2026-12-02", before: { recordExists: true, basePrice: 100 }, after: { recordExists: true, basePrice: 100 } });
  mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const table = await screen.findByRole("table");
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getByText("۰")).toBeTruthy();
  expect(document.querySelector('time[datetime="2026-12-02"]')).toBeNull();
  expect(screen.queryByText(/اتاق بدون تغییر/)).toBeNull();
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CalendarRecentChanges, type CalendarDetailsContext } from "@/components/owner/CalendarRecentChanges";
import { InventoryRecentChangesPanel } from "@/components/owner/InventoryRecentChangesPanel";
import type { useCalendarOperationHistory } from "@/components/owner/useCalendarOperationHistory";
import type { CalendarOperationDetails, InventoryOperationCellDetails, PricingOperationCellDetails } from "@/lib/owner-api";
import { formatCalendarDate } from "@/lib/date-utils";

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
    unavailableReason: null, page, pageSize: 25, totalCount: 1, items: [{ ...inventoryCell, date: page === 1 ? "2026-12-01" : "2026-12-02" }] };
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
const summary = () => screen.findByRole("region", { name: "خلاصه تغییرات" });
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
  fireEvent.click(buttons[1]); await summary();
  expect(mocks.inventory).toHaveBeenCalledWith(10, id.slice(0, -1) + "2", 1, expect.any(AbortSignal));
  expect(mocks.undo).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "بازگردانی" })).toBeNull();
});

it("renders authoritative timestamp, historical remaining zero and missing versus existing values", async () => {
  render(<Harness />); open(); const table = await summary();
  expect(screen.getByText("تغییر موجودی")).toBeTruthy();
  expect(document.querySelector('time[datetime="2026-12-01T09:30:00Z"]')).toBeTruthy();
  expect(within(table).getAllByText("رکورد وجود نداشت").length).toBeGreaterThan(0);
  const capacity = within(table).getByText("ظرفیت قابل فروش").parentElement!;
  expect(within(capacity).getByText("۰")).toBeTruthy();
  const price = within(table).getByText("قیمت").parentElement!;
  expect(within(price).getByText("۰")).toBeTruthy();
  expect(screen.getByText("نام اتاق‌ها").nextElementSibling?.textContent).toBe("نام جدید");
  expect(within(table).queryByRole("list")).toBeNull();
  expect(within(table).queryByText(/قیمت اولیه/)).toBeNull();
  expect(within(table).queryByText(/ظرفیت تنظیم‌شده|ظرفیت فیزیکی|شناسه اتاق/)).toBeNull();
  const timestamp = document.querySelector('time[datetime="2026-12-01T09:30:00Z"]')!;
  expect(timestamp.children).toHaveLength(2);
  expect(Array.from(timestamp.children).every(child => child.className === "block")).toBe(true);
});

it("renders pricing guest type, exact decimals and current/historical room names without inventing currency", async () => {
  const response = pricing(); response.items[0].after.basePrice = 1200.25;
  mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const table = await summary();
  expect(within(table).getByText("نوع مهمان: ایرانی")).toBeTruthy();
  expect(within(table).getByText("۱٬۲۰۰٫۲۵")).toBeTruthy();
  expect(screen.getByText("نام اتاق‌ها").nextElementSibling?.textContent).toBe("نام قدیم");
  expect(within(table).queryByText(/نام جدید/)).toBeNull();
  expect(screen.getByText("کپی نرخ")).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "صفحه‌بندی جزئیات" })).toBeNull();
  expect(mocks.inventory).not.toHaveBeenCalled();
});

it("distinguishes an explicit zero price record from an absent price record", async () => {
  render(<Harness guestType="Iranian" />); open(); const table = await summary();
  expect(within(table).getByText("۰")).toBeTruthy();
  expect(within(table).getByText("رکورد وجود نداشت")).toBeTruthy();
});

it("loads every API page before displaying complete names, dates, counts and transitions", async () => {
  let respond!: (value: ReturnType<typeof inventory>) => void;
  mocks.inventory.mockResolvedValueOnce({ ...inventory(), pageSize: 1, totalCount: 2 })
    .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  render(<Harness />); open();
  await act(async () => {});
  expect(screen.queryByRole("region", { name: "خلاصه تغییرات" })).toBeNull();
  expect(await screen.findByRole("status")).toBeTruthy(); expect(screen.queryByText("نام اتاق‌ها")).toBeNull();
  await act(async () => respond({ ...inventory(2), pageSize: 1, totalCount: 2,
    items: [{ ...inventoryCell, roomTypeId: 21, currentRoomName: "اتاق دوم", date: "2026-12-02" }] }));
  await summary();
  expect(mocks.inventory).toHaveBeenLastCalledWith(10, id, 2, expect.any(AbortSignal));
  expect(screen.getByText("نام اتاق‌ها").nextElementSibling?.textContent).toBe("نام جدید، اتاق دوم");
  expect(screen.getByText("اتاق/روز تغییرکرده:").nextElementSibling?.textContent).toBe("۲");
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("navigation", { name: "صفحه‌بندی جزئیات" })).toBeNull();
  expect(within(await summary()).getAllByRole("region")).toHaveLength(1);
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
  const dialog = await screen.findByRole("dialog"); await summary();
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

it("shows only changed inventory fields in a compact scrollable dialog without a table", async () => {
  const response = inventory();
  response.items[0] = { ...inventoryCell, before: { ...inventoryCell.after, remainingCapacity: 0, configuredCapacity: 1 },
    after: { ...inventoryCell.after, remainingCapacity: 2, configuredCapacity: 3 } };
  mocks.inventory.mockResolvedValue(response);
  render(<Harness />); open(); const content = await summary();
  expect(within(content).getByText("۰")).toBeTruthy();
  expect(within(content).getByText("۲")).toBeTruthy();
  expect(within(content).queryByText(/وضعیت|حداقل شب|فروش بسته|قیمت|ظرفیت روز/)).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
  const dialog = screen.getByRole("dialog");
  expect(dialog.className).toContain("max-w-md");
  expect(dialog.className).toContain("!max-w-[25rem]");
  expect(dialog.querySelector('[data-slot="dialog-body"]')?.className).toContain("max-h-[65vh]");
});

it("keeps closure-only changes visible without repeating unchanged capacity", async () => {
  const response = inventory(); response.items[0] = { ...inventoryCell,
    before: inventoryCell.after, after: { ...inventoryCell.after, isClosed: true } };
  mocks.inventory.mockResolvedValue(response);
  render(<Harness />); open(); const content = await summary();
  expect(within(content).getByText("فروش بسته")).toBeTruthy();
  expect(within(content).getByText("خیر")).toBeTruthy();
  expect(within(content).getByText("بله")).toBeTruthy();
  expect(within(content).queryByText(/ظرفیت قابل فروش/)).toBeNull();
});

it("summarizes unique room names for the complete operation", async () => {
  const response = pricing(); response.totalCount = 3;
  response.items = [response.items[0], { ...response.items[0], date: "2026-12-02" },
    { ...response.items[0], roomTypeId: 21, historicalRoomName: null, currentRoomName: "اتاق دوم" }];
  mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); await summary();
  expect(screen.getByText("نام اتاق‌ها").nextElementSibling?.textContent).toBe("نام قدیم، اتاق دوم");
});

it("omits unchanged pricing rows while keeping zero-price changes", async () => {
  const response = pricing(); response.totalCount = 2;
  response.items.push({ ...response.items[0], roomTypeId: 21, historicalRoomName: "اتاق بدون تغییر", date: "2026-12-02", before: { recordExists: true, basePrice: 100 }, after: { recordExists: true, basePrice: 100 } });
  mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const content = await summary();
  expect(within(content).getAllByRole("region")).toHaveLength(1);
  expect(within(content).getByText("۰")).toBeTruthy();
  expect(screen.queryByText(/اتاق بدون تغییر/)).toBeNull();
});

it("groups identical prices and keeps exact room/date associations across month and year boundaries", async () => {
  const response = pricing();
  const base = { ...response.items[0], before: { recordExists: true, basePrice: 100 }, after: { recordExists: true, basePrice: 200 } };
  response.items = [
    { ...base, date: "2026-12-30" }, { ...base, date: "2026-12-31" }, { ...base, date: "2027-01-01" },
    { ...base, roomTypeId: 21, historicalRoomName: "اتاق دوم", date: "2027-01-03" },
    { ...base, roomTypeId: 21, historicalRoomName: "اتاق دوم", date: "2027-01-04", after: { recordExists: true, basePrice: 300 } },
  ];
  response.totalCount = response.items.length; mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const content = await summary();
  const groups = within(content).getAllByRole("region"); expect(groups).toHaveLength(2);
  const rows = within(groups[0]).getAllByRole("listitem"); expect(rows).toHaveLength(2);
  expect(rows[0].textContent).toBe(`نام قدیم: ${formatCalendarDate("2026-12-30", "jalali", "")} تا ${formatCalendarDate("2027-01-01", "jalali", "")}`);
  expect(rows[1].textContent).toBe(`اتاق دوم: ${formatCalendarDate("2027-01-03", "jalali", "")}`);
  expect(within(groups[0]).getByText("۲۰۰")).toBeTruthy();
  expect(within(groups[1]).getByText("۳۰۰")).toBeTruthy();
  expect(within(groups[1]).getByRole("listitem").textContent).toBe(`اتاق دوم: ${formatCalendarDate("2027-01-04", "jalali", "")}`);
  expect(screen.getByText("اتاق/روز تغییرکرده:").nextElementSibling?.textContent).toBe("۵");
});

it("does not combine nonconsecutive dates or turn sparse room/date selections into a rectangle", async () => {
  const response = pricing(); const base = response.items[0];
  response.items = [{ ...base, date: "2026-12-01" }, { ...base, date: "2026-12-03" },
    { ...base, roomTypeId: 21, historicalRoomName: "اتاق دوم", date: "2026-12-02" }];
  response.totalCount = 3; mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const content = await summary();
  const rows = within(content).getAllByRole("listitem");
  expect(rows[0].textContent).toBe(`نام قدیم: ${formatCalendarDate("2026-12-01", "jalali", "")}، ${formatCalendarDate("2026-12-03", "jalali", "")}`);
  expect(rows[1].textContent).toBe(`اتاق دوم: ${formatCalendarDate("2026-12-02", "jalali", "")}`);
  expect(screen.getByText("اتاق/روز تغییرکرده:").nextElementSibling?.textContent).toBe("۳");
});

it.each(["error", "incomplete", "duplicate", "changed metadata"])("does not show partial summaries when a later page has %s", async failure => {
  const first = { ...inventory(), pageSize: 1, totalCount: 2 };
  const second = { ...inventory(2), pageSize: 1, totalCount: 2 };
  if (failure === "duplicate") second.items = first.items;
  if (failure === "incomplete") second.items = [];
  if (failure === "changed metadata") second.occurredAtUtc = "2026-12-01T10:30:00Z";
  mocks.inventory.mockResolvedValueOnce(first);
  if (failure === "error") mocks.inventory.mockRejectedValueOnce(new Error("خطای دریافت صفحه بعد"));
  else mocks.inventory.mockResolvedValueOnce(second);
  render(<Harness />); open(); await screen.findByRole("alert");
  expect(screen.queryByRole("region", { name: "خلاصه تغییرات" })).toBeNull();
  expect(screen.queryByText("نام اتاق‌ها")).toBeNull(); expect(mocks.inventory).toHaveBeenCalledTimes(2);
  mocks.inventory.mockImplementation(async (_property, operationId) => ({ ...inventory(), operationId }));
  fireEvent.click(screen.getByRole("button", { name: "تلاش دوباره" })); await summary();
  expect(mocks.inventory).toHaveBeenLastCalledWith(10, id, 1, expect.any(AbortSignal));
});

it("aborts a pending later page on scope change without exposing the partial operation", async () => {
  let respond!: (value: ReturnType<typeof inventory>) => void;
  mocks.inventory.mockResolvedValueOnce({ ...inventory(), pageSize: 1, totalCount: 2 })
    .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
  const view = render(<Harness />); open(); await screen.findByRole("status");
  expect(mocks.inventory).toHaveBeenCalledTimes(2);
  const signal = mocks.inventory.mock.calls[1][3] as AbortSignal;
  view.rerender(<Harness propertyId={11} />); expect(signal.aborted).toBe(true);
  await act(async () => respond({ ...inventory(2), pageSize: 1, totalCount: 2 }));
  expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.queryByText("نام اتاق‌ها")).toBeNull();
});

it.each([undefined, "Iranian"] as const)("uses contextual titles and balanced RTL metadata for %s", async guestType => {
  render(<Harness guestType={guestType} />); open(); await summary();
  const dialog = screen.getByRole("dialog", { name: guestType ? "جزئیات تغییر قیمت" : "جزئیات تغییر ظرفیت" });
  const date = within(dialog).getByText("زمان ثبت").parentElement!;
  const metadata = date.parentElement!;
  expect(metadata.className).toContain("grid grid-cols-2");
  expect(Array.from(metadata.children).map(child => child.firstElementChild?.textContent)).toEqual(["زمان ثبت", "نوع عملیات", "نام اتاق‌ها", "تاریخ‌های تغییر"]);
  expect(dialog.getAttribute("dir")).toBeNull();
  expect(dialog.closest('[dir="rtl"]')).toBeTruthy();
  expect(date.querySelector("time")?.children).toHaveLength(2);
  expect(dialog.querySelector('[data-slot="dialog-footer"]')?.className).toContain("!py-2");
  expect(screen.queryByText(/\(نام فعلی\)/)).toBeNull();
  const note = "برای اتاق‌های فاقد نام تاریخی، نام فعلی نمایش داده شده است.";
  expect(screen.queryAllByText(note)).toHaveLength(guestType ? 0 : 1);
});

it("centers before on the right, a leftward arrow, and after on the left with neutral semantic emphasis", async () => {
  const response = inventory(); response.items[0] = { ...inventoryCell,
    before: { ...inventoryCell.after, remainingCapacity: 1 }, after: { ...inventoryCell.after, remainingCapacity: 3 } };
  mocks.inventory.mockResolvedValue(response);
  render(<Harness />); open(); const content = await summary();
  const transition = within(content).getByText("ظرفیت قابل فروش").nextElementSibling!;
  expect(transition.getAttribute("dir")).toBe("rtl"); expect(transition.className).toContain("text-center");
  expect(transition.children).toHaveLength(3);
  expect(transition.children[0].textContent).toBe("قبل۱");
  expect(transition.children[2].textContent).toBe("بعد۳");
  expect(transition.children[1].getAttribute("aria-hidden")).toBe("true");
  expect(transition.children[1].className).toContain("before:left-0");
  expect(within(content).getByText("۱").className).toContain("text-muted-foreground");
  expect(within(content).getByText("۳").className).toContain("text-foreground");
  const count = screen.getByText("اتاق/روز تغییرکرده:").parentElement!;
  expect(content.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(content).queryByRole("list")).toBeNull();
});

it("omits duplicated associations only when a uniform transition applies to identical date sets", async () => {
  const response = pricing(); const base = response.items[0];
  response.items = [base, { ...base, date: "2026-12-02" }, { ...base, roomTypeId: 21, historicalRoomName: "اتاق دوم" },
    { ...base, roomTypeId: 21, historicalRoomName: "اتاق دوم", date: "2026-12-02" }];
  response.totalCount = 4; mocks.pricing.mockResolvedValue(response);
  render(<Harness guestType="Iranian" />); open(); const content = await summary();
  expect(within(content).queryByRole("list")).toBeNull();
  expect(screen.getByText("نام اتاق‌ها").nextElementSibling?.textContent).toBe("نام قدیم، اتاق دوم");
  expect(screen.getByText("اتاق/روز تغییرکرده:").nextElementSibling?.textContent).toBe("۴");
});

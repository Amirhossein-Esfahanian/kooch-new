import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import dayjs from "dayjs";
import { OwnerInventoryGrid } from "@/components/owner/OwnerInventoryGrid";
import { OwnerPricingGrid } from "@/components/owner/OwnerPricingGrid";
import { CalendarRangeGridEditor } from "@/components/CalendarRangeGridEditor";
import { InventoryAdjustmentReview, remainingInventoryRequest, requiresBulkCalendarConfirmation, useInventoryAdjustmentReview } from "@/components/owner/InventoryAdjustmentReview";
import { ApiRequestError, type InventoryAdjustmentPreview, type InventoryDayResponse } from "@/lib/owner-api";
import { isOutlierPrice } from "@/components/pricing/PricingWarnings";

const mocks = vi.hoisted(() => ({ api: vi.fn(), push: vi.fn() }));
vi.mock("@/components/auth/AuthSessionProvider", () => ({ useAuthSession: () => ({ authenticated: false, propertyMemberships: [] }) }));
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: mocks.api }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/currency", async original => ({ ...await original<typeof import("@/lib/currency")>(), useSiteCurrencyLabel: () => "تومان" }));

const date = "2035-04-01";
const items = [{ roomTypeId: 20, date }, { roomTypeId: 20, date: "2035-04-02" }];
function day(overrides: Partial<InventoryDayResponse> = {}): InventoryDayResponse {
  return { availabilityId: 1, roomTypeId: 20, date, availableCount: 0, remainingCapacity: 0,
    configuredCapacity: 1, configuredStatus: "Available", claimedCapacity: 1, isClosed: false, status: "Unavailable", ...overrides };
}
function preview(conflicts = true, hash = "a".repeat(64)): InventoryAdjustmentPreview {
  const cells = items.map((item, index) => ({ ...item, physicalCapacity: 4, configuredCapacity: 1,
    claimedCapacity: index, currentRemainingCapacity: 1, requestedRemainingCapacity: 4,
    maximumRemainingCapacity: 4 - index, proposedRemainingCapacity: 4 - index,
    proposedConfiguredCapacity: 4, hasInventoryRecord: true, configuredStatus: "Available" as const,
    isClosed: false, proposedStatus: "Available" as const, proposedIsClosed: false, isAdjusted: conflicts && index === 1 }));
  return { propertyId: 10, requestedRemainingCapacity: 4, reviewHash: hash, items: cells,
    conflicts: conflicts ? [cells[1]] : [], hasConflicts: conflicts, affectedRoomTypeCount: 1,
    affectedDateCount: 2, affectedCellCount: 2, conflictingDateCount: conflicts ? 1 : 0, conflictingCellCount: conflicts ? 1 : 0 };
}
const writes = () => mocks.api.mock.calls.filter(([url]) => url.endsWith("/bulk-cells"));
function ReviewHarness({ confirm, protectiveWarning }: { confirm?: () => boolean | Promise<boolean>; protectiveWarning?: string } = {}) {
  const update = useInventoryAdjustmentReview(10);
  const [result, setResult] = useState("انتخاب محفوظ");
  return <><button onClick={async () => {
    const saved = await update.save(remainingInventoryRequest(items, 4), confirm ? { confirm, protectiveWarning } : undefined);
    if (saved) setResult(`ذخیره ${saved[0].remainingCapacity}`);
  }}>ثبت</button><span>{result}</span><InventoryAdjustmentReview review={update.review} onResolve={update.resolve} roomNames={new Map([[20, "اتاق تست"]])} /></>;
}

beforeEach(() => {
  mocks.api.mockReset();
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
});

describe("management remaining inventory", () => {
  it.each([false, true])("reviews a zero proposal for a fully booked single cell (compact=%s)", async compact => {
    const today = dayjs().format("YYYY-MM-DD");
    const cell = { ...preview().conflicts[0], date: today, physicalCapacity: 2, configuredCapacity: 2,
      claimedCapacity: 2, requestedRemainingCapacity: 1, maximumRemainingCapacity: 0,
      currentRemainingCapacity: 0, proposedRemainingCapacity: 0, proposedConfiguredCapacity: 2 };
    const proposal = { ...preview(), requestedRemainingCapacity: 1, items: [cell], conflicts: [cell], affectedDateCount: 1, affectedCellCount: 1 };
    mocks.api.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/preview")) return Promise.resolve(proposal);
      if (init?.method) return Promise.resolve([day({ date: today, configuredCapacity: 2, claimedCapacity: 2 })]);
      if (url.endsWith("/room-types") || url.endsWith("/pricing/history")) return Promise.resolve([]);
      if (url.includes("/pricing?")) return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [{ id: 1, date: today, basePrice: 100 }] }] });
      if (url.includes("/inventory?")) {
        const { searchParams } = new URL(url, "http://test");
        const from = dayjs(searchParams.get("from")!); const to = dayjs(searchParams.get("to")!);
        return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 2, inventoryMode: "TypeBasedInventory",
          days: Array.from({ length: to.diff(from, "day") + 1 }, (_, index) => day({ date: from.add(index, "day").format("YYYY-MM-DD"), configuredCapacity: 2, claimedCapacity: 2 })) }] });
      }
      return Promise.resolve({ id: 10, hasSeparateForeignPricing: false, childPrice: 100, extraGuestPrice: 100 });
    });
    render(compact ? <OwnerPricingGrid propertyId={10} initialRoomTypeId={20} /> : <OwnerInventoryGrid propertyId={10} />);
    if (compact) fireEvent.click(await screen.findByRole("button", { name: /اتاق تست،.*۱۰۰ تومان/ }));
    else {
      await screen.findByRole("button", { name: "اتاق تست" });
      fireEvent.click(screen.getAllByRole("button", { name: "۰" }).find(button => !(button as HTMLButtonElement).disabled)!);
    }
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    if (compact) fireEvent.click(screen.getByRole("button", { name: "ظرفیت" }));
    expect((screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement).max).toBe("2");
    fireEvent.change(screen.getByLabelText("موجودی باقی‌مانده"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    const dialog = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
    expect(writes()).toHaveLength(0);
    expect(within(dialog).getByText("تعدیل پیشنهادی")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "اعمال موجودی مجاز" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(JSON.parse(writes()[0][1].body)).toMatchObject({ remainingCapacity: 1, confirmAdjustedCapacity: true, adjustmentReviewHash: proposal.reviewHash });
    await waitFor(() => expect(screen.queryByText(/اتاق\/روز انتخاب شده/)).toBeNull());
    expect(document.querySelector('[data-calendar-selected="true"]')).toBeNull();
  });
  it("excludes a directly deselected row cell from inventory preview and confirmed write scope", async () => {
    mocks.api.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/preview")) return Promise.resolve(preview(false));
      if (init?.method) return Promise.resolve([day()]);
      const { searchParams } = new URL(url, "http://test");
      const from = dayjs(searchParams.get("from")!); const to = dayjs(searchParams.get("to")!);
      return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 4, inventoryMode: "TypeBasedInventory",
        days: Array.from({ length: to.diff(from, "day") + 1 }, (_, index) => day({ date: from.add(index, "day").format("YYYY-MM-DD"), claimedCapacity: 0 })) }] });
    });
    render(<OwnerInventoryGrid propertyId={10} />);
    await screen.findByRole("button", { name: "اتاق تست" });
    fireEvent.click(screen.getByRole("button", { name: "ماه بعد" }));
    await waitFor(() => expect(mocks.api.mock.calls.filter(([url]) => url.includes("/inventory?")).length).toBe(2));
    await waitFor(() => expect(screen.queryByText("در حال بارگذاری موجودی...")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "اتاق تست" }));
    const cells = [...document.querySelectorAll<HTMLTableCellElement>('td[data-calendar-selected="true"]')];
    expect(cells.length).toBeGreaterThan(1);
    const excluded = cells[Math.floor(cells.length / 2)];
    const expected = cells.filter(cell => cell !== excluded).length;
    fireEvent.click(excluded.querySelector("button")!);
    expect(excluded.dataset.calendarSelected).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    const protective = await screen.findByRole("alertdialog", { name: "تغییر گروهی ظرفیت" });
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(protective).getByRole("button", { name: "تایید و ذخیره" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const previewCall = mocks.api.mock.calls.find(([url]) => url.endsWith("/preview"))!;
    const previewBody = JSON.parse(previewCall[1].body);
    const writeBody = JSON.parse(writes()[0][1].body);
    expect(previewBody.items).toHaveLength(expected);
    expect(writeBody.items).toEqual(previewBody.items);
    expect(new Set(writeBody.items.map((item: { date: string }) => item.date)).size).toBe(expected);
  });
  it.each([[4, 1, 0, 3], [10, 2, 0, 2], [10, 2, 4, 2], [4, 1, 2, 0]])("edits physical %i claimed %i from remaining %i to %i", async (physical, claimed, initial, remaining) => {
    mocks.api.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/preview")) return Promise.resolve(preview(false));
      if (init?.method) return Promise.resolve([day({ date: JSON.parse(init.body as string).items[0].date, remainingCapacity: remaining, availableCount: remaining, status: "Available" })]);
      const { searchParams } = new URL(url, "http://test");
      const from = dayjs(searchParams.get("from")!);
      const to = dayjs(searchParams.get("to")!);
      return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: physical, inventoryMode: "TypeBasedInventory",
        days: Array.from({ length: to.diff(from, "day") + 1 }, (_, index) => day({ date: from.add(index, "day").format("YYYY-MM-DD"), claimedCapacity: claimed, configuredCapacity: claimed + initial, remainingCapacity: initial, availableCount: initial })) }] });
    });
    render(<OwnerInventoryGrid propertyId={10} />);
    await screen.findByRole("button", { name: "اتاق تست" });
    fireEvent.click(screen.getAllByRole("button", { name: initial.toLocaleString("fa-IR") }).find(button => !(button as HTMLButtonElement).disabled)!);
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    const input = screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement;
    expect(input.disabled).toBe(false);
    expect(input.value).toBe(initial.toLocaleString("fa-IR"));
    expect(input.max).toBe(String(physical));
    expect(mocks.api.mock.calls.some(([, init]) => init?.method)).toBe(false);
    fireEvent.change(input, { target: { value: String(remaining) } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const body = JSON.parse(writes()[0][1].body);
    expect(body.remainingCapacity).toBe(remaining);
    if (remaining > 0) expect(body.isClosed).toBe(false);
    else expect(body).not.toHaveProperty("isClosed");
    expect(body).not.toHaveProperty("availableCount");
    await waitFor(() => expect(document.querySelector('[data-calendar-selected="true"]')).toBeNull());
    expect(screen.getAllByRole("button", { name: String(remaining).replace(/\d/g, digit => "۰۱۲۳۴۵۶۷۸۹"[+digit]) }).length).toBeGreaterThan(0);
  });

  it("keeps exhausted cells editable, validates one-cell maximum, preserves selection on cancel", async () => {
    const apply = vi.fn().mockResolvedValue(false);
    render(<CalendarRangeGridEditor remainingInventory days={[{ date, label: "۱", weekday: "شنبه" }]}
      rows={[{ id: 20, label: "اتاق تست", totalInventory: 4 }]} mode="inventory" valueLabel="موجودی باقی‌مانده"
      getCellValue={() => day()} renderCell={() => <span>روز تکمیل ظرفیت</span>}
      maxValueResolver={() => 4} onApplyRange={apply} />);
    fireEvent.click(screen.getByText("روز تکمیل ظرفیت"));
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    const input = screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement;
    expect(input.disabled).toBe(false);
    fireEvent.change(input, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByText("ظرفیت وارد شده برای برخی اتاق‌ها معتبر نیست")).toBeTruthy();
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    expect(document.querySelector('[data-calendar-selected="true"]')).toBeTruthy();
  });

  it("preserves inquiry/closure unless positive reopening is explicitly saved; zero and external reductions are numeric remaining", () => {
    expect(remainingInventoryRequest(items, 0)).toEqual({ items, remainingCapacity: 0 });
    expect(remainingInventoryRequest(items, 0, "OnRequest")).toEqual({ items, remainingCapacity: 0, isClosed: false, status: "OnRequest" });
    expect(remainingInventoryRequest(items, 2)).toEqual({ items, remainingCapacity: 2, isClosed: false });
    expect(remainingInventoryRequest(items, 2, "OnRequest")).toEqual({ items, remainingCapacity: 2, isClosed: false, status: "OnRequest" });
  });

  it("initializes a closed inquiry record from remaining and configured mode, never from effective status", () => {
    render(<CalendarRangeGridEditor remainingInventory days={[{ date, label: "۱", weekday: "شنبه" }]}
      rows={[{ id: 20, label: "اتاق تست", totalInventory: 4 }]} mode="inventory" valueLabel="موجودی باقی‌مانده"
      getCellValue={() => day({ remainingCapacity: 2, configuredStatus: "OnRequest", isClosed: true })}
      renderCell={() => <span>فروش بسته</span>} onApplyRange={vi.fn()} statusOptions={[{ value: "Available", label: "موجود" }, { value: "OnRequest", label: "نیازمند استعلام" }]} />);
    fireEvent.click(screen.getByText("فروش بسته"));
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    expect((screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement).value).toBe("۲");
    expect(screen.getByRole("button", { name: "نیازمند استعلام" }).className).toContain("bg-primary");
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it("keeps missing dates at zero without any write on selection", () => {
    render(<CalendarRangeGridEditor remainingInventory days={[{ date, label: "۱", weekday: "شنبه" }]}
      rows={[{ id: 20, label: "اتاق تست" }]} mode="inventory" valueLabel="موجودی باقی‌مانده"
      getCellValue={() => day({ availabilityId: null, remainingCapacity: 0 })}
      renderCell={() => <span>تنظیم نشده</span>} onApplyRange={vi.fn()} />);
    fireEvent.click(screen.getByText("تنظیم نشده"));
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    expect((screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement).value).toBe("۰");
    expect(mocks.api).not.toHaveBeenCalled();
  });

  it.each([["admin", "NamedRooms"], ["owner", "TypeBasedInventory"]] as const)("uses the same remaining contract in %s compact %s calendar", async (context, mode) => {
    const today = dayjs().format("YYYY-MM-DD");
    mocks.api.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/preview")) return Promise.resolve(preview(false));
      if (init?.method) return Promise.resolve([day({ date: today, remainingCapacity: 3, availableCount: 3, status: "OnRequest" })]);
      if (url.endsWith("/room-types") || url.endsWith("/pricing/history")) return Promise.resolve([]);
      if (url.includes("/pricing?")) return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", days: [{ id: 1, date: today, basePrice: 100 }] }] });
      if (url.includes("/inventory?")) return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 4, inventoryMode: mode,
        days: [day({ date: today, configuredStatus: "OnRequest", isClosed: true })] }] });
      return Promise.resolve({ id: 10, hasSeparateForeignPricing: false, childPrice: 100, extraGuestPrice: 100 });
    });
    render(<OwnerPricingGrid propertyId={10} context={context} initialRoomTypeId={20} />);
    const cell = await screen.findByRole("button", { name: /اتاق تست،.*۱۰۰ تومان/ });
    fireEvent.click(cell);
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    fireEvent.click(screen.getByRole("button", { name: "ظرفیت" }));
    const input = screen.getByLabelText("موجودی باقی‌مانده") as HTMLInputElement;
    expect(input.value).toBe("۰");
    expect(input.max).toBe("4");
    expect(input.disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "ناموجود" })).toBeNull();
    expect(screen.getByRole("button", { name: "نیازمند استعلام" }).className).toContain("bg-primary");
    expect(writes()).toHaveLength(0);
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(JSON.parse(writes()[0][1].body)).toEqual({ items: [{ roomTypeId: 20, date: today }], remainingCapacity: 3, isClosed: false });
    await waitFor(() => expect(screen.queryByLabelText("موجودی باقی‌مانده")).toBeNull());
    expect(screen.getByText("۳/۴")).toBeTruthy();
  });

  it.each(["admin", "owner"] as const)("preserves the server property permission failure for %s without writing", async context => {
    mocks.api.mockRejectedValue(new ApiRequestError("دسترسی ندارید", 403));
    render(<OwnerInventoryGrid context={context} propertyId={10} />);
    await screen.findAllByText("دسترسی ندارید");
    expect(writes()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  });
});

describe("atomic inventory adjustment review UI", () => {
  it("makes historical correction explicit even when the requested remaining value needs no clamp", async () => {
    const proposal = preview();
    Object.assign(proposal.conflicts[0], { physicalCapacity: 5, maximumRemainingCapacity: 4, configuredCapacity: 0, claimedCapacity: 1, proposedRemainingCapacity: 4,
      proposedConfiguredCapacity: 5, requiresCorrection: true });
    mocks.api.mockResolvedValue(proposal);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByText("ثبت"));
    const dialog = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
    expect(within(dialog).getByText(/فقط با تأیید شما و بدون تغییر رزروها/)).toBeTruthy();
    expect(within(dialog).getByText("ظرفیت تنظیم‌شدهٔ فعلی: ۰")).toBeTruthy();
    expect(within(dialog).getByText("اصلاح ظرفیت تنظیم‌شده به ۵")).toBeTruthy();
    expect(within(dialog).getAllByRole("row")).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole("button", { name: "انصراف" }));
    expect(writes()).toHaveLength(0);
  });
  it.each([[19, true], [20, false], [400, false], [401, true]])("preserves suspicious-price boundary %i", (price, expected) => {
    expect(isOutlierPrice(price, { minimum: 100, maximum: 100 })).toBe(expected);
    expect(isOutlierPrice(price, { minimum: null, maximum: null })).toBe(false);
  });
  it.each([[14, 3, false], [15, 1, true], [1, 4, true], [0, 1, false]])("preserves historical %i day / %i range thresholds", (days, ranges, expected) => {
    const selection = Array.from({ length: days }, (_, index) => ({ rowId: 20, date: dayjs(date).add(index, "day").format("YYYY-MM-DD") }));
    expect(requiresBulkCalendarConfirmation({ items: selection, selectionRangeCount: ranges })).toBe(expected);
    expect(requiresBulkCalendarConfirmation({ items: selection.flatMap(item => [item, { ...item, rowId: 21 }]), selectionRangeCount: ranges })).toBe(expected);
  });

  it("keeps conflict-free protective confirmation pending before writes and supports cancellation", async () => {
    let resolve!: (value: boolean) => void;
    const confirm = vi.fn(() => new Promise<boolean>(accept => { resolve = accept; }));
    mocks.api.mockResolvedValue(preview(false));
    render(<ReviewHarness confirm={confirm} protectiveWarning="تغییر بزرگ" />);
    fireEvent.click(screen.getByText("ثبت"));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText("ثبت"));
    expect(writes()).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => resolve(false));
    expect(writes()).toHaveLength(0);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("combines the protective warning and conflict-only review, preserving the complete request and hash", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    const proposal = preview();
    mocks.api.mockResolvedValueOnce(proposal).mockResolvedValueOnce([day({ remainingCapacity: 3 })]);
    render(<ReviewHarness confirm={confirm} protectiveWarning="هشدار تغییر گسترده" />);
    fireEvent.click(screen.getByText("ثبت"));
    const dialog = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
    expect(within(dialog).getByText("هشدار تغییر گسترده")).toBeTruthy();
    expect(within(dialog).getAllByRole("row")).toHaveLength(2);
    expect(within(dialog).getByText("سلول‌های بدون تعارض، موجودی درخواستی اولیه را دریافت می‌کنند.")).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled(); expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "اعمال موجودی مجاز" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(JSON.parse(writes()[0][1].body)).toEqual({ ...remainingInventoryRequest(items, 4), confirmAdjustedCapacity: true, adjustmentReviewHash: proposal.reviewHash });
    expect(proposal.items).toHaveLength(2);
  });

  it.each([false, true])("keeps large inventory protection in the real calendar (conflicts=%s)", async conflict => {
    mocks.api.mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/preview")) {
        const proposal = preview(conflict);
        const requested = JSON.parse(init!.body as string).items as { roomTypeId: number; date: string }[];
        proposal.items = requested.map((item, index) => ({ ...proposal.items[Math.min(index, 1)], ...item }));
        proposal.conflicts = conflict ? [proposal.items[1]] : [];
        proposal.affectedDateCount = requested.length; proposal.affectedCellCount = requested.length;
        return Promise.resolve(proposal);
      }
      if (init?.method) return Promise.resolve([day()]);
      const { searchParams } = new URL(url, "http://test");
      const from = dayjs(searchParams.get("from")!); const to = dayjs(searchParams.get("to")!);
      return Promise.resolve({ propertyId: 10, roomTypes: [{ roomTypeId: 20, name: "اتاق تست", totalInventory: 4, inventoryMode: "TypeBasedInventory",
        days: Array.from({ length: to.diff(from, "day") + 1 }, (_, index) => day({ date: from.add(index, "day").format("YYYY-MM-DD"), claimedCapacity: 0 })) }] });
    });
    render(<OwnerInventoryGrid propertyId={10} />);
    await screen.findByRole("button", { name: "اتاق تست" });
    fireEvent.click(screen.getByRole("button", { name: "ماه بعد" }));
    await waitFor(() => expect(mocks.api.mock.calls.filter(([url]) => url.includes("/inventory?")).length).toBe(2));
    await waitFor(() => expect(screen.queryByText("در حال بارگذاری موجودی...")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "اتاق تست" }));
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    fireEvent.change(screen.getByLabelText("موجودی باقی‌مانده"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    const dialog = await screen.findByRole(conflict ? "dialog" : "alertdialog", { name: conflict ? "بررسی تعدیل موجودی" : "تغییر گروهی ظرفیت" });
    expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(1);
    expect(within(dialog).getByText("این تغییر روی تعداد زیادی روز یا اتاق اعمال می‌شود. آیا مطمئن هستید؟")).toBeTruthy();
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "انصراف" }));
    expect(writes()).toHaveLength(0);
    expect(document.querySelector('[data-calendar-selected="true"]')).toBeTruthy();
  });
  it("previews a conflict-free bulk update then sends an ordinary strict write", async () => {
    mocks.api.mockResolvedValueOnce(preview(false)).mockResolvedValueOnce([day({ remainingCapacity: 4 })]);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByText("ثبت"));
    expect(await screen.findByText("ذخیره 4")).toBeTruthy();
    expect(mocks.api.mock.calls[0][0]).toBe("/owner/properties/10/inventory/bulk-cells/preview");
    expect(JSON.parse(writes()[0][1].body)).toEqual(remainingInventoryRequest(items, 4));
  });

  it("shows server proposals and cancels without writing or losing selection", async () => {
    mocks.api.mockResolvedValue(preview());
    render(<ReviewHarness />);
    fireEvent.click(screen.getByText("ثبت"));
    await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
    expect(document.querySelector('[data-slot="dialog-root"]')?.className).toContain("!z-[110]");
    expect(screen.getByText("تعدیل پیشنهادی")).toBeTruthy();
    expect(screen.getByText("مصرف‌شده")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
    expect(writes()).toHaveLength(0);
    expect(screen.getByText("انتخاب محفوظ")).toBeTruthy();
  });

  it("requires fresh explicit confirmation after stale 409, including when conflicts disappear", async () => {
    const fresh = preview(false, "b".repeat(64));
    mocks.api.mockResolvedValueOnce(preview())
      .mockRejectedValueOnce(new ApiRequestError("تغییر کرده", 409, { code: "InventoryAdjustmentChanged", preview: fresh }))
      .mockResolvedValueOnce([day({ remainingCapacity: 4 })]);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByText("ثبت"));
    fireEvent.click(await screen.findByRole("button", { name: "اعمال موجودی مجاز" }));
    await screen.findByText("موجودی تغییر کرده است. پیشنهاد جدید را بررسی و دوباره تأیید کنید.");
    expect(writes()).toHaveLength(1);
    fireEvent.click(await screen.findByRole("button", { name: "اعمال موجودی مجاز" }));
    await screen.findByText("ذخیره 4");
    expect(JSON.parse(writes()[1][1].body)).toMatchObject({ confirmAdjustedCapacity: true, adjustmentReviewHash: fresh.reviewHash });
  });

  it("handles a new conflict between preview and strict write, without silent clamping", async () => {
    mocks.api.mockResolvedValueOnce(preview(false))
      .mockRejectedValueOnce(new ApiRequestError("تعارض", 400, { code: "InventoryCapacityConflict", preview: preview() }))
      .mockResolvedValueOnce([day({ remainingCapacity: 3 })]);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByText("ثبت"));
    await screen.findByText("موجودی تغییر کرده است. پیشنهاد جدید را بررسی و دوباره تأیید کنید.");
    expect(writes()).toHaveLength(1);
    fireEvent.click(await screen.findByRole("button", { name: "اعمال موجودی مجاز" }));
    await screen.findByText("ذخیره 3");
    expect(JSON.parse(writes()[1][1].body)).toMatchObject({ remainingCapacity: 4, confirmAdjustedCapacity: true });
  });

  it("prevents duplicate submissions while awaiting explicit review", async () => {
    mocks.api.mockResolvedValueOnce(preview()).mockResolvedValueOnce([day()]);
    render(<ReviewHarness />);
    fireEvent.click(screen.getByText("ثبت"));
    fireEvent.click(screen.getByText("ثبت"));
    fireEvent.click(await screen.findByRole("button", { name: "اعمال موجودی مجاز" }));
    await screen.findByText("ذخیره 0");
    expect(mocks.api).toHaveBeenCalledTimes(2);
    expect(writes()).toHaveLength(1);
  });
});

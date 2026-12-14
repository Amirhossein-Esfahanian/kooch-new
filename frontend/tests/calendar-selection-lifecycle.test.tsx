import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarRangeGridEditor, type CalendarGridDay, type CalendarRangeApplyPayload } from "@/components/CalendarRangeGridEditor";
import RoomPricingMatrixEditor from "@/components/pricing/RoomPricingMatrixEditor";
import { ApiRequestError } from "@/lib/owner-api";
import { InventoryAdjustmentReview, remainingInventoryRequest, useInventoryAdjustmentReview } from "@/components/owner/InventoryAdjustmentReview";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/owner-api", async original => ({ ...await original<typeof import("@/lib/owner-api")>(), apiRequest: api }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const rows = Array.from({ length: 4 }, (_, index) => ({ id: index + 1, label: `اتاق ${index + 1}` }));
const month = (value: string): CalendarGridDay[] => Array.from({ length: 30 }, (_, index) => ({
  date: `2035-${value}-${String(index + 1).padStart(2, "0")}`, label: String(index + 1), weekday: "روز",
}));
const april = month("04");
const value = () => ({ remainingCapacity: 0, availabilityId: 1, configuredStatus: "Available" as const, basePrice: 100 });
const content = (row: { id: number }, date: string) => <span data-cell>{row.id}/{date}</span>;
function props(overrides: Partial<Parameters<typeof CalendarRangeGridEditor<(typeof rows)[number], ReturnType<typeof value>>>[0]> = {}) {
  return { rows, days: april, mode: "inventory" as const, remainingInventory: true, valueLabel: "ظرفیت",
    getCellValue: value, renderCell: content, onApplyRange: vi.fn().mockResolvedValue(undefined), ...overrides };
}
const clickCell = (room = 1, date = april[0].date) => fireEvent.click(screen.getByText(`${room}/${date}`));
const selectRow = (room = 1) => fireEvent.click(screen.getByRole("button", { name: `اتاق ${room}` }));
const selected = () => [...document.querySelectorAll('td[data-calendar-selected="true"]')]
  .map(cell => cell.querySelector("[data-cell]")!.textContent).sort();
const open = () => fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
const save = () => fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(accept => { resolve = accept; }); return { promise, resolve }; };

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
});

describe("horizontal calendar selection lifecycle", () => {
  it("keeps the selection through stale adjusted review and cancellation, clearing only after the confirmed response", async () => {
    const item = { roomTypeId: 1, date: april[0].date, physicalCapacity: 2, configuredCapacity: 2, claimedCapacity: 2,
      currentRemainingCapacity: 0, requestedRemainingCapacity: 1, maximumRemainingCapacity: 0,
      proposedRemainingCapacity: 0, proposedConfiguredCapacity: 2, hasInventoryRecord: true,
      configuredStatus: "Available", isClosed: false, proposedStatus: "Available", proposedIsClosed: false, isAdjusted: true };
    const preview = { propertyId: 10, requestedRemainingCapacity: 1, reviewHash: "a".repeat(64), items: [item], conflicts: [item], hasConflicts: true,
      affectedDateCount: 1, affectedRoomTypeCount: 1, affectedCellCount: 1, conflictingDateCount: 1, conflictingCellCount: 1 };
    const fresh = { ...preview, reviewHash: "b".repeat(64) };
    api.mockReset();
    api.mockResolvedValueOnce(preview).mockRejectedValueOnce(new ApiRequestError("تغییر کرده", 409, { code: "InventoryAdjustmentChanged", preview: fresh }))
      .mockResolvedValueOnce(fresh).mockResolvedValueOnce([{ ...item, availableCount: 0, remainingCapacity: 0, status: "Unavailable" }]);
    function Calendar() {
      const update = useInventoryAdjustmentReview(10);
      return <><CalendarRangeGridEditor {...props()} onApplyRange={async payload => {
        const saved = await update.save(remainingInventoryRequest(payload.items.map(item => ({ roomTypeId: Number(item.rowId), date: item.date })), payload.value));
        return saved !== null;
      }} /><InventoryAdjustmentReview review={update.review} onResolve={update.resolve} roomNames={new Map([[1, "اتاق 1"]])} /></>;
    }
    render(<Calendar />);
    clickCell(); open();
    fireEvent.change(screen.getByLabelText("ظرفیت"), { target: { value: "1" } });
    save();
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    const review = await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" });
    fireEvent.click(within(review).getByRole("button", { name: "اعمال موجودی مجاز" }));
    await screen.findByText("موجودی تغییر کرده است. پیشنهاد جدید را بررسی و دوباره تأیید کنید.");
    expect(selected()).toHaveLength(1);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" })).getByRole("button", { name: "انصراف" }));
    expect(selected()).toHaveLength(1);
    await waitFor(() => expect((screen.getByRole("button", { name: "ذخیره" }) as HTMLButtonElement).disabled).toBe(false));
    save();
    fireEvent.click(within(await screen.findByRole("dialog", { name: "بررسی تعدیل موجودی" })).getByRole("button", { name: "اعمال موجودی مجاز" }));
    await waitFor(() => expect(selected()).toEqual([]));
    expect(screen.queryByText(/اتاق\/روز انتخاب شده/)).toBeNull();
    expect(api).toHaveBeenCalledTimes(4);
    expect(JSON.parse(api.mock.calls[3][1].body)).toMatchObject({ confirmAdjustedCapacity: true, adjustmentReviewHash: fresh.reviewHash });
  });
  it.each(["inventory", "pricing"] as const)("clears the entire %s selection only after a successful response", async mode => {
    const response = deferred<void>(); const apply = vi.fn(() => response.promise);
    render(<CalendarRangeGridEditor {...props({ mode, onApplyRange: apply })} />);
    clickCell(); open(); save();
    expect(selected()).toHaveLength(1);
    await act(async () => response.resolve());
    expect(selected()).toEqual([]);
    expect(screen.queryByText(/اتاق\/روز انتخاب شده/)).toBeNull();
    expect(screen.queryByRole("button", { name: "تغییر پایان بازه" })).toBeNull();
  });

  it.each([new Error("خطا"), new ApiRequestError("بازبینی مجدد", 409)])("preserves selection after failed save: %s", async error => {
    const apply = vi.fn().mockRejectedValue(error);
    render(<CalendarRangeGridEditor {...props({ onApplyRange: apply })} />);
    clickCell(); open(); save();
    await screen.findByText(error.message);
    expect(selected()).toEqual([`1/${april[0].date}`]);
  });

  it("preserves scope while confirmation is open and after cancellation", async () => {
    const confirmation = deferred<boolean>(); const apply = vi.fn();
    render(<CalendarRangeGridEditor {...props({ confirmApplyRange: () => confirmation.promise, onApplyRange: apply })} />);
    selectRow(); open(); save();
    expect(selected()).toHaveLength(30); expect(apply).not.toHaveBeenCalled();
    await act(async () => confirmation.resolve(false));
    expect(selected()).toHaveLength(30); expect(apply).not.toHaveBeenCalled();
  });

  it("preserves selection when an existing save callback reports cancellation", async () => {
    const apply = vi.fn().mockResolvedValue(false);
    render(<CalendarRangeGridEditor {...props({ onApplyRange: apply })} />);
    clickCell(); open(); save();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    expect(selected()).toHaveLength(1);
  });

  it("clears old month groups permanently, but preserves same-month refreshed values", async () => {
    const apply = vi.fn().mockResolvedValue(false);
    const config = props({ onApplyRange: apply });
    const { rerender } = render(<CalendarRangeGridEditor {...config} />);
    for (let room = 1; room <= 3; room++) clickCell(room);
    rerender(<CalendarRangeGridEditor {...config} rows={rows.map(row => ({ ...row }))} days={april.map(day => ({ ...day }))} getCellValue={() => ({ ...value(), remainingCapacity: 2 })} />);
    expect(selected()).toHaveLength(3);
    const may = month("05");
    rerender(<CalendarRangeGridEditor {...config} days={may} />);
    expect(selected()).toEqual([]);
    rerender(<CalendarRangeGridEditor {...config} />);
    expect(selected()).toEqual([]);
    clickCell(); open(); save();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    expect(apply.mock.calls[0][0]).toMatchObject({ selectionRangeCount: 1, items: [{ rowId: "1", date: april[0].date }] });
  });

  it("removes missing rows and newly disabled dates without resurrecting them or losing other selections", async () => {
    const apply = vi.fn().mockResolvedValue(false); const config = props({ onApplyRange: apply });
    const { rerender } = render(<CalendarRangeGridEditor {...config} />);
    selectRow(1); selectRow(2);
    rerender(<CalendarRangeGridEditor {...config} rows={rows.slice(1)} disabledDateResolver={date => date === april[9].date} />);
    expect(selected()).toEqual(april.filter((_, index) => index !== 9).map(day => `2/${day.date}`));
    open(); save();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    const payload = apply.mock.calls[0][0] as CalendarRangeApplyPayload;
    expect(payload.selectionRangeCount).toBe(2);
    expect(payload.items.map(item => `${item.rowId}/${item.date}`)).toEqual(selected());
    rerender(<CalendarRangeGridEditor {...config} />);
    expect(selected()).toHaveLength(29);
    expect(selected()).not.toContain(`1/${april[0].date}`);
    expect(selected()).not.toContain(`2/${april[9].date}`);
  });

  it("removes a date absent from the calendar while retaining both valid fragments", () => {
    const config = props(); const { rerender } = render(<CalendarRangeGridEditor {...config} />);
    selectRow();
    rerender(<CalendarRangeGridEditor {...config} days={april.filter((_, index) => index !== 9)} />);
    expect(selected()).toHaveLength(29);
    rerender(<CalendarRangeGridEditor {...config} />);
    expect(selected()).toHaveLength(29);
  });

  it("retains the 4 x 30 reference sequence and sold-out cell selectability", () => {
    render(<CalendarRangeGridEditor {...props()} />);
    selectRow(); expect(selected()).toHaveLength(30);
    const column = document.querySelectorAll("thead button")[9];
    fireEvent.click(column); expect(selected()).toHaveLength(33);
    fireEvent.click(column); expect(selected()).toHaveLength(29);
    clickCell(1, april[19].date); expect(selected()).toHaveLength(28);
    clickCell(1, april[19].date); expect(selected()).toHaveLength(29);
    expect(screen.getAllByText("۲۹ اتاق/روز انتخاب شده").length).toBeGreaterThan(0);
  });

  it("ends an invalidated drag without losing another range, then removes all handles after success", async () => {
    const config = props(); const { rerender } = render(<CalendarRangeGridEditor {...config} />);
    fireEvent.click(screen.getByRole("button", { name: "انتخاب بازه‌ای" }));
    clickCell();
    fireEvent.pointerDown(screen.getByRole("button", { name: "تغییر پایان بازه" }));
    fireEvent.pointerEnter(screen.getByText(`1/${april[4].date}`).closest("td")!);
    fireEvent.pointerUp(window);
    clickCell(2);
    fireEvent.pointerDown(screen.getAllByRole("button", { name: "تغییر پایان بازه" })[1]);
    expect(document.body.style.cursor).toBe("ew-resize");
    rerender(<CalendarRangeGridEditor {...config} rows={rows.filter(row => row.id !== 2)} />);
    expect(selected()).toHaveLength(5);
    expect(document.body.style.cursor).toBe("");
    expect(screen.getAllByRole("button", { name: "تغییر پایان بازه" })).toHaveLength(1);
    open(); save();
    await waitFor(() => expect(selected()).toEqual([]));
    expect(screen.queryByRole("button", { name: "تغییر پایان بازه" })).toBeNull();
    expect(screen.queryByText(/اتاق\/روز انتخاب شده/)).toBeNull();
  });

  it("does not submit a no-longer-visible scope after an asynchronous confirmation", async () => {
    const confirmation = deferred<boolean>(); const apply = vi.fn();
    const config = props({ onApplyRange: apply, confirmApplyRange: () => confirmation.promise });
    const { rerender } = render(<CalendarRangeGridEditor {...config} />);
    clickCell(); open(); save();
    rerender(<CalendarRangeGridEditor {...config} days={month("05")} />);
    await act(async () => confirmation.resolve(true));
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("pricing matrix selection lifecycle", () => {
  const matrixValue = (room: string | number, date: string) => ({ basePrice: Number(room) * 100 + Number(date.slice(-2)) });
  const config = { rows, days: april, getCellValue: matrixValue, onApplyRange: vi.fn(), pricingCurrencyLabel: "تومان" };
  const matrixCell = (room = 1, date = april[0].date) => screen.getByTitle(matrixValue(room, date).basePrice.toLocaleString("fa-IR")).closest("button")!;

  it("prunes obsolete rows/dates, preserves refresh and historical cell-based groups", async () => {
    const apply = vi.fn().mockResolvedValue(false); const settings = { ...config, onApplyRange: apply };
    const { rerender } = render(<RoomPricingMatrixEditor {...settings} />);
    fireEvent.click(matrixCell(1)); fireEvent.click(matrixCell(2)); fireEvent.click(matrixCell(2, april[1].date));
    rerender(<RoomPricingMatrixEditor {...settings} rows={rows.slice(1)} disabledDateResolver={date => date === april[1].date} />);
    expect(screen.getAllByText("۱ اتاق/روز انتخاب شده").length).toBeGreaterThan(0);
    rerender(<RoomPricingMatrixEditor {...settings} days={april.map(day => ({ ...day }))} />);
    open(); save();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    expect(apply.mock.calls[0][0]).toMatchObject({ selectionRangeCount: 1, items: [{ rowId: 2, date: april[0].date }] });
    rerender(<RoomPricingMatrixEditor {...settings} days={month("05")} />);
    rerender(<RoomPricingMatrixEditor {...settings} />);
    expect(screen.queryByText(/اتاق\/روز انتخاب شده/)).toBeNull();
  });

  it.each([true, false])("clears matrix selection only when save succeeds (success=%s)", async success => {
    const apply = vi.fn().mockImplementation(() => success ? Promise.resolve() : Promise.reject(new Error("خطای ذخیره")));
    render(<RoomPricingMatrixEditor {...config} onApplyRange={apply} />);
    fireEvent.click(matrixCell()); open(); save();
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    if (success) await waitFor(() => expect(screen.queryByText(/اتاق\/روز انتخاب شده/)).toBeNull());
    else { await screen.findByText("خطای ذخیره"); expect(screen.getAllByText("۱ اتاق/روز انتخاب شده").length).toBeGreaterThan(0); }
  });
});

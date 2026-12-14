import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarRangeGridEditor, type CalendarRangeApplyPayload } from "@/components/CalendarRangeGridEditor";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const dates = ["2035-04-01", "2035-04-02", "2035-04-03", "2035-04-04"];
const key = (row: number, index: number) => `${row}/${dates[index]}`;
const click = (row: number, index: number) => fireEvent.click(screen.getByText(key(row, index)));
const selected = () => [...document.querySelectorAll('[data-calendar-selected="true"]')]
  .map(cell => cell.querySelector("[data-cell]")!.textContent).sort();
function setup(mode: "inventory" | "pricing" = "inventory") {
  const apply = vi.fn<(payload: CalendarRangeApplyPayload) => Promise<boolean>>().mockResolvedValue(false);
  const confirm = vi.fn().mockResolvedValue(true);
  render(<CalendarRangeGridEditor days={dates.map((date, index) => ({ date, label: String(index + 1), weekday: `روز${index}` }))}
    rows={[{ id: 1, label: "اتاق اول" }, { id: 2, label: "اتاق دوم" }]} mode={mode}
    remainingInventory={mode === "inventory"} valueLabel="ظرفیت" getCellValue={() => ({ remainingCapacity: 1, basePrice: 100 })}
    renderCell={(row, date) => <span data-cell>{row.id}/{date}</span>} onApplyRange={apply} confirmApplyRange={confirm} />);
  return { apply, confirm };
}
beforeEach(() => {
  toast.error.mockClear();
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
});

describe("effective calendar cell subtraction", () => {
  it.each(["inventory", "pricing"] as const)("excludes a row's cell from exact %s write and confirmation scopes, and reselects it", async mode => {
    const { apply, confirm } = setup(mode);
    fireEvent.click(screen.getByRole("button", { name: "اتاق اول" }));
    expect(selected()).toEqual(dates.map((_, i) => key(1, i)));
    click(1, 1);
    const expected = [0, 2, 3].map(i => key(1, i));
    expect(selected()).toEqual(expected);
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
    const payload = apply.mock.calls[0][0];
    expect(payload.items.map(item => `${item.rowId}/${item.date}`)).toEqual(expected);
    expect(payload.selectionRangeCount).toBe(2); // Same split semantics as column subtraction.
    expect(confirm).toHaveBeenCalledWith(payload);
    click(1, 1);
    expect(selected()).toEqual(dates.map((_, i) => key(1, i)));
    fireEvent.click(screen.getByRole("button", { name: "ذخیره" }));
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(2));
    expect(apply.mock.calls[1][0].selectionRangeCount).toBe(3);
  });

  it("preserves multi-row and working intersecting-column subtraction", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "اتاق اول" }));
    const column = document.querySelectorAll("thead button")[1];
    fireEvent.click(column);
    expect(selected()).toEqual([...dates.map((_, i) => key(1, i)), key(2, 1)].sort());
    fireEvent.click(column);
    expect(selected()).toEqual([0, 2, 3].map(i => key(1, i)));
    fireEvent.click(screen.getByRole("button", { name: "اتاق دوم" }));
    click(2, 2);
    expect(selected()).toEqual([... [0, 2, 3].map(i => key(1, i)), ...[0, 1, 3].map(i => key(2, i))]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("preserves range handles, non-contiguous ranges and legitimate overlap rejection", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /بازه‌ای/ }));
    click(1, 0);
    fireEvent.pointerDown(screen.getByRole("button", { name: "تغییر پایان بازه" }));
    fireEvent.pointerEnter(screen.getByText(key(1, 1)).closest("td")!);
    fireEvent.pointerUp(window);
    expect(selected()).toEqual([key(1, 0), key(1, 1)]);
    click(1, 3);
    fireEvent.pointerDown(screen.getAllByRole("button", { name: "تغییر شروع بازه" })[1]);
    fireEvent.pointerEnter(screen.getByText(key(1, 1)).closest("td")!);
    fireEvent.pointerUp(window);
    expect(toast.error).toHaveBeenCalledWith("این بازه با بازه انتخاب‌شده قبلی همپوشانی دارد", expect.anything());
    expect(selected()).toEqual([key(1, 0), key(1, 1), key(1, 3)]);
    click(1, 1);
    expect(selected()).toEqual([key(1, 0), key(1, 3)]);
  });
});

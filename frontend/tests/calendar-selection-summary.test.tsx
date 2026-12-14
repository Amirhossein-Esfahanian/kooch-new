import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarRangeGridEditor, CalendarSelectionEditor } from "@/components/CalendarRangeGridEditor";

const days = Array.from({ length: 30 }, (_, index) => ({
  date: `2035-04-${String(index + 1).padStart(2, "0")}`, label: String(index + 1), weekday: "روز",
}));
const rows = Array.from({ length: 4 }, (_, index) => ({ id: index + 1, label: `اتاق ${index + 1}` }));
const summary = () => screen.queryAllByText(/اتاق\/روز انتخاب شده/)
  .filter(element => !element.closest('[aria-hidden="true"]')).map(element => element.textContent);
const text = (count: number) => `${count.toLocaleString("fa-IR", { useGrouping: false })} اتاق/روز انتخاب شده`;
const cell = () => screen.getByText("1/2035-04-01");
const row = (index: number) => fireEvent.click(screen.getByRole("button", { name: rows[index].label }));
const column = () => fireEvent.click(document.querySelector("thead button")!);

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
});

describe("effective room/day selection summary", () => {
  it.each([
    ["one cell", 1, () => fireEvent.click(cell())],
    ["one row", 30, () => row(0)],
    ["two rows", 60, () => { row(0); row(1); }],
    ["one column", 4, column],
    ["intersecting row and column", 33, () => { row(0); column(); }],
    ["all cells", 120, () => rows.forEach((_, index) => row(index))],
  ] as const)("shows the unique effective count for %s and subtracts a deselected cell", (_name, count, select) => {
    const apply = vi.fn();
    render(<CalendarRangeGridEditor days={days} rows={rows} mode="inventory" remainingInventory valueLabel="ظرفیت"
      getCellValue={() => ({ remainingCapacity: 1 })} renderCell={(room, date) => <span>{room.id}/{date}</span>} onApplyRange={apply} />);
    expect(summary()).toEqual([]);
    select();
    expect(summary()).toEqual([text(count)]);
    fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }));
    expect(summary()).toEqual([text(count)]);
    fireEvent.click(cell());
    expect(summary()).toEqual(count === 1 ? [] : [text(count - 1)]);
    expect(apply).not.toHaveBeenCalled();
  });

  it.each(["inventory", "pricing"] as const)("uses supplied selectedCount, not dates times rooms, in the shared %s editor", mode => {
    const props = { mode, selectedCount: 33, selectedDayCount: 30, selectedRoomLabels: rows.map(room => room.label),
      selectionRangeCount: 4, onOpenChange: vi.fn(), onCancel: vi.fn(), onSave: vi.fn() };
    const { rerender } = render(<CalendarSelectionEditor {...props} open />);
    expect(summary()).toEqual([text(33)]);
    rerender(<CalendarSelectionEditor {...props} selectedCount={0} open />);
    expect(summary()).toEqual([]);
    expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  });
});

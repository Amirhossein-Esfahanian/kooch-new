import { fireEvent, render, screen, within } from "@testing-library/react";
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
  it.each(["inventory", "pricing"] as const)("preserves the pricing typography reference for all roles in the shared %s panel", mode => {
    render(<CalendarSelectionEditor mode={mode} availableModes={["pricing", "inventory"]} onModeChange={vi.fn()}
      selectedCount={33} selectedDayCount={30} selectedRoomLabels={["اتاق تست"]} selectionRangeCount={1} open
      onOpenChange={vi.fn()} onCancel={vi.fn()} onSave={vi.fn()} priceValue={1000} inventoryValue={2}
      valueLabel="ظرفیت قابل فروش" remainingInventory mixedInventoryValue mixedInventoryStatus mixedPricingValue
      statusOptions={[{ value: "Available", label: "موجود" }]} />);
    const title = screen.getByRole("heading", { name: mode === "pricing" ? "ویرایش قیمت" : "ویرایش ظرفیت" });
    for (const token of ["text-base", "font-bold", "leading-6"]) expect(title.className).toContain(token);
    const summaryText = screen.getByText(text(33));
    for (const token of ["text-xs", "font-medium", "leading-4"]) expect(summaryText.className).toContain(token);
    const label = screen.getByText(mode === "pricing" ? "نرخ اتاق" : "ظرفیت قابل فروش");
    for (const token of ["text-[13px]", "font-bold", "leading-5"]) expect(label.className).toContain(token);
    const input = screen.getByLabelText(mode === "pricing" ? "نرخ اتاق" : /^ظرفیت قابل فروش/);
    for (const token of ["text-sm", "font-bold", "leading-5"]) expect(input.className).toContain(token);
    for (const tab of within(screen.getByRole("group", { name: "نوع ویرایش" })).getAllByRole("button")) {
      expect(tab.className).toContain("text-xs"); expect(tab.className).toContain("font-semibold");
    }
    for (const name of ["انصراف", "ذخیره"]) {
      const action = screen.getByRole("button", { name });
      expect(action.className).toContain("text-sm"); expect(action.className).toContain("font-semibold");
      expect(action.className).toContain("px-4 py-2");
    }
    if (mode === "inventory") {
      const status = screen.getByRole("button", { name: "موجود" });
      expect(status.className).toContain("text-sm font-semibold");
      for (const message of ["ظرفیت روزهای انتخاب‌شده متفاوت است", "وضعیت روزهای انتخاب‌شده متفاوت است"]) {
        expect(screen.getByText(message).className).toContain("text-xs font-semibold");
      }
      expect(label.parentElement?.className).toContain("gap-2");
    } else {
      expect(screen.getByText(/چند سلول با قیمت‌های متفاوت/).className).toContain("text-xs font-semibold");
      expect(screen.getByText(/هزار/).className).toContain("text-xs font-normal leading-5");
    }
  });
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

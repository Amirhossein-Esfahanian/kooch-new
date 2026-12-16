import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CalendarRangeGridEditor, type CalendarGridDay } from "@/components/CalendarRangeGridEditor";
import RoomPricingMatrixEditor from "@/components/pricing/RoomPricingMatrixEditor";
import { RoomPricingCalendar } from "@/components/pricing/RoomPricingCalendar";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const rows = [{ id: 1, label: "اتاق اول", totalInventory: 4 }, { id: 2, label: "اتاق دوم", totalInventory: 4 }];
const days: CalendarGridDay[] = [1, 2, 3].map(n => ({ date: `2035-04-0${n}`, label: String(n), weekday: "روز" }));
const value = () => ({ availabilityId: 1, remainingCapacity: 0, availableCount: 0, configuredStatus: "Available" as const, status: "Unavailable" as const, basePrice: 100 });
type View = "default" | "table" | "calendar";
type Mode = "inventory" | "pricing";
const cases = (["inventory", "pricing"] as const).flatMap(mode => (["default", "table", "calendar"] as const).map(view => ({ mode, view })));
function calendar(mode: Mode, view: View, blocked = false) {
  const apply = vi.fn().mockResolvedValue(undefined);
  const confirm = vi.fn().mockResolvedValue(true);
  const overlay = (row: typeof rows[number], date: string) => <button type="button">رزرو {row.id}/{date}</button>;
  const common = { rows, days, getCellValue: value, onApplyRange: apply, confirmApplyRange: confirm,
    renderCellOverlay: overlay, disabledDateResolver: (date: string) => date === days[2].date, interactionDisabled: blocked };
  const element = view === "default" ? <CalendarRangeGridEditor {...common} mode={mode} remainingInventory
    renderCell={(row, date) => <span>{row.id}/{date}</span>} valueLabel={mode === "inventory" ? "ظرفیت" : "قیمت"} />
    : <RoomPricingMatrixEditor {...common} layout={view} inventory={mode === "inventory" ? { getValue: () => ({ remainingCapacity: 0, status: "Unavailable" }), statusOptions: [] } : undefined} />;
  render(element); return { apply, confirm };
}
function cell(view: View, room = 1, day = 0) {
  if (view === "default") return screen.getByText(`${room}/${days[day].date}`).closest("button")!;
  if (view === "table") return document.querySelectorAll<HTMLTableRowElement>("tbody tr")[day].querySelectorAll("td")[room - 1].querySelector<HTMLButtonElement>("button")!;
  return screen.getByRole("button", { name: new RegExp(`^${rows[room - 1].label}، روز ${day + 1}،`) });
}
function doubleClick(button: HTMLElement) {
  fireEvent.pointerDown(button, { pointerType: "mouse" });
  fireEvent.click(button, { detail: 1 });
  fireEvent.click(button, { detail: 2 });
  fireEvent.doubleClick(button, { detail: 2 });
}
beforeEach(() => {
  vi.clearAllMocks();
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() });
});

it.each(cases)("opens one existing $mode editor for only the double-clicked cell in $view and saves through the same gate", async ({ mode, view }) => {
  const { apply, confirm } = calendar(mode, view);
  // Start with an unrelated multi-day/room selection, including range mode.
  fireEvent.click(cell(view, 1, 0), { detail: 1 });
  fireEvent.click(cell(view, 1, 1), { detail: 1 });
  doubleClick(cell(view, 2, 1));
  const saves = screen.getAllByRole("button", { name: "ذخیره" }); expect(saves).toHaveLength(1);
  expect(apply).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled(); expect(toast.error).not.toHaveBeenCalled();
  expect(screen.getAllByText("۱ اتاق/روز انتخاب شده")).toHaveLength(1);
  const label = mode === "inventory" ? view === "default" ? "ظرفیت" : "موجودی باقی‌مانده" : "نرخ اتاق";
  const input = screen.getByLabelText(label) as HTMLInputElement;
  expect(input.value).toBe(mode === "inventory" ? "۰" : "۱۰۰");
  fireEvent.change(input, { target: { value: mode === "inventory" ? "2" : "250" } });
  fireEvent.click(saves[0]);
  await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls[0][0]).toMatchObject({ items: [{ rowId: view === "default" ? "2" : 2, date: days[1].date }], startDate: days[1].date, endDate: days[1].date, value: mode === "inventory" ? 2 : 250 });
});

it.each(cases)("ignores overlays, headers and disabled dates for direct $mode editing in $view", ({ mode, view }) => {
  const { apply } = calendar(mode, view);
  fireEvent.doubleClick(screen.getByRole("button", { name: `رزرو 1/${days[0].date}` }));
  fireEvent.doubleClick(cell(view, 1, 2));
  fireEvent.doubleClick(screen.getAllByText(rows[0].label)[0]);
  expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it.each(cases)("preserves immediate single-click and keyboard-generated click selection in $mode $view", ({ mode, view }) => {
  calendar(mode, view);
  fireEvent.click(cell(view), { detail: 1 });
  expect(screen.getByRole("button", { name: "بازکردن پنل ویرایش" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "بازکردن پنل ویرایش" }), { detail: 0 });
  expect(screen.getByRole("button", { name: "ذخیره" })).toBeTruthy();
});

it.each(cases)("respects temporary interaction locks for $mode $view", ({ mode, view }) => {
  calendar(mode, view, true); doubleClick(cell(view));
  expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
});

it.each(["default", "table", "calendar"] as const)("keeps touch selection separate from mouse double-click in %s", view => {
  calendar("inventory", view);
  fireEvent.pointerDown(cell(view), { pointerType: "touch" });
  fireEvent.click(cell(view), { detail: 1 });
  fireEvent.doubleClick(cell(view));
  expect(screen.queryByRole("button", { name: "ذخیره" })).toBeNull();
  expect(screen.getByRole("button", { name: "بازکردن پنل ویرایش" })).toBeTruthy();
});

it("keeps guest/read-only calendar consumers on their original click contract", () => {
  const select = vi.fn(); const edit = vi.fn();
  render(<RoomPricingCalendar audience="guest" startOffset={0} rooms={[{ id: 1, name: "اتاق", onDaySelect: select, onDayEdit: edit,
    days: [{ date: days[0].date, dayLabel: "۱", dateLabel: days[0].date, priceLabel: "۱۰۰", priceAccessibleLabel: "۱۰۰", availableUnits: 1, status: "Available" }] }]} />);
  const button = screen.getByRole("button"); doubleClick(button);
  expect(select).toHaveBeenCalledTimes(2); expect(edit).not.toHaveBeenCalled();
});

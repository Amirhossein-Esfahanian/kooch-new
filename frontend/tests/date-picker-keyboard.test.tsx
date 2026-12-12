import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KoochDatePicker, type KoochSingleDatePickerProps } from "@/components/KoochDatePicker";
import { KoochDialog } from "@/components/KoochDialog";
import { getCalendarKeyboardDate } from "@/lib/date-utils";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2024, 2, 10, 12)); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const day = (iso: string) => document.querySelector<HTMLButtonElement>(`button[data-calendar-date="${iso}"]`)!;
const focusDate = () => (document.activeElement as HTMLElement)?.dataset.calendarDate;
function key(key: string, shiftKey = false) { fireEvent.keyDown(document.activeElement!, { key, shiftKey }); }
function single(extra: Partial<KoochSingleDatePickerProps> = {}) {
  const changed = vi.fn();
  const props: KoochSingleDatePickerProps = { id: "keyboard", mode: "single", calendarType: "gregorian", value: "2024-03-10", onChange: changed, ...extra };
  const view = render(<KoochDatePicker {...props} />);
  fireEvent.click(document.getElementById(extra.manualInput ? "keyboard-calendar" : "keyboard")!);
  return { ...view, changed, props };
}

it.each(["gregorian", "jalali"] as const)("opens %s on its selected day with one tab stop and grid semantics", calendarType => {
  single({ calendarType });
  expect(focusDate()).toBe("2024-03-10");
  expect(document.querySelectorAll('button[data-calendar-date][tabindex="0"]')).toHaveLength(1);
  const grid = screen.getByRole("grid");
  expect(within(grid).getAllByRole("row").length).toBeGreaterThan(4);
  expect(within(grid).getAllByRole("columnheader")).toHaveLength(7);
  expect(day("2024-03-10").closest('[role="gridcell"]')?.getAttribute("aria-selected")).toBe("true");
  expect(day("2024-03-10").getAttribute("aria-current")).toBe("date");
});

it("uses today or the first enabled visible date when no valid selection exists", () => {
  const view = single({ value: null }); expect(focusDate()).toBe("2024-03-10");
  view.unmount(); single({ value: null, disabledDates: ["2024-03-10"], minDate: "2024-03-05" });
  expect(focusDate()).toBe("2024-03-05");
});

it.each(["gregorian", "jalali"] as const)("moves visually in RTL, by weeks and Home/End without selecting in %s", calendarType => {
  const { changed } = single({ calendarType });
  key("ArrowLeft"); expect(focusDate()).toBe("2024-03-11");
  key("ArrowRight"); expect(focusDate()).toBe("2024-03-10");
  key("ArrowDown"); expect(focusDate()).toBe("2024-03-17");
  key("ArrowUp"); expect(focusDate()).toBe("2024-03-10");
  key("Home"); expect(focusDate()).toBe("2024-03-09");
  key("End"); expect(focusDate()).toBe("2024-03-15");
  expect(changed).not.toHaveBeenCalled();
});

it.each([
  ["gregorian", "2024-01-31", "PageDown", false, "2024-02-29"],
  ["gregorian", "2024-02-29", "PageDown", true, "2025-02-28"],
  ["gregorian", "2024-01-15", "PageUp", false, "2023-12-15"],
  ["jalali", "2021-03-20", "PageDown", true, "2022-03-20"],
  ["jalali", "2021-03-21", "PageUp", false, "2021-02-19"],
] as const)("handles %s month/year/leap navigation from %s", (calendarType, value, command, shift, expected) => {
  expect(getCalendarKeyboardDate(value, calendarType, command, shift)).toBe(expected);
  const { changed } = single({ calendarType, value }); key(command, shift);
  expect(focusDate()).toBe(expected); expect(changed).not.toHaveBeenCalled();
  expect(document.querySelector('[role="status"]')?.textContent).toBeTruthy();
});

it("skips disabled dates, respects bounds/year limits and never selects a disabled day", () => {
  const { changed } = single({ minDate: "2024-03-10", maxDate: "2024-03-20", disabledDates: ["2024-03-11", "2024-03-12"],
    yearRange: { min: 2024, max: 2024 }, showMonthYearSelectors: "inline", autoConfirmOnSelect: true });
  key("ArrowLeft"); expect(focusDate()).toBe("2024-03-13");
  key("PageUp", true); expect(focusDate()).toBe("2024-03-13");
  fireEvent.keyDown(day("2024-03-11"), { key: "Enter" }); expect(changed).not.toHaveBeenCalled();
  key("Enter"); expect(changed).toHaveBeenCalledExactlyOnceWith("2024-03-13");
});

it.each(["Enter", " "])("selects via %s but retains explicit confirmation", command => {
  const { changed } = single(); key("ArrowLeft"); key(command);
  expect(changed).not.toHaveBeenCalled();
  expect(day("2024-03-11").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith("2024-03-11");
});

it.each([[1, "gregorian", "2024-03-31", "2024-04-01"], [2, "gregorian", "2024-03-31", "2024-04-01"],
  [1, "jalali", "2024-03-19", "2024-03-20"], [2, "jalali", "2024-03-19", "2024-03-20"]] as const)("moves between months and selects ranges in %s-month %s layout", (visibleMonthCount, calendarType, startDate, endDate) => {
  const changed = vi.fn();
  render(<KoochDatePicker id="range-keyboard" mode="range" calendarType={calendarType} visibleMonthCount={visibleMonthCount}
    autoCommit value={{ startDate, endDate: null }} onChange={changed} />);
  fireEvent.click(document.getElementById("range-keyboard")!);
  expect(focusDate()).toBe(startDate); key("ArrowLeft"); expect(focusDate()).toBe(endDate);
  expect(document.querySelectorAll('button[data-calendar-date][tabindex="0"]')).toHaveLength(1);
  expect(changed).not.toHaveBeenCalled(); key("Enter");
  expect(changed).toHaveBeenCalledExactlyOnceWith({ startDate, endDate });
});

it("keeps automatically hidden second-month dates out of the tab order", () => {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList));
  render(<KoochDatePicker id="responsive" mode="range" value={{ startDate: "2024-03-10", endDate: "2024-03-12" }} onChange={vi.fn()} calendarType="gregorian" />);
  fireEvent.click(document.getElementById("responsive")!);
  const hidden = document.querySelector('[data-calendar-hidden="true"]')!;
  expect(hidden.getAttribute("aria-hidden")).toBe("true");
  expect(hidden.querySelector('[tabindex="0"]')).toBeNull();
});

it("navigates month and year grids without committing; panel Escape restores a day, second Escape restores trigger", async () => {
  const { changed } = single({ showMonthYearSelectors: "inline", yearRange: { min: 2020, max: 2027 } });
  fireEvent.click(document.querySelector('[data-picker-month-year-toggle]')!);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("ماه مارس");
  key("ArrowLeft"); expect(document.activeElement?.getAttribute("aria-label")).toBe("ماه آوریل");
  key("Enter"); expect(changed).not.toHaveBeenCalled();
  const years = screen.getByRole("grid", { name: "انتخاب سال" });
  const current = within(years).getByRole("button", { name: "سال ۲۰۲۴" });
  act(() => current.focus()); key("ArrowLeft");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("سال ۲۰۲۳"); key(" ");
  expect(changed).not.toHaveBeenCalled(); key("Escape");
  expect(document.querySelector("[data-month-year-panel]")).toBeNull();
  expect(focusDate()?.startsWith("2023-04")).toBe(true);
  key("Escape"); expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(document.getElementById("keyboard")));
});

it.each([false, true])("keeps layered Escape inside the parent dialog (range=%s)", async range => {
  const closed = vi.fn();
  render(<KoochDialog open onOpenChange={closed} title="والد">
    {range ? <KoochDatePicker id="nested" mode="range" openOnDialog showMonthYearSelectors="inline" yearRange={{ min: 2020, max: 2027 }} calendarType="gregorian"
      value={{ startDate: "2024-03-10", endDate: null }} onChange={vi.fn()} />
      : <KoochDatePicker id="nested" mode="single" portal="dialog" showMonthYearSelectors="inline" yearRange={{ min: 2020, max: 2027 }} calendarType="gregorian" value="2024-03-10" onChange={vi.fn()} />}
  </KoochDialog>);
  fireEvent.click(await screen.findByRole("button", { name: range ? /تاریخ رفت:/ : "تاریخ" }));
  await waitFor(() => expect(document.querySelector('[data-picker-month-year-toggle]')).toBeTruthy());
  fireEvent.click(document.querySelector('[data-picker-month-year-toggle]')!); key("Escape");
  expect(document.querySelector('[data-month-year-panel]')).toBeNull(); expect(closed).not.toHaveBeenCalled();
  key("Escape"); expect(closed).not.toHaveBeenCalled();
  await waitFor(() => expect(document.activeElement?.id).toBe("nested"));
});

it("does not consume text-editing keys or commit during IME composition", () => {
  const changed = vi.fn();
  function Host() { const [value, setValue] = useState<string | null>(null); return <KoochDatePicker mode="single" manualInput autoConfirmOnSelect calendarType="gregorian" value={value}
    onChange={next => { changed(next); setValue(next); }} />; }
  render(<Host />); const input = screen.getByRole("textbox") as HTMLInputElement;
  input.focus(); fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "۲۰۲۴/۰۲/۲۹" } }); fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(changed).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input, { data: "۲۰۲۴/۰۲/۲۹" });
  expect(fireEvent.keyDown(input, { key: "ArrowLeft" })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Home" })).toBe(true);
  fireEvent.keyDown(input, { key: "Enter" }); fireEvent.blur(input);
  expect(changed).toHaveBeenCalledExactlyOnceWith("2024-02-29");
});

it("keeps Home/End inside the current week while skipping disabled boundary dates", () => {
  single({ minDate: "2024-03-10", disabledDates: ["2024-03-15"] });
  key("Home"); expect(focusDate()).toBe("2024-03-10");
  key("End"); expect(focusDate()).toBe("2024-03-14");
});

it("updates the roving day when current constraints invalidate its focus", () => {
  const view = single();
  view.rerender(<KoochDatePicker {...view.props} minDate="2024-03-11" />);
  expect(focusDate()).toBe("2024-03-11");
  expect(day("2024-03-10").disabled).toBe(true);
  expect(document.querySelectorAll('button[data-calendar-date][tabindex="0"]')).toHaveLength(1);
});

it("skips disabled month options within rows and scrolls the focused year locally", () => {
  single({ showMonthYearSelectors: "inline", yearRange: { min: 2020, max: 2027 }, minDate: "2020-02-01", maxDate: "2027-03-20" });
  fireEvent.click(document.querySelector('[data-picker-month-year-toggle]')!);
  fireEvent.click(screen.getByRole("button", { name: "سال ۲۰۲۷" }));
  expect((screen.getByRole("button", { name: "ماه آوریل" }) as HTMLButtonElement).disabled).toBe(true);
  key("ArrowDown"); expect(document.activeElement?.getAttribute("aria-label")).toBe("ماه مارس");
  key("Home"); expect(document.activeElement?.getAttribute("aria-label")).toBe("ماه ژانویه");
  const years = screen.getByRole("grid", { name: "انتخاب سال" });
  Object.defineProperties(years, { clientHeight: { configurable: true, value: 40 }, scrollHeight: { configurable: true, value: 400 } });
  within(years).getAllByRole("button").forEach((button, index) => Object.defineProperties(button, {
    offsetTop: { configurable: true, value: index * 24 }, offsetHeight: { configurable: true, value: 20 },
  }));
  act(() => within(years).getByRole("button", { name: "سال ۲۰۲۴" }).focus());
  key("ArrowDown"); expect(document.activeElement?.getAttribute("aria-label")).toBe("سال ۲۰۲۰");
  expect(years.scrollTop).toBe(148);
});

it("lets KoochDialog own initial modal date focus and restore its originating control", async () => {
  render(<KoochDatePicker id="modal-date" mode="range" openOnDialog calendarType="gregorian" visibleMonthCount={1}
    value={{ startDate: "2024-03-10", endDate: null }} onChange={vi.fn()} />);
  fireEvent.click(document.getElementById("modal-date")!);
  await waitFor(() => expect(focusDate()).toBe("2024-03-10"));
  key("Escape"); await waitFor(() => expect(document.activeElement?.id).toBe("modal-date"));
});

it("keeps dialog Tab wrapping on actual tab stops, excluding roving controls", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) { return this.parentElement; });
  render(<KoochDialog open onOpenChange={vi.fn()} title="فوکوس">
    <button>پایان</button><button tabIndex={-1}>روز غیرفعال در Tab</button>
  </KoochDialog>);
  const last = await screen.findByRole("button", { name: "پایان" }); act(() => last.focus());
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => last.dispatchEvent(tab));
  expect(tab.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "بستن" }));
});

it("keeps past dates unreachable and selection disabled under disablePastDates", () => {
  const { changed } = single({ disablePastDates: true, autoConfirmOnSelect: true });
  key("ArrowRight"); expect(focusDate()).toBe("2024-03-10");
  expect(day("2024-03-09").disabled).toBe(true);
  key("ArrowLeft"); key("Enter"); expect(changed).toHaveBeenCalledExactlyOnceWith("2024-03-11");
});

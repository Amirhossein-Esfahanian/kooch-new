import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KoochDatePicker, type KoochSingleDatePickerProps, type KoochDateRangePickerProps } from "@/components/KoochDatePicker";
import { getCalendarNavigationBounds, isCalendarMonthOutsideBounds, navigateCalendarTo, toCalendarIsoDate } from "@/lib/date-utils";
import dayjs from "dayjs";
import { KoochDialog } from "@/components/KoochDialog";

const mocks = vi.hoisted(() => ({ holiday: vi.fn() }));
vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: (options: unknown) => { mocks.holiday(options); return { holidayByDate: new Map() }; } }));
beforeEach(() => {
  mocks.holiday.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 11, 12));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
function day(iso: string) { return document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`)!; }
function single(extra: Partial<KoochSingleDatePickerProps> = {}) {
  const onChange = vi.fn();
  const props: KoochSingleDatePickerProps = { id: "date", mode: "single", value: "2026-03-10", onChange, calendarType: "gregorian", showMonthYearSelectors: "inline", yearRange: { min: 2020, max: 2027 }, ...extra };
  const view = render(<KoochDatePicker {...props} />);
  fireEvent.click(document.getElementById("date")!);
  return { ...view, onChange, props, header: () => document.querySelector<HTMLButtonElement>('button[aria-controls="date-month-year"]')! };
}
function range(extra: Partial<KoochDateRangePickerProps> = {}) {
  const onChange = vi.fn();
  const props: KoochDateRangePickerProps = { id: "date", mode: "range", value: { startDate: "2026-03-10", endDate: "2026-03-15" }, onChange, calendarType: "gregorian", ...extra };
  render(<KoochDatePicker {...props} />); fireEvent.click(document.getElementById("date")!);
  return { onChange, props };
}

it("replaces only the day grid, highlights the visible month/year, and toggles without committing", () => {
  const view = single(); fireEvent.click(view.header());
  expect(document.querySelector("[data-calendar-date]")).toBeNull();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "ماه مارس" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "سال ۲۰۲۶" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(screen.getByRole("grid", { name: "انتخاب ماه" })).getAllByRole("button")).toHaveLength(12);
  fireEvent.click(view.header()); expect(day("2026-03-10")).toBeTruthy();
  expect(view.onChange).not.toHaveBeenCalled();
});

it("preserves month on year changes and year on month changes; returning preserves the selected draft", () => {
  const view = single(); fireEvent.click(day("2026-03-12")); fireEvent.click(view.header());
  fireEvent.click(screen.getByRole("button", { name: "سال ۲۰۲۴" }));
  expect(view.header().textContent).toBe("مارس ۲۰۲۴");
  fireEvent.click(screen.getByRole("button", { name: "ماه فوریه" }));
  expect(view.header().textContent).toBe("فوریه ۲۰۲۴");
  expect(view.onChange).not.toHaveBeenCalled();
  expect(document.querySelector("[data-month-year-panel]")).toBeNull();
  expect(day("2024-02-29")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith("2026-03-12");
});

it("scrolls the year grid locally to the visible year when opened", () => {
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) { return this.dataset.year === "2026" ? 280 : 0; });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(36);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(160);
  const view = single(); fireEvent.click(view.header());
  expect(document.querySelector("[data-year-scroll]")!.scrollTop).toBe(218);
});

it.each([
  ["single", "month"], ["single", "year"], ["range", "month"], ["range", "year"],
] as const)("automatically returns after explicit %s %s-first selection, without committing", (mode, first) => {
  const view = mode === "single" ? single() : range({ showMonthYearSelectors: "inline", yearRange: { min: 2020, max: 2027 } });
  fireEvent.click(document.querySelector('[data-picker-month-year-toggle]')!);
  const month = () => fireEvent.click(screen.getByRole("button", { name: "ماه فوریه" }));
  const year = () => fireEvent.click(screen.getByRole("button", { name: "سال ۲۰۲۴" }));
  (first === "month" ? month : year)();
  expect(document.querySelector('[data-month-year-panel]')).toBeTruthy();
  expect(view.onChange).not.toHaveBeenCalled();
  (first === "month" ? year : month)();
  expect(document.querySelector('[data-month-year-panel]')).toBeNull();
  expect(day("2024-02-29")).toBeTruthy();
  expect(document.activeElement?.getAttribute("data-calendar-date")).toMatch(/^2024-02-/);
  expect(view.onChange).not.toHaveBeenCalled();
});

it.each(["jalali", "gregorian"] as const)("counts highlighted %s options explicitly and resets tracking on reopen", calendarType => {
  const view = single({ calendarType, yearRange: calendarType === "jalali" ? { min: 1400, max: 1407 } : { min: 2020, max: 2027 } });
  const monthName = calendarType === "gregorian" ? "مارس" : "اسفند";
  const yearName = calendarType === "gregorian" ? "۲۰۲۶" : "۱۴۰۴";
  fireEvent.click(view.header());
  const selected = screen.getByRole("button", { name: `ماه ${monthName}` });
  expect(selected.getAttribute("title")).toBe(monthName);
  expect(selected.textContent).toMatch(/^[۰-۹]+$/);
  fireEvent.click(selected);
  expect(document.querySelector('[data-month-year-panel]')).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: `سال ${yearName}` }));
  expect(document.querySelector('[data-month-year-panel]')).toBeNull();
  fireEvent.click(view.header());
  fireEvent.click(screen.getByRole("button", { name: `سال ${yearName}` }));
  expect(document.querySelector('[data-month-year-panel]')).toBeTruthy();
  expect(view.onChange).not.toHaveBeenCalled();
});

it("keeps year column count, semantic rows and keyboard movement synchronized on resize", () => {
  let resize: ResizeObserverCallback = () => {};
  const original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { constructor(callback: ResizeObserverCallback) { resize = callback; } observe() {} disconnect() {} } as unknown as typeof ResizeObserver;
  try {
    const view = single(); fireEvent.click(view.header());
    const years = screen.getByRole("grid", { name: "انتخاب سال" });
    expect(years.style.gridTemplateColumns).toContain("repeat(2,");
    Object.defineProperty(years, "clientWidth", { configurable: true, value: 240 });
    // The local observer is the final observer installed for this inline panel.
    act(() => resize([], {} as ResizeObserver));
    expect(years.style.gridTemplateColumns).toContain("repeat(3,");
    const current = within(years).getByRole("button", { name: "سال ۲۰۲۶" });
    fireEvent.focus(current); fireEvent.keyDown(current, { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("سال ۲۰۲۳");
    expect(view.onChange).not.toHaveBeenCalled();
  } finally { globalThis.ResizeObserver = original; }
});

it("respects explicit years and partially valid boundary months", () => {
  const view = single({ minDate: "2026-03-15", maxDate: "2026-05-10", value: "2026-03-20" }); fireEvent.click(view.header());
  expect(screen.queryByRole("button", { name: "سال ۲۰۲۵" })).toBeNull();
  expect(screen.getByRole("button", { name: "ماه فوریه" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "ماه مارس" })).toHaveProperty("disabled", false);
  expect(screen.getByRole("button", { name: "ماه ژوئن" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "ماه مه" }));
  fireEvent.click(screen.getByRole("button", { name: "نمایش روزها" }));
  expect(day("2026-05-10").disabled).toBe(false); expect(day("2026-05-11").disabled).toBe(true);
  expect(screen.getByRole("button", { name: "ماه بعد" })).toHaveProperty("disabled", true);
  expect(view.onChange).not.toHaveBeenCalled();
});

it("uses relative calendar years, preserves out-of-window saved values, and does not silently clamp selection", () => {
  const view = single({ value: "1920-01-15", maxDate: "2026-12-11", yearRange: { past: 90, future: 0 } }); fireEvent.click(view.header());
  expect(screen.getByRole("button", { name: "سال ۱۹۲۰" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "سال ۱۹۳۶" })).toHaveProperty("disabled", false);
  expect(screen.queryByRole("button", { name: "سال ۱۹۳۵" })).toBeNull();
  expect(screen.queryByRole("button", { name: "سال ۲۰۲۷" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "نمایش روزها" })); fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith("1920-01-15");
});

it("preserves underlying visible context across Jalali/Gregorian switching", () => {
  const view = single({ value: "2026-12-11", calendarType: "jalali", yearRange: { past: 5, future: 1 } });
  const before = view.header().textContent; fireEvent.click(view.header());
  fireEvent.click(screen.getByRole("button", { name: "ماه آبان" }));
  const navigated = view.header().textContent;
  expect(navigated).not.toBe(before);
  fireEvent.click(screen.getByRole("button", { name: "تقویم میلادی" }));
  expect(view.header().textContent).toContain("۲۰۲۶");
  fireEvent.click(screen.getByRole("button", { name: "تقویم شمسی" }));
  expect(view.header().textContent).toBe(navigated);
  expect(view.onChange).not.toHaveBeenCalled();
});

it.each(["auto", 1, 2] as const)("keeps range month count %s and matching metadata scope", count => {
  range({ visibleMonthCount: count });
  const grid = document.querySelector("[data-visible-month-count]")!;
  expect(grid.children).toHaveLength(count === 1 ? 1 : 2);
  if (count === "auto") expect(grid.children[1].className).toContain("hidden sm:block");
  if (count === 2) expect(grid.children[1].className).not.toContain("hidden");
  expect(mocks.holiday).toHaveBeenLastCalledWith(expect.objectContaining({ monthCount: count === "auto" ? undefined : count, includeResponsiveSecondMonth: count === "auto" }));
  expect(document.querySelector('button[aria-controls="date-month-year"]')).toBeNull();
});

it("navigates from the second range header while preserving order and independent endpoints", () => {
  const { onChange } = range({ showMonthYearSelectors: "inline", yearRange: { min: 2024, max: 2027 }, visibleMonthCount: 2, independentEndpoints: true });
  fireEvent.click(screen.getByRole("button", { name: "آوریل ۲۰۲۶" }));
  expect(screen.getByRole("button", { name: "ماه آوریل" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "ماه ژوئن" }));
  expect(screen.getByRole("button", { name: "مه ۲۰۲۶" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "ژوئن ۲۰۲۶" })).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "نمایش روزها" }));
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-10", endDate: "2026-03-15" });
});

it("keeps native selectors opt-in and reservation defaults unchanged", () => {
  const view = single({ showMonthYearSelectors: true, yearRange: undefined });
  expect(screen.getByRole("combobox", { name: "سال" })).toBeTruthy();
  expect(document.querySelector("[data-month-year-panel]")).toBeNull();
  view.unmount();
  range();
  expect(screen.queryByRole("combobox", { name: "سال" })).toBeNull();
  expect(document.querySelector("[data-month-year-panel]")).toBeNull();
});

it("validates configured navigation windows without changing date selection rules", () => {
  const bounds = { yearRange: { min: 2024, max: 2025 }, minDate: "2024-03-15", maxDate: "2025-02-10" };
  expect(getCalendarNavigationBounds("gregorian", bounds)).toMatchObject({ firstYear: 2024, lastYear: 2025 });
  expect(isCalendarMonthOutsideBounds(dayjs("2023-12-01"), "gregorian", bounds)).toBe(true);
  expect(toCalendarIsoDate(navigateCalendarTo(dayjs("2026-01-01"), "gregorian", 2026, 11, bounds))).toBe("2025-02-01");
  expect(getCalendarNavigationBounds("gregorian", { yearRange: { past: -1 } })).toMatchObject({ firstYear: 1, lastYear: 0 });
  expect(getCalendarNavigationBounds("gregorian", { maxDate: "2200-12-31" }).lastYear).toBe(2200);
});

it("keeps second-month navigation bounded and outside-window trailing days disabled", () => {
  const { onChange } = range({ value: { startDate: "2026-12-01", endDate: "2026-12-03" }, showMonthYearSelectors: "inline", yearRange: { min: 2026, max: 2026 }, visibleMonthCount: 2 });
  expect(day("2027-01-05").disabled).toBe(true);
  expect(screen.getByRole("button", { name: "ماه بعد" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "ژانویه ۲۰۲۷" }));
  fireEvent.click(screen.getByRole("button", { name: "سال ۲۰۲۶" }));
  expect(screen.getByRole("button", { name: "ژانویه ۲۰۲۶" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "فوریه ۲۰۲۶" })).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
});

it("keeps range visible context on calendar round trips", () => {
  const { onChange } = range({ calendarType: "jalali", showMonthYearSelectors: "inline", yearRange: { past: 5, future: 1 } });
  const header = document.querySelector<HTMLButtonElement>('[data-picker-month-year-toggle]')!;
  fireEvent.click(header); fireEvent.click(screen.getByRole("button", { name: "ماه آبان" }));
  const title = document.querySelector('[data-picker-month-year-toggle]')!.textContent;
  fireEvent.click(screen.getByRole("button", { name: "تقویم میلادی" }));
  fireEvent.click(screen.getByRole("button", { name: "تقویم شمسی" }));
  expect(document.querySelector('[data-picker-month-year-toggle]')!.textContent).toBe(title);
  expect(onChange).not.toHaveBeenCalled();
});
it("restores focus in the chosen second range month after automatic return", () => {
  const view = range({ showMonthYearSelectors: "inline", yearRange: { min: 2020, max: 2027 }, visibleMonthCount: 2, disabledDates: ["2024-06-10"] });
  fireEvent.click(screen.getByRole("button", { name: "آوریل ۲۰۲۶" }));
  fireEvent.click(screen.getByRole("button", { name: "سال ۲۰۲۴" }));
  fireEvent.click(screen.getByRole("button", { name: "ماه ژوئن" }));
  expect(document.querySelector('[data-month-year-panel]')).toBeNull();
  expect(document.activeElement?.getAttribute("data-calendar-date")).toBe("2024-06-01");
  expect(view.onChange).not.toHaveBeenCalled();
});

it.each(["jalali", "gregorian"] as const)("keeps birth-style future limits in inline %s navigation", calendarType => {
  const view = single({ value: "2026-12-11", maxDate: "2026-12-11", calendarType, yearRange: { past: 90, future: 0 } });
  expect(day("2026-12-12").disabled).toBe(true);
  expect(screen.getByRole("button", { name: "ماه بعد" })).toHaveProperty("disabled", true);
  fireEvent.click(view.header());
  const current = calendarType === "jalali" ? "۱۴۰۵" : "۲۰۲۶";
  const future = calendarType === "jalali" ? "۱۴۰۶" : "۲۰۲۷";
  expect(screen.getByRole("button", { name: `سال ${current}` }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("button", { name: `سال ${future}` })).toBeNull();
  expect(view.onChange).not.toHaveBeenCalled();
});

it("keeps nested Escape and focus restoration with the inline panel open", async () => {
  const parentChanged = vi.fn(); const onChange = vi.fn();
  render(<KoochDialog open onOpenChange={parentChanged} title="فرم والد">
    <KoochDatePicker id="nested" mode="single" value="2026-12-11" onChange={onChange} showMonthYearSelectors="inline" yearRange={{ past: 1, future: 0 }} />
  </KoochDialog>);
  const trigger = await screen.findByRole("button", { name: "تاریخ" }); fireEvent.click(trigger);
  fireEvent.click(document.querySelector<HTMLButtonElement>('[aria-controls="nested-month-year"]')!);
  const year = screen.getByRole("button", { name: "سال ۱۴۰۵" }); year.focus();
  fireEvent.keyDown(year, { key: "Escape" });
  expect(document.querySelector('[data-month-year-panel]')).toBeNull();
  expect(document.getElementById("nested-popup")).not.toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => expect(document.getElementById("nested-popup")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(parentChanged).not.toHaveBeenCalled(); expect(onChange).not.toHaveBeenCalled();
});

it.each(["single", "range"] as const)("prevents the Today shortcut bypassing configured %s year limits", mode => {
  if (mode === "single") single({ value: "2024-03-10", yearRange: { min: 2020, max: 2024 } });
  else range({ value: { startDate: "2024-03-10", endDate: "2024-03-15" }, showMonthYearSelectors: "inline", yearRange: { min: 2020, max: 2024 } });
  expect(screen.getByRole("button", { name: "برو به امروز" })).toHaveProperty("disabled", true);
});

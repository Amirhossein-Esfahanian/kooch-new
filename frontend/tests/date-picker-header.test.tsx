import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";
import { AccommodationSearchBox } from "@/components/AccommodationSearchBox";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const range = { startDate: "2030-08-20", endDate: "2030-08-24" };
function picker(mode: "single" | "range", showTitle?: boolean, showGregorianToggle?: boolean) {
  const props = { id: "header", calendarType: "gregorian" as const, showTitle, showGregorianToggle, onChange: vi.fn() };
  return mode === "single" ? <KoochDatePicker {...props} mode="single" value={range.startDate} />
    : <KoochDatePicker {...props} mode="range" value={range} />;
}
it.each(["single", "range"] as const)("keeps %s title/switch enabled by default", mode => {
  render(picker(mode)); fireEvent.click(document.getElementById("header")!);
  const popup = document.getElementById("header-popup")!;
  expect(popup.querySelector('[data-picker-header-controls]')).toBeTruthy();
  expect(within(popup).getByText(mode === "single" ? "انتخاب تاریخ" : "انتخاب بازه سفر")).toBeTruthy();
  expect(popup.querySelector('[data-picker-calendar-toggle]')).toBeTruthy();
});
it.each([
  ["single", false, false], ["range", false, false],
  ["single", false, true], ["range", false, true],
  ["single", true, false], ["range", true, false],
] as const)("preserves independent %s header visibility title=%s switch=%s and accessible name", (mode, showTitle, showSwitch) => {
  render(picker(mode, showTitle, showSwitch)); fireEvent.click(document.getElementById("header")!);
  const name = mode === "single" ? "انتخاب تاریخ" : "انتخاب بازه سفر";
  const popup = screen.getByRole("dialog", { name });
  expect(Boolean(popup.querySelector('[data-picker-header-controls]'))).toBe(showTitle || showSwitch);
  expect(Boolean(within(popup).queryByText(name))).toBe(showTitle);
  expect(Boolean(popup.querySelector('[data-picker-calendar-toggle]'))).toBe(showSwitch);
  expect(popup.querySelector('[data-picker-month-title]')?.textContent).toContain("اوت");
});
it.each([1, 2] as const)("places each range title in the exact same full-width panel as its own day grid (%s months)", count => {
  render(<KoochCompactDateRangePicker id="months" calendarType="gregorian" value={range} onChange={vi.fn()} visibleMonthCount={count} />);
  fireEvent.click(document.getElementById("months")!);
  const popup = document.getElementById("months-popup")!;
  const panels = popup.querySelectorAll('[data-calendar-month-panel]'); expect(panels).toHaveLength(count);
  for (const panel of panels) {
    const heading = panel.querySelector('[data-picker-month-title]')!;
    const grid = panel.querySelector('[role="grid"]')!;
    expect(heading.parentElement).toBe(grid.parentElement);
    expect(heading.textContent).toBe(grid.getAttribute("aria-label"));
    expect(heading.className).toContain("text-sm");
    expect(heading.querySelector('[data-picker-nav]')).toBeNull();
    expect(grid.querySelectorAll('[role="columnheader"]')).toHaveLength(7);
  }
  for (const arrow of popup.querySelectorAll('[data-picker-nav]')) expect(arrow.closest('[data-calendar-month-panel]')).toBeNull();
});
it.each(["single", "range"] as const)("keeps %s calendar switching functional without committing a date", mode => {
  const changed = vi.fn();
  const build = (visible = true) => mode === "single" ? <KoochDatePicker id="switch" mode="single" value={range.startDate} onChange={changed} showGregorianToggle={visible} />
    : <KoochDatePicker id="switch" mode="range" value={range} onChange={changed} showGregorianToggle={visible} />;
  const view = render(build());
  fireEvent.click(document.getElementById("switch")!);
  fireEvent.click(screen.getByRole("button", { name: "تقویم میلادی" }));
  expect(screen.getByRole("button", { name: "تقویم شمسی" })).toBeTruthy();
  expect(document.querySelector('[data-picker-month-title]')?.textContent).toContain("اوت");
  view.rerender(build(false));
  expect(document.querySelector('[data-picker-calendar-toggle]')).toBeNull();
  expect(document.querySelector('[data-picker-month-title]')?.textContent).toContain("اوت");
  expect(changed).not.toHaveBeenCalled();
});
it("forwards homepage header opt-ins without changing SearchBox defaults or its calendar", () => {
  const props = { initialValues: { checkIn: range.startDate, checkOut: range.endDate } };
  const view = render(<AccommodationSearchBox {...props} datePickerShowTitle={false} datePickerShowGregorianToggle={false} />);
  fireEvent.click(document.querySelector('[data-combined-date-field]')!);
  const popup = screen.getByRole("dialog", { name: "انتخاب تاریخ اقامت" });
  expect(popup.querySelector('[data-picker-header-controls]')).toBeNull();
  const month = popup.querySelector('[data-picker-month-title]')?.textContent;
  view.rerender(<AccommodationSearchBox {...props} />);
  expect(within(popup).getByText("انتخاب تاریخ اقامت")).toBeTruthy();
  expect(within(popup).getByRole("button", { name: "تقویم میلادی" })).toBeTruthy();
  expect(popup.querySelector('[data-picker-month-title]')?.textContent).toBe(month);
});
it("keeps inline month/year controls available when the optional top row is hidden", () => {
  render(<KoochDatePicker id="panel" mode="range" value={range} onChange={vi.fn()} showMonthYearSelectors="inline" showTitle={false} showGregorianToggle={false} />);
  fireEvent.click(document.getElementById("panel")!);
  fireEvent.click(document.querySelector('[data-picker-month-year-toggle]')!);
  expect(screen.getByRole("grid", { name: "انتخاب ماه" })).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.getElementById("panel")?.getAttribute("aria-expanded")).toBe("true");
  expect(document.querySelector('[data-calendar-date]')).toBeTruthy();
});
it("hides controls only on the explicit homepage instance, not all SearchBox consumers", () => {
  const homepage = readFileSync("app/page.tsx", "utf8");
  expect(homepage).toContain("datePickerShowTitle={false}");
  expect(homepage).toContain("datePickerShowGregorianToggle={false}");
  const results = readFileSync("app/properties/page.tsx", "utf8");
  expect(results).not.toContain("datePickerShowTitle={false}");
  expect(results).not.toContain("datePickerShowGregorianToggle={false}");
});

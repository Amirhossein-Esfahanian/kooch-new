import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KoochDatePicker, type KoochSingleDatePickerProps } from "@/components/KoochDatePicker";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
function open(props: Partial<KoochSingleDatePickerProps> = {}) {
  const change = vi.fn();
  render(<KoochDatePicker mode="single" value="2026-12-11" onChange={change} {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "۱۴۰۵/۰۹/۲۰" }));
  return change;
}
function day(iso: string) { return document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`)!; }

it("immediately commits a birth date and dismisses without a confirmation button", () => {
  const change = open({ autoConfirmOnSelect: true, showMonthYearSelectors: true, maxDate: "2026-12-11" });
  expect(screen.queryByRole("button", { name: "تایید" })).toBeNull();
  fireEvent.click(day("2026-12-10"));
  expect(change).toHaveBeenCalledExactlyOnceWith("2026-12-10");
  expect(document.querySelector("[data-calendar-date]")).toBeNull();
});

it("navigates directly to a month and year in both calendars", () => {
  open({ showMonthYearSelectors: true, maxDate: "2026-12-11" });
  fireEvent.change(screen.getByRole("combobox", { name: "سال" }), { target: { value: "1370" } });
  fireEvent.change(screen.getByRole("combobox", { name: "ماه" }), { target: { value: "0" } });
  expect(day("1991-03-21")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "تقویم میلادی" }));
  fireEvent.change(screen.getByRole("combobox", { name: "سال" }), { target: { value: "1990" } });
  fireEvent.change(screen.getByRole("combobox", { name: "ماه" }), { target: { value: "0" } });
  expect(day("1990-01-01")).toBeTruthy();
});

it.each(["jalali", "gregorian"] as const)("blocks future days and month/year navigation in %s", calendar => {
  const change = open({ autoConfirmOnSelect: true, showMonthYearSelectors: true, maxDate: "2026-12-11" });
  if (calendar === "gregorian") fireEvent.click(screen.getByRole("button", { name: "تقویم میلادی" }));
  expect(day("2026-12-12").disabled).toBe(true);
  fireEvent.click(day("2026-12-12"));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "ماه بعد" })).toHaveProperty("disabled", true);
  const years = screen.getByRole("combobox", { name: "سال" }) as HTMLSelectElement;
  const currentYear = calendar === "jalali" ? 1405 : 2026;
  expect(Array.from(years.options).some(option => Number(option.value) > currentYear)).toBe(false);
  fireEvent.change(years, { target: { value: String(currentYear - 1) } });
  fireEvent.change(screen.getByRole("combobox", { name: "ماه" }), { target: { value: "11" } });
  fireEvent.change(years, { target: { value: String(currentYear) } });
  expect(screen.getByRole("combobox", { name: "ماه" })).toHaveProperty("value", calendar === "jalali" ? "8" : "11");
  expect(day("2026-12-12").disabled).toBe(true);
});

it("preserves the default arrow navigation and explicit confirmation", () => {
  const change = open();
  expect(screen.queryByRole("combobox", { name: "سال" })).toBeNull();
  fireEvent.click(day("2026-12-10"));
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(change).toHaveBeenCalledExactlyOnceWith("2026-12-10");
});

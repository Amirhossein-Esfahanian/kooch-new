import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { KoochDatePicker } from "@/components/KoochDatePicker";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
it("keeps one reservation range dialog title, close control and calendar switch", async () => {
  render(<KoochDatePicker id="modal" mode="range" openOnDialog showTitle={false}
    value={{ startDate: "2030-03-10", endDate: "2030-03-12" }} onChange={vi.fn()} />);
  fireEvent.click(document.getElementById("modal")!);
  const dialog = await screen.findByRole("dialog", { name: "انتخاب بازه سفر" });
  expect(screen.getAllByText("انتخاب بازه سفر")).toHaveLength(1);
  expect(within(dialog).getByRole("button", { name: "بستن" })).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "تقویم میلادی" })).toBeTruthy();
  for (const path of ["components/reservations/ManualReservationDialog.tsx", "components/promotions/PromotionWorkspace.tsx"])
    expect(readFileSync(path, "utf8")).toMatch(/openOnDialog\s+showTitle=\{false\}/);
});

it("integrates sibling calendar/input/clear controls without nesting buttons or changing clear commits", () => {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState<string | null>("2030-03-10");
    return <KoochDatePicker id="integrated" mode="single" manualInput clearable value={value}
      onChange={next => { changed(next); setValue(next); }} />;
  }
  render(<Host />);
  const input = document.getElementById("integrated")!;
  const calendar = document.getElementById("integrated-calendar")!;
  const clear = screen.getByRole("button", { name: "پاک کردن تاریخ" }) as HTMLButtonElement;
  const field = input.closest('[data-clearable="true"]')!;
  expect(field.contains(calendar)).toBe(true); expect(field.contains(clear)).toBe(true);
  expect(field.querySelector("button button")).toBeNull();
  expect(input.className).toContain("h-10");
  fireEvent.click(clear); expect(changed).toHaveBeenCalledExactlyOnceWith(null);
  expect(clear.disabled).toBe(true); expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(clear); expect(changed).toHaveBeenCalledTimes(1);
});
it("keeps an empty clear icon disabled and allows discarding an uncommitted manual draft once", () => {
  const changed = vi.fn();
  render(<KoochDatePicker id="empty" mode="single" manualInput clearable value={null} onChange={changed} />);
  const clear = screen.getByRole("button", { name: "پاک کردن تاریخ" }) as HTMLButtonElement;
  expect(clear.disabled).toBe(true);
  fireEvent.change(document.getElementById("empty")!, { target: { value: "۱۴۰۴/۰۲/" } });
  expect(clear.disabled).toBe(false);
  fireEvent.click(clear);
  expect(changed).toHaveBeenCalledExactlyOnceWith(null);
  expect((document.getElementById("empty") as HTMLInputElement).value).toBe("");
  expect(clear.disabled).toBe(true); expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["gregorian", "jalali"] as const)("keeps unmirrored RTL arrow direction and actual %s navigation/bounds", calendarType => {
  const changed = vi.fn();
  render(<KoochDatePicker id="arrows" mode="single" calendarType={calendarType} value="2026-04-20"
    onChange={changed} showMonthYearSelectors="inline" minDate="2026-03-10" maxDate="2026-05-10" />);
  fireEvent.click(document.getElementById("arrows")!);
  const previous = screen.getByRole("button", { name: "ماه قبل" }) as HTMLButtonElement;
  const next = screen.getByRole("button", { name: "ماه بعد" }) as HTMLButtonElement;
  expect(previous.getAttribute("data-navigation-side")).toBe("previous");
  expect(previous.querySelector('[dir="ltr"]')?.textContent).toBe("›");
  expect(next.querySelector('[dir="ltr"]')?.textContent).toBe("‹");
  const title = () => document.querySelector('[data-picker-month-title]')!.textContent;
  const initial = title(); fireEvent.click(previous); expect(title()).not.toBe(initial);
  expect(previous.disabled).toBe(true);
  fireEvent.click(next); expect(title()).toBe(initial);
  fireEvent.click(next); expect(next.disabled).toBe(true);
  expect(changed).not.toHaveBeenCalled();
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));

it.each(["single", "separate", "combined", "compact"] as const)("clears %s once without opening and restores the trigger focus", async mode => {
  const changed = vi.fn();
  function Host() {
    const [date, setDate] = useState<string | null>("2026-03-10");
    const [range, setRange] = useState<{ startDate: string | null; endDate: string | null }>({ startDate: "2026-03-10", endDate: "2026-03-15" });
    const onRange = (value: typeof range) => { changed(value); setRange(value); };
    return mode === "single"
      ? <KoochDatePicker id="clear-test" mode="single" clearable aria-required value={date} onChange={value => { changed(value); setDate(value); }} />
      : mode === "compact"
        ? <KoochCompactDateRangePicker id="clear-test" clearable value={range} onChange={onRange} />
        : <KoochDatePicker id="clear-test" mode="range" clearable combinedField={mode === "combined"} value={range} onChange={onRange} />;
  }
  render(<Host />);
  const clear = screen.getByRole("button", { name: mode === "single" ? "پاک کردن تاریخ" : "پاک کردن بازه" });
  expect(clear.getAttribute("type")).toBe("button");
  expect(clear.parentElement?.closest("button")).toBeNull();
  fireEvent.click(clear);
  expect(changed).toHaveBeenCalledExactlyOnceWith(mode === "single" ? null : { startDate: null, endDate: null });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /پاک کردن/ })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(document.getElementById("clear-test")));
  if (mode === "single") expect(document.activeElement?.getAttribute("aria-required")).toBe("true");
  fireEvent.click(document.getElementById("clear-test")!);
  expect(document.querySelector('[aria-pressed="true"][data-calendar-date]')).toBeNull();
});

it.each(["single", "range"] as const)("keeps %s clear opt-in and hidden for empty values", mode => {
  const props = mode === "single"
    ? { mode, value: "2026-03-10", onChange: vi.fn() }
    : { mode, value: { startDate: "2026-03-10", endDate: null }, onChange: vi.fn() };
  const view = render(<KoochDatePicker {...props} />);
  expect(screen.queryByRole("button", { name: /پاک کردن/ })).toBeNull();
  view.rerender(mode === "single"
    ? <KoochDatePicker mode="single" clearable value={null} onChange={vi.fn()} />
    : <KoochDatePicker mode="range" clearable value={{ startDate: null, endDate: null }} onChange={vi.fn()} />);
  expect(screen.queryByRole("button", { name: /پاک کردن/ })).toBeNull();
});

it("clears an open invalid range draft and its validation, without a stale later commit", () => {
  const onChange = vi.fn();
  const view = render(<KoochDatePicker id="draft" mode="range" clearable independentEndpoints calendarType="gregorian"
    value={{ startDate: "2026-03-10", endDate: "2026-03-15" }} onChange={onChange} />);
  fireEvent.click(document.getElementById("draft-end")!);
  fireEvent.click(document.querySelector('[data-calendar-date="2026-03-05"]')!);
  expect(screen.queryByRole("alert")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن بازه" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ startDate: null, endDate: null });
  view.rerender(<KoochDatePicker id="draft" mode="range" clearable independentEndpoints calendarType="gregorian"
    value={{ startDate: null, endDate: null }} onChange={onChange} />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(document.getElementById("draft")!);
  expect(document.querySelector('[data-calendar-date][aria-pressed="true"]')).toBeNull();
  expect((screen.getByRole("button", { name: "تایید" }) as HTMLButtonElement).disabled).toBe(true);
});

it("discards a single-date draft and validation when cleared while open", () => {
  const onChange = vi.fn();
  const view = render(<KoochDatePicker id="single-draft" mode="single" clearable calendarType="gregorian"
    value="2026-03-10" onChange={onChange} />);
  fireEvent.click(document.getElementById("single-draft")!);
  fireEvent.click(document.querySelector('[data-calendar-date="2026-03-12"]')!);
  view.rerender(<KoochDatePicker id="single-draft" mode="single" clearable calendarType="gregorian"
    maxDate="2026-03-11" value="2026-03-10" onChange={onChange} />);
  expect(screen.queryByRole("alert")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  view.rerender(<KoochDatePicker id="single-draft" mode="single" clearable calendarType="gregorian"
    value={null} onChange={onChange} />);
  fireEvent.click(document.getElementById("single-draft")!);
  expect(document.querySelector('[data-calendar-date][aria-pressed="true"]')).toBeNull();
});

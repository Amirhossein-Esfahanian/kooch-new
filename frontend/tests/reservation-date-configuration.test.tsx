import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { reservationDateOptions } from "@/lib/reservation-date-options";
import { getDateRangeValidationError } from "@/lib/date-utils";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
const original = { startDate: "2030-08-20", endDate: "2030-08-24" };
function day(iso: string) {
  const node = document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`);
  expect(node, iso).toBeTruthy(); return node!;
}
function setup(combinedField = true, explicit = false) {
  const onChange = vi.fn();
  const props = { ...reservationDateOptions, calendarType: "gregorian" as const, id: "stay", combinedField, value: original, onChange };
  render(explicit ? <KoochDatePicker mode="range" {...props} /> : <KoochCompactDateRangePicker {...props} />);
  return { onChange, open: (end = false) => {
    fireEvent.click(document.querySelector(end && combinedField ? '[data-date-endpoint="endDate"]' : end ? '#stay-end' : '#stay')!);
  } };
}
it.each([true, false])("preserves check-in when editing checkout (combined=%s)", combined => {
  const view = setup(combined); view.open(true);
  fireEvent.click(day("2030-08-25"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ ...original, endDate: "2030-08-25" });
});
it.each([true, false])("preserves valid checkout when editing check-in (combined=%s)", combined => {
  const view = setup(combined); view.open();
  fireEvent.click(day("2030-08-21"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ ...original, startDate: "2030-08-21" });
});
it("requires a new checkout after invalidation and never commits an incomplete range", () => {
  const view = setup(); view.open();
  fireEvent.click(day("2030-08-25"));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2030-08-26"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2030-08-25", endDate: "2030-08-26" });
});
it("rejects same-day and earlier checkout without changing check-in", () => {
  const view = setup(); view.open(true);
  fireEvent.click(day("2030-08-20"));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2030-08-19"));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2030-08-21"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ ...original, endDate: "2030-08-21" });
});
it("keeps explicit Admin confirmation and combined endpoint keyboard access", () => {
  const view = setup(true, true);
  fireEvent.keyDown(document.getElementById("stay")!, { key: "ArrowLeft" });
  fireEvent.click(day("2030-08-25"));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ ...original, endDate: "2030-08-25" });
});
it("keeps exclusive one-night semantics without treating interior inventory dates as endpoint bans", () => {
  expect(getDateRangeValidationError({ startDate: "2030-08-20", endDate: "2030-08-21" }, reservationDateOptions)).toBeNull();
  expect(getDateRangeValidationError({ startDate: "2030-08-20", endDate: "2030-08-20" }, reservationDateOptions)).not.toBeNull();
  expect(getDateRangeValidationError(original, { ...reservationDateOptions, disabledDates: ["2030-08-22"] })).toBeNull();
  // disabledDates still means a disabled calendar endpoint, not nightly inventory.
  expect(getDateRangeValidationError(original, { ...reservationDateOptions, disabledDates: [original.endDate] })).not.toBeNull();
});
it("keeps booking controls button-only with no selectors, manual text or clear controls", () => {
  const view = setup(); view.open();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: "پاک کردن بازه" })).toBeNull();
});

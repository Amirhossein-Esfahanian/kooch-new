import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KoochDatePicker, type KoochDateRangePickerProps, type KoochSingleDatePickerProps } from "@/components/KoochDatePicker";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";
import { getDateRangeValidationError, isDateDisabled } from "@/lib/date-utils";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));

const original = { startDate: "2026-03-10", endDate: "2026-03-15" };

it("preserves each trigger's existing placeholder digit policy", () => {
  const view = render(<KoochDatePicker id="placeholder" mode="single" label={null} value={null} onChange={vi.fn()} placeholder="Date 1 ٢" />);
  expect(document.getElementById("placeholder")!.textContent).toBe("Date 1 ٢");
  view.rerender(<KoochDatePicker id="placeholder" mode="range" value={{ startDate: null, endDate: null }} onChange={vi.fn()} placeholderStart="Date 1 ٢" />);
  expect(document.getElementById("placeholder")!.getAttribute("aria-label")).toContain("Date ۱ ٢");
});
function day(iso: string) {
  const node = document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`);
  expect(node, iso).toBeTruthy();
  return node!;
}
function confirm() { return screen.getByRole("button", { name: "تایید" }) as HTMLButtonElement; }
function range(overrides: Partial<KoochDateRangePickerProps> = {}) {
  let props: KoochDateRangePickerProps = { mode: "range", id: "range", calendarType: "gregorian", value: original, onChange: vi.fn(), ...overrides };
  const view = render(<KoochDatePicker {...props} />);
  return { ...view, onChange: props.onChange,
    open: (end = false) => fireEvent.click(document.getElementById(end ? "range-end" : "range")!),
    update: (next: Partial<KoochDateRangePickerProps>) => { props = { ...props, ...next }; view.rerender(<KoochDatePicker {...props} />); },
  };
}

it.each([false, true])("independent editing preserves the other endpoint (end=%s)", end => {
  const view = range({ independentEndpoints: true }); view.open(end);
  fireEvent.click(day(end ? "2026-03-18" : "2026-03-12"));
  fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith(end
    ? { startDate: "2026-03-10", endDate: "2026-03-18" }
    : { startDate: "2026-03-12", endDate: "2026-03-15" });
});

it("clears an invalidated draft end and requires reselection", () => {
  const view = range({ independentEndpoints: true }); view.open();
  fireEvent.click(day("2026-03-20"));
  expect(day("2026-03-15").getAttribute("aria-pressed")).toBe("false");
  expect(confirm().disabled).toBe(true);
  fireEvent.click(day("2026-03-22")); fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-20", endDate: "2026-03-22" });
});

it("rejects an invalid end without silently moving the start", () => {
  const view = range({ independentEndpoints: true }); view.open(true);
  fireEvent.click(day("2026-03-05"));
  expect(screen.getByRole("alert").textContent).toContain("پیش از تاریخ شروع");
  expect(day("2026-03-10").getAttribute("aria-pressed")).toBe("true");
  expect(confirm().disabled).toBe(true);
  fireEvent.click(day("2026-03-18")); fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-10", endDate: "2026-03-18" });
});

it("retains default restart and earlier-second-day reorder behavior", () => {
  const view = range(); view.open(true);
  fireEvent.click(day("2026-03-12"));
  expect(confirm().disabled).toBe(true);
  fireEvent.click(day("2026-03-05")); fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-05", endDate: "2026-03-12" });
});

it.each([true, false])("same-day acceptance is configurable (allow=%s)", allowSameDay => {
  const view = range({ allowSameDay }); view.open();
  fireEvent.click(day("2026-03-10")); fireEvent.click(day("2026-03-10"));
  expect(confirm().disabled).toBe(!allowSameDay);
  if (allowSameDay) { fireEvent.click(confirm()); expect(view.onChange).toHaveBeenCalledOnce(); }
  else { expect(screen.getByRole("alert").textContent).toContain("پس از تاریخ شروع"); expect(view.onChange).not.toHaveBeenCalled(); }
});

it.each([
  ["exclusive", 2, 2, true], ["inclusive", 3, 3, true],
  ["exclusive", 3, undefined, false], ["inclusive", undefined, 2, false],
] as const)("validates %s duration against min=%s/max=%s", (rangeDurationMode, minRangeLength, maxRangeLength, valid) => {
  const view = range({ rangeDurationMode, minRangeLength, maxRangeLength }); view.open();
  fireEvent.click(day("2026-03-10")); fireEvent.click(day("2026-03-12"));
  expect(confirm().disabled).toBe(!valid);
  if (valid) { fireEvent.click(confirm()); expect(view.onChange).toHaveBeenCalledOnce(); }
  else { expect(screen.getByRole("alert").textContent).toContain("طول بازه"); expect(view.onChange).not.toHaveBeenCalled(); }
});

it.each([false, true])("interior disabled-day validation is opt-in (%s)", validateInteriorDates => {
  const view = range({ validateInteriorDates, disabledDates: ["2026-03-12"] }); view.open();
  expect(confirm().disabled).toBe(validateInteriorDates);
  if (!validateInteriorDates) { fireEvent.click(confirm()); expect(view.onChange).toHaveBeenCalledExactlyOnceWith(original); }
  else expect(screen.getByRole("alert").textContent).toContain("تاریخ غیرقابل انتخاب");
});

it.each(["inclusive", "exclusive"] as const)("still enforces disabled endpoints in %s mode", rangeDurationMode => {
  const view = range({ rangeDurationMode, validateInteriorDates: true, disabledDates: ["2026-03-15"] }); view.open();
  expect(confirm().disabled).toBe(true);
  expect(day("2026-03-15").disabled).toBe(true);
  expect(view.onChange).not.toHaveBeenCalled();
});

it("responds to changed bounds and disabled days without discarding the draft", () => {
  const view = range(); view.open();
  fireEvent.click(day("2026-03-11")); fireEvent.click(day("2026-03-18"));
  view.update({ maxDate: "2026-03-17" });
  expect(confirm().disabled).toBe(true);
  expect(document.getElementById("range")!.getAttribute("aria-describedby")).toContain("range-validation");
  view.update({ maxDate: "2026-03-20", minDate: "2026-03-12" });
  expect(confirm().disabled).toBe(true);
  view.update({ minDate: "2026-03-01", validateInteriorDates: true, disabledDates: ["2026-03-14"] });
  expect(confirm().disabled).toBe(true);
  view.update({ disabledDates: [] });
  expect(confirm().disabled).toBe(false);
  fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-11", endDate: "2026-03-18" });
});

it.each([false, true])("syncs semantic controlled changes but not equivalent objects (%s)", changed => {
  const view = range(); view.open();
  fireEvent.click(day("2026-03-12")); fireEvent.click(day("2026-03-18"));
  const next = changed ? { startDate: "2026-03-05", endDate: "2026-03-08" } : { ...original };
  view.update({ value: next, labels: { rangeTitle: "بازه" } });
  fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith(changed ? next : { startDate: "2026-03-12", endDate: "2026-03-18" });
});

it("rechecks a changed disabled-date predicate at explicit commit time", () => {
  let blocked = false;
  const view = range({ validateInteriorDates: true, disabledDates: iso => blocked && iso === "2026-03-12" }); view.open();
  expect(confirm().disabled).toBe(false);
  blocked = true;
  fireEvent.click(confirm());
  expect(view.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("تاریخ غیرقابل انتخاب");
});

it("applies current policy to auto-commit and keeps invalid drafts open", () => {
  const view = range({ autoCommit: true, minRangeLength: 3 }); view.open();
  fireEvent.click(day("2026-03-10")); fireEvent.click(day("2026-03-12"));
  expect(view.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("حداقل ۳");
  fireEvent.click(day("2026-03-10")); fireEvent.click(day("2026-03-14"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-10", endDate: "2026-03-14" });
});

it("validates independent automatic commits", () => {
  const view = range({ independentEndpoints: true, autoCommit: true, minRangeLength: 3 }); view.open(true);
  fireEvent.click(day("2026-03-11"));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2026-03-14"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-10", endDate: "2026-03-14" });
});

it("does not auto-commit when a retained start becomes unavailable", () => {
  const view = range({ autoCommit: true }); view.open();
  fireEvent.click(day("2026-03-10"));
  view.update({ minDate: "2026-03-11" });
  fireEvent.click(day("2026-03-14"));
  expect(view.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("محدودیت‌های فعلی");
});

it("clears stale draft endpoints when the controlled range becomes incomplete", () => {
  const view = range(); view.open();
  fireEvent.click(day("2026-03-12")); fireEvent.click(day("2026-03-18"));
  view.update({ value: { startDate: "2026-03-05", endDate: null } });
  expect(confirm().disabled).toBe(true);
  expect(day("2026-03-18").getAttribute("aria-pressed")).toBe("false");
  expect(view.onChange).not.toHaveBeenCalled();
});

it("forwards opt-in restrictions through the compact wrapper without changing its defaults", () => {
  const onChange = vi.fn();
  render(<KoochCompactDateRangePicker value={original} onChange={onChange} allowSameDay={false} />);
  fireEvent.click(screen.getByRole("button"));
  fireEvent.click(day("2026-03-10")); fireEvent.click(day("2026-03-10"));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("پس از تاریخ شروع");
});

function single(overrides: Partial<KoochSingleDatePickerProps> = {}) {
  let props: KoochSingleDatePickerProps = { mode: "single", id: "single", calendarType: "gregorian", value: "2026-03-10", onChange: vi.fn(), ...overrides };
  const view = render(<KoochDatePicker {...props} />);
  fireEvent.click(document.getElementById("single")!);
  return { onChange: props.onChange, update: (next: Partial<KoochSingleDatePickerProps>) => { props = { ...props, ...next }; view.rerender(<KoochDatePicker {...props} />); } };
}

it.each([false, true])("single date synchronizes changed values only (%s)", changed => {
  const view = single(); fireEvent.click(day("2026-03-12"));
  view.update({ value: changed ? "2026-03-18" : "2026-03-10", placeholder: "تاریخ" });
  fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith(changed ? "2026-03-18" : "2026-03-12");
});

it("single date blocks an invalidated draft and recovers when bounds permit it", () => {
  const view = single(); fireEvent.click(day("2026-03-12"));
  view.update({ maxDate: "2026-03-11" }); expect(confirm().disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("محدودیت‌های فعلی");
  view.update({ maxDate: "2026-03-15" }); fireEvent.click(confirm());
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith("2026-03-12");
});

it.each([false, true])("single date rechecks predicate at commit (immediate=%s)", autoConfirmOnSelect => {
  let blocked = false;
  const view = single({ autoConfirmOnSelect, disabledDates: iso => blocked && iso === "2026-03-12" });
  if (!autoConfirmOnSelect) fireEvent.click(day("2026-03-12"));
  blocked = true;
  fireEvent.click(autoConfirmOnSelect ? day("2026-03-12") : confirm());
  expect(view.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("محدودیت‌های فعلی");
});

it("preserves past-date restrictions and rejects malformed dates and invalid lengths", () => {
  expect(isDateDisabled("2000-01-01", { disablePastDates: true })).toBe(true);
  expect(isDateDisabled("2026-02-30", {})).toBe(true);
  expect(getDateRangeValidationError(original, { minRangeLength: -1 })).toContain("محدودیت طول");
  expect(getDateRangeValidationError(original, { minRangeLength: 5, maxRangeLength: 2 })).toContain("محدودیت طول");
  expect(getDateRangeValidationError({ startDate: null, endDate: null }, {})).toContain("انتخاب کنید");
});

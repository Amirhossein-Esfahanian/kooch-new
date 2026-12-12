import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { KoochDatePicker, type KoochSingleDatePickerProps, type KoochDateRangePickerProps } from "@/components/KoochDatePicker";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));

function type(input: HTMLElement, value: string) { fireEvent.change(input, { target: { value, selectionStart: value.length } }); }
function enter(input: HTMLElement) { fireEvent.keyDown(input, { key: "Enter" }); }
function single(extra: Partial<KoochSingleDatePickerProps> = {}) {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState<string | null>(null);
    return <KoochDatePicker mode="single" manualInput label="تاریخ نمونه" calendarType="gregorian" autoConfirmOnSelect
      value={value} onChange={next => { changed(next); setValue(next); }} {...extra} />;
  }
  const view = render(<Host />);
  return { ...view, changed, input: screen.getByRole("textbox", { name: "تاریخ نمونه" }) as HTMLInputElement };
}
function range(extra: Partial<KoochDateRangePickerProps> = {}) {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState<{ startDate: string | null; endDate: string | null }>({ startDate: null, endDate: null });
    return <KoochDatePicker mode="range" manualInput calendarType="gregorian" autoCommit
      value={value} onChange={next => { changed(next); setValue(next); }} {...extra} />;
  }
  const view = render(<Host />);
  return { ...view, changed, start: screen.getByRole("textbox", { name: "تاریخ رفت" }) as HTMLInputElement,
    end: screen.getByRole("textbox", { name: "تاریخ برگشت" }) as HTMLInputElement };
}

it.each(["2024/02/29", "۲۰۲۴/۰۲/۲۹", "٢٠٢٤/٠٢/٢٩"])("normalizes pasted Gregorian %s and commits once on Enter then blur", text => {
  const { input, changed } = single();
  fireEvent.paste(input, { clipboardData: { getData: () => text } });
  expect(input.value).toBe("۲۰۲۴/۰۲/۲۹");
  expect(changed).not.toHaveBeenCalled();
  enter(input); fireEvent.blur(input);
  expect(changed).toHaveBeenCalledExactlyOnceWith("2024-02-29");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("parses Jalali input on blur, keeps icon/clear separate and preserves required metadata", () => {
  const { input, changed } = single({ calendarType: "jalali", clearable: true, "aria-required": true });
  type(input, "۱۳۹۹۱۲۳۰"); fireEvent.blur(input);
  expect(changed).toHaveBeenCalledExactlyOnceWith("2021-03-20");
  expect(input.required).toBe(true);
  const icon = screen.getByRole("button", { name: "تاریخ نمونه" });
  expect(icon.contains(input)).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
  expect(changed).toHaveBeenLastCalledWith(null);
  expect(input.value).toBe("");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["2023/02/29", "2024/04/31", "2024/02/"])("rejects %s with associated Persian feedback", text => {
  const { input, changed } = single(); type(input, text); enter(input);
  expect(changed).not.toHaveBeenCalled();
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("aria-describedby")).toContain(screen.getByRole("alert").id);
  expect(screen.getByRole("alert").textContent).toContain("تاریخ کامل و معتبر");
  expect(input.validity.valid).toBe(false);
});

it("keeps explicit typed drafts until calendar confirmation and does not commit through Enter/blur", () => {
  const { input, changed } = single({ autoConfirmOnSelect: false });
  type(input, "20240229"); fireEvent.blur(input); enter(input);
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith("2024-02-29");
  expect(input.value).toBe("۲۰۲۴/۰۲/۲۹");
});

it("maps middle edits, deletion next to separators, and paste selection without moving caret to end", async () => {
  const { input } = single(); type(input, "20240131");
  await act(async () => {});
  input.setSelectionRange(5, 7);
  fireEvent.paste(input, { clipboardData: { getData: () => "۰۲" } });
  await act(async () => {});
  expect(input.value).toBe("۲۰۲۴/۰۲/۳۱"); expect(input.selectionStart).toBe(8);
  input.setSelectionRange(5, 5); fireEvent.keyDown(input, { key: "Backspace" });
  await act(async () => {});
  expect(input.value).toBe("۲۰۲۰/۲۳/۱"); expect(input.selectionStart).toBe(3);
});

it("resynchronizes semantic controlled changes but not equivalent rerenders, and Escape discards", () => {
  const changed = vi.fn();
  const props: KoochSingleDatePickerProps = { mode: "single", manualInput: true, calendarType: "gregorian", label: "تاریخ", value: "2024-01-01", onChange: changed };
  const view = render(<KoochDatePicker {...props} />);
  const input = screen.getByRole("textbox") as HTMLInputElement;
  type(input, "2024/02/");
  view.rerender(<KoochDatePicker {...props} />); expect(input.value).toBe("۲۰۲۴/۰۲/");
  view.rerender(<KoochDatePicker {...props} value="2024-03-10" />); expect(input.value).toBe("۲۰۲۴/۰۳/۱۰");
  type(input, "2024/04/"); fireEvent.keyDown(input, { key: "Escape" });
  expect(input.value).toBe("۲۰۲۴/۰۳/۱۰"); expect(changed).not.toHaveBeenCalled();
});

it("blocks stale form submission for invalid, incomplete and valid unconfirmed drafts even with noValidate", () => {
  const submit = vi.fn(event => event.preventDefault());
  render(<form noValidate onSubmit={submit}><KoochDatePicker mode="single" manualInput calendarType="gregorian"
    value="2024-01-01" onChange={vi.fn()} /></form>);
  const input = screen.getByRole("textbox");
  for (const text of ["2024/02/30", "2024/02/", "2024/02/29"]) {
    type(input, text); fireEvent.submit(input.closest("form")!);
    expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toBeTruthy();
  }
  fireEvent.keyDown(input, { key: "Escape" }); fireEvent.submit(input.closest("form")!);
  expect(submit).toHaveBeenCalledOnce();
});

it.each([
  { minDate: "2024-03-01" }, { maxDate: "2024-02-01" }, { disabledDates: ["2024-02-29"] },
  { yearRange: { min: 2025, max: 2026 } }, { disablePastDates: true },
])("validates typed dates using current constraints %j", constraints => {
  const { input, changed } = single(constraints); type(input, "20240229"); enter(input);
  expect(changed).not.toHaveBeenCalled(); expect(screen.getByRole("alert").textContent).toContain("محدودیت");
});

it.each([false, true])("commits a complete unswapped range (combined=%s) and keeps endpoints independent", combinedField => {
  const { start, end, changed } = range({ combinedField, independentEndpoints: true });
  type(start, "20240228"); fireEvent.blur(start); expect(changed).not.toHaveBeenCalled();
  type(end, "20240229"); enter(end); fireEvent.blur(end);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ startDate: "2024-02-28", endDate: "2024-02-29" });
  type(end, "20240227"); enter(end); expect(changed).toHaveBeenCalledTimes(1);
  expect(start.value).toBe("۲۰۲۴/۰۲/۲۸"); expect(screen.getByRole("alert").textContent).toContain("پیش از");
});

it.each([
  { allowSameDay: false }, { minRangeLength: 2 }, { maxRangeLength: 0 },
  { minRangeLength: 3 },
  { minRangeLength: 3, rangeDurationMode: "inclusive" as const },
  { validateInteriorDates: true, disabledDates: ["2024-02-28"] },
])("validates the full manual range under %j", policy => {
  const { start, end, changed } = range(policy);
  type(start, "20240227"); type(end, policy.allowSameDay === false ? "20240227" : "20240229"); enter(end);
  if (policy.minRangeLength === 2) expect(changed).toHaveBeenCalledOnce();
  else if (policy.rangeDurationMode === "inclusive") expect(changed).toHaveBeenCalledOnce();
  else expect(changed).not.toHaveBeenCalled();
});

it("preserves valid independent ends, clears invalidated ends, and confirms explicit ranges", () => {
  const { start, end, changed } = range({ autoCommit: false, independentEndpoints: true, value: { startDate: "2024-02-20", endDate: "2024-02-25" } });
  type(start, "20240222"); expect(end.value).toBe("۲۰۲۴/۰۲/۲۵");
  type(start, "20240226"); expect(end.value).toBe("");
  type(end, "20240228"); enter(end);
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith({ startDate: "2024-02-26", endDate: "2024-02-28" });
});

it("converts a valid typed draft when switching calendars without committing", () => {
  const { input, changed } = single({ autoConfirmOnSelect: false }); type(input, "20210321");
  fireEvent.click(screen.getByRole("button", { name: "تاریخ نمونه" }));
  fireEvent.click(document.querySelector('[data-picker-calendar-toggle]')!);
  expect(input.value).toBe("۱۴۰۰/۰۱/۰۱"); expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith("2021-03-21");
});

it("does not enable editable triggers by default", () => {
  render(<KoochDatePicker mode="single" value={null} onChange={vi.fn()} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByRole("button", { name: "تاریخ" })).toBeTruthy();
});

it("pastes Jalali endpoints and applies inclusive duration without changing ISO values", () => {
  const { start, end, changed } = range({ calendarType: "jalali", rangeDurationMode: "inclusive", minRangeLength: 2, maxRangeLength: 2 });
  fireEvent.paste(start, { clipboardData: { getData: () => "١٤٠٠/٠١/٠١" } });
  fireEvent.paste(end, { clipboardData: { getData: () => "۱۴۰۰/۰۱/۰۲" } });
  fireEvent.blur(end);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ startDate: "2021-03-21", endDate: "2021-03-22" });
});

it("rechecks changed bounds before confirming a valid single draft", () => {
  const changed = vi.fn();
  const props: KoochSingleDatePickerProps = { mode: "single", manualInput: true, calendarType: "gregorian", value: null, onChange: changed };
  const view = render(<KoochDatePicker {...props} />);
  const input = screen.getByRole("textbox"); type(input, "20240229"); enter(input);
  view.rerender(<KoochDatePicker {...props} maxDate="2024-02-28" />);
  expect((screen.getByRole("button", { name: "تایید" }) as HTMLButtonElement).disabled).toBe(true);
  expect(changed).not.toHaveBeenCalled();
  view.rerender(<KoochDatePicker {...props} maxDate="2024-03-01" />);
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith("2024-02-29");
});

it("keeps controlled range drafts on equivalent objects and replaces them on semantic updates", () => {
  const changed = vi.fn();
  const props: KoochDateRangePickerProps = { mode: "range", manualInput: true, independentEndpoints: true, calendarType: "gregorian",
    value: { startDate: "2024-02-20", endDate: "2024-02-25" }, onChange: changed };
  const view = render(<KoochDatePicker {...props} />);
  const end = screen.getByRole("textbox", { name: "تاریخ برگشت" }) as HTMLInputElement;
  type(end, "2024/03/");
  view.rerender(<KoochDatePicker {...props} value={{ ...props.value }} />);
  expect(end.value).toBe("۲۰۲۴/۰۳/");
  view.rerender(<KoochDatePicker {...props} value={{ startDate: "2024-03-01", endDate: "2024-03-05" }} />);
  expect(end.value).toBe("۲۰۲۴/۰۳/۰۵"); expect(changed).not.toHaveBeenCalled();
});

it("does not let outside popup dismissal silently submit the previous date", () => {
  const submit = vi.fn(event => event.preventDefault());
  render(<form noValidate onSubmit={submit}><KoochDatePicker mode="single" manualInput calendarType="gregorian"
    value="2024-01-01" onChange={vi.fn()} /><button type="submit">ثبت فرم</button></form>);
  const input = screen.getByRole("textbox") as HTMLInputElement;
  type(input, "2024/02/");
  fireEvent.click(screen.getByRole("button", { name: "تاریخ" }));
  fireEvent.pointerDown(screen.getByRole("button", { name: "ثبت فرم" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(input.value).toBe("۲۰۲۴/۰۲/");
  fireEvent.submit(input.closest("form")!); expect(submit).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("تاریخ کامل و معتبر");
});

it("keeps default restart semantics and never swaps a manually entered earlier end", () => {
  const { start, end, changed } = range({ value: { startDate: "2024-02-20", endDate: "2024-02-25" } });
  type(start, "20240222"); expect(end.value).toBe("");
  type(end, "20240221"); enter(end);
  expect(changed).not.toHaveBeenCalled(); expect(start.value).toBe("۲۰۲۴/۰۲/۲۲");
});

it("accepts configured same-day ranges with zero exclusive duration", () => {
  const { start, end, changed } = range({ allowSameDay: true, maxRangeLength: 0 });
  type(start, "20240229"); type(end, "20240229"); enter(end);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ startDate: "2024-02-29", endDate: "2024-02-29" });
});

it("does not steal focus from the next field when a valid date commits on blur", async () => {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState<string | null>(null);
    return <><KoochDatePicker mode="single" manualInput autoConfirmOnSelect calendarType="gregorian" value={value}
      onChange={next => { changed(next); setValue(next); }} /><input aria-label="فیلد بعدی" /></>;
  }
  render(<Host />);
  const input = screen.getAllByRole("textbox")[0];
  input.focus(); type(input, "20240229");
  const next = screen.getByRole("textbox", { name: "فیلد بعدی" });
  act(() => next.focus());
  await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });
  expect(document.activeElement).toBe(next);
  expect(changed).toHaveBeenCalledExactlyOnceWith("2024-02-29");
});

it("blocks a required form after clearing without opening the popup", () => {
  function Host() {
    const [value, setValue] = useState<string | null>("2024-02-29");
    return <form><KoochDatePicker mode="single" manualInput clearable aria-required value={value} onChange={setValue} /></form>;
  }
  const view = render(<Host />);
  expect(view.container.querySelector("form")!.checkValidity()).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "پاک کردن تاریخ" }));
  let valid = true;
  act(() => { valid = view.container.querySelector("form")!.checkValidity(); });
  expect(valid).toBe(false);
  expect(screen.getByRole("alert").textContent).toContain("تاریخ الزامی");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("clears a dirty immediate single date exactly once instead of first committing the discarded draft", () => {
  const { input, changed } = single({ clearable: true, value: "2024-01-01" });
  type(input, "20240229");
  const clear = screen.getByRole("button", { name: "پاک کردن تاریخ" });
  fireEvent.blur(input, { relatedTarget: clear });
  fireEvent.click(clear);
  expect(changed).toHaveBeenCalledExactlyOnceWith(null);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("clears both manual range fields and a dirty draft with one callback", () => {
  const { start, end, changed } = range({ clearable: true, combinedField: true });
  type(start, "20240228"); type(end, "20240229"); enter(end);
  expect(changed).toHaveBeenCalledTimes(1);
  type(end, "2024/03/");
  const clear = screen.getByRole("button", { name: "پاک کردن بازه" });
  fireEvent.blur(end, { relatedTarget: clear }); fireEvent.click(clear);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenLastCalledWith({ startDate: null, endDate: null });
  expect(start.value).toBe(""); expect(end.value).toBe("");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { reservationDateOptions } from "@/lib/reservation-date-options";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
const original = { startDate: "2030-08-20", endDate: "2030-08-24" };
function day(iso: string) {
  const node = document.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`);
  expect(node, iso).toBeTruthy(); return node!;
}
function setup(autoCommit = true, combinedField = false) {
  const onChange = vi.fn();
  render(<><button type="button">بیرون</button><KoochDatePicker mode="range" {...reservationDateOptions}
    id="stay" calendarType="gregorian" value={original} onChange={onChange}
    rangeClickBehavior="restartRange" autoCommit={autoCommit} combinedField={combinedField} /></>);
  return { onChange, open: (end = false) => fireEvent.click(document.querySelector(
    end && combinedField ? '[data-date-endpoint="endDate"]' : end ? '#stay-end' : '#stay')!) };
}
it.each([false, true])("preserves both committed dates when either field opens (end=%s)", end => {
  const view = setup(); view.open(end);
  expect(day(original.startDate).getAttribute("aria-pressed")).toBe("true");
  expect(day(original.endDate).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "ماه بعد" }));
  fireEvent.click(screen.getByRole("button", { name: "ماه قبل" }));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2030-08-21"));
  expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2030-08-23"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2030-08-21", endDate: "2030-08-23" });
});
it("keeps combined checkout clicks on restart behavior", () => {
  const view = setup(true, true); view.open(true);
  fireEvent.click(day("2030-08-21")); expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(day("2030-08-22")); expect(view.onChange).toHaveBeenCalledTimes(1);
});
it("rejects same-day and reversed drafts without swapping or emitting", () => {
  const view = setup(); view.open();
  fireEvent.click(day("2030-08-21"));
  fireEvent.click(day("2030-08-21"));
  fireEvent.click(day("2030-08-19"));
  expect(view.onChange).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(day("2030-08-22"));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2030-08-21", endDate: "2030-08-22" });
});
it.each(["cancel", "outside", "escape"])("discards incomplete draft on %s and restores old range on reopen", method => {
  const view = setup(false); view.open(); fireEvent.click(day("2030-08-21"));
  if (method === "cancel") fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  if (method === "outside") fireEvent.pointerDown(screen.getByRole("button", { name: "بیرون" }));
  if (method === "escape") fireEvent.keyDown(document, { key: "Escape" });
  expect(view.onChange).not.toHaveBeenCalled();
  expect(document.querySelector('[data-calendar-date]')).toBeNull();
  view.open(true);
  expect(day(original.startDate).getAttribute("aria-pressed")).toBe("true");
  expect(day(original.endDate).getAttribute("aria-pressed")).toBe("true");
});
it("requires explicit confirmation and does not emit unchanged committed range", () => {
  const view = setup(false); view.open();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.onChange).not.toHaveBeenCalled(); view.open();
  fireEvent.click(day("2030-08-21"));
  expect((screen.getByRole("button", { name: "تایید" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(day("2030-08-23")); expect(view.onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تایید" }));
  expect(view.onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2030-08-21", endDate: "2030-08-23" });
});
it.each(["cancel", "outside", "escape"])("discards a complete but unconfirmed range on %s", method => {
  const view = setup(false); view.open();
  fireEvent.click(day("2030-08-21")); fireEvent.click(day("2030-08-23"));
  if (method === "cancel") fireEvent.click(screen.getByRole("button", { name: "انصراف" }));
  if (method === "outside") fireEvent.pointerDown(screen.getByRole("button", { name: "بیرون" }));
  if (method === "escape") fireEvent.keyDown(document, { key: "Escape" });
  expect(view.onChange).not.toHaveBeenCalled(); view.open();
  expect(day(original.startDate).getAttribute("aria-pressed")).toBe("true");
  expect(day(original.endDate).getAttribute("aria-pressed")).toBe("true");
});

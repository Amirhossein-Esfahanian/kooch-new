import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import dayjs from "dayjs";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import { SharedSingleDatePicker } from "@/components/SharedSingleDatePicker";
import { SharedDateRangePicker } from "@/components/SharedDateRangePicker";
import { DateRangePicker } from "@/components/DateRangePicker";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";
import { KoochField } from "@/components/KoochFormControls";

vi.mock("@/hooks/useHolidayCalendarMonths", () => ({ useHolidayCalendarMonths: () => ({ holidayByDate: new Map() }) }));
const empty = { startDate: null, endDate: null };

it.each(["single", "combined", "separate"])("associates KoochField label, error, help and required state with %s controls", mode => {
  const child = mode === "single" ? <KoochDatePicker mode="single" value={null} onChange={vi.fn()} />
    : <KoochDatePicker mode="range" combinedField={mode === "combined"} value={empty} onChange={vi.fn()} />;
  const view = render(<KoochField label="تاریخ سفر" required error="تاریخ معتبر لازم است">{child}</KoochField>);
  const label = screen.getByText("تاریخ سفر").closest("label")!;
  const first = document.getElementById(label.htmlFor)!;
  expect(first.tagName).toBe("BUTTON");
  for (const trigger of view.container.querySelectorAll("button")) {
    expect(trigger.getAttribute("aria-required")).toBe("true");
    expect(trigger.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(trigger.getAttribute("aria-describedby")!)?.textContent).toBe("تاریخ معتبر لازم است");
    expect(trigger.getAttribute("aria-labelledby")?.split(" ")).toContain(label.id);
  }
  view.rerender(<KoochField label="تاریخ سفر" required helperText="راهنمای انتخاب">{child}</KoochField>);
  expect(first.getAttribute("aria-invalid")).toBeNull();
  expect(document.getElementById(first.getAttribute("aria-describedby")!)?.textContent).toBe("راهنمای انتخاب");
});

it.each(["single", "range", "alias", "compact", "shared-single", "shared-range"])("forwards explicit accessibility props through %s", variant => {
  const a11y = { id: "stay", "aria-label": "برچسب صریح", "aria-describedby": "help", "aria-invalid": "grammar" as const, "aria-required": false };
  const shared = { ...a11y, onChange: vi.fn() };
  const component = variant === "single" ? <KoochDatePicker {...shared} mode="single" value={null} />
    : variant === "shared-single" ? <SharedSingleDatePicker {...shared} value={null} />
    : variant === "shared-range" ? <SharedDateRangePicker {...shared} value={empty} />
    : variant === "alias" ? <DateRangePicker {...shared} value={empty} />
    : variant === "compact" ? <KoochCompactDateRangePicker {...shared} value={empty} />
    : <KoochDatePicker {...shared} mode="range" value={empty} />;
  render(<><p id="help">راهنما</p>{component}</>);
  const first = document.getElementById("stay")!;
  expect(first.tagName).toBe("BUTTON");
  expect(first.getAttribute("aria-label")).toContain("برچسب صریح");
  expect(first.getAttribute("aria-describedby")).toBe("help");
  expect(first.getAttribute("aria-invalid")).toBe("grammar");
  expect(first.getAttribute("aria-required")).toBe("false");
  expect(first.getAttribute("aria-expanded")).toBe("false");
  expect(first.getAttribute("aria-haspopup")).toBe("dialog");
  fireEvent.click(first);
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(document.getElementById(first.getAttribute("aria-controls")!)?.getAttribute("role")).toBe("dialog");
});

it("keeps explicit accessible names and merged descriptions when used with KoochField", () => {
  render(<><span id="custom-label">برچسب بیرونی</span><p id="extra-help">راهنمای بیشتر</p>
    <KoochField label="برچسب فرم" helperText="راهنمای فرم" required>
      <KoochDatePicker id="custom" mode="single" value={null} onChange={vi.fn()}
        aria-labelledby="custom-label" aria-describedby="extra-help" aria-required={false} />
    </KoochField></>);
  const trigger = screen.getByRole("button", { name: "برچسب بیرونی" });
  expect(trigger.getAttribute("aria-required")).toBe("false");
  const descriptions = trigger.getAttribute("aria-describedby")!.split(" ").map(id => document.getElementById(id)?.textContent);
  expect(descriptions).toEqual(["راهنمای بیشتر", "راهنمای فرم"]);
});

it("gives separate range triggers unique IDs and contextual start/end names", () => {
  render(<><span id="range-label">اقامت</span><DateRangePicker id="range" aria-labelledby="range-label" value={empty} onChange={vi.fn()} />
    <DateRangePicker value={empty} onChange={vi.fn()} /><SharedSingleDatePicker value={null} onChange={vi.fn()} /></>);
  expect(screen.getByRole("button", { name: /اقامت تاریخ رفت/ }).id).toBe("range");
  expect(screen.getByRole("button", { name: /اقامت تاریخ برگشت/ }).id).toBe("range-end");
  const ids = Array.from(document.querySelectorAll("[id]")).map(node => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it("points modal range controls at the actual shared dialog", async () => {
  render(<DateRangePicker id="modal-range" openOnDialog value={empty} onChange={vi.fn()} />);
  fireEvent.click(document.getElementById("modal-range")!);
  const dialog = await screen.findByRole("dialog", { name: "انتخاب بازه سفر" });
  expect(dialog.id).toBe("modal-range-popup");
  expect(document.getElementById("modal-range-end")?.getAttribute("aria-controls")).toBe(dialog.id);
});

it.each(["jalali", "gregorian"] as const)("announces full single dates, selection, today and disabled state in %s", async calendarType => {
  const today = dayjs().format("YYYY-MM-DD");
  render(<SharedSingleDatePicker calendarType={calendarType} value={today} maxDate={today} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "تاریخ" }));
  const selected = document.querySelector<HTMLButtonElement>(`[data-calendar-date="${today}"]`)!;
  expect(selected.getAttribute("aria-label")).toMatch(/\d|[۰-۹]/);
  expect(selected.getAttribute("aria-label")!.length).toBeGreaterThan(10);
  expect(selected.getAttribute("aria-current")).toBe("date");
  expect(selected.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "ماه بعد" }));
  await waitFor(() => expect(document.querySelector<HTMLButtonElement>("[data-calendar-date]")?.disabled).toBe(true));
});

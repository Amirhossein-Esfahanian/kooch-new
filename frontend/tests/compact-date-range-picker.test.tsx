import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DevelopmentDatePickerNavigation,
  shouldShowDevelopmentNavigation,
} from "@/components/Header";
import { KoochCompactDateRangePicker } from "@/components/KoochCompactDateRangePicker";
import { KoochDatePicker } from "@/components/KoochDatePicker";
import {
  SharedDateRangePicker,
  type SharedDateRangeValue,
} from "@/components/SharedDateRangePicker";
import type { HolidayCalendarDay } from "@/lib/holiday-calendar";

const committedRange: SharedDateRangeValue = {
  startDate: "2026-03-21",
  endDate: "2026-03-23",
};

function findDay(date: string) {
  const day = document.querySelector<HTMLButtonElement>(
    `[data-calendar-date="${date}"]`,
  );
  expect(day).not.toBeNull();
  return day!;
}

function installHolidayFetch(days: readonly HolidayCalendarDay[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    return new Response(
      JSON.stringify({
        from: url.searchParams.get("from"),
        to: url.searchParams.get("to"),
        isRangeFullyCovered: true,
        coveredSolarYearFrom: 1405,
        coveredSolarYearTo: 1407,
        lastSuccessfulSyncAtUtc: "2026-07-28T06:00:00Z",
        days,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function officialHoliday(
  date: string,
  occasionTitles: readonly string[],
): HolidayCalendarDay {
  return {
    date,
    solarYear: 1405,
    solarMonth: 1,
    solarDay: Number(date.slice(-2)),
    isHoliday: true,
    isWeeklyHoliday: false,
    isOfficialHoliday: true,
    occasionTitles,
  };
}

function ControlledPicker({
  fieldSize = "standard",
  daySpacing,
  onCommit = vi.fn(),
}: {
  fieldSize?: "standard" | "compact";
  daySpacing?: "compact" | "normal" | "comfortable";
  onCommit?: (value: SharedDateRangeValue) => void;
}) {
  const [value, setValue] = useState(committedRange);

  return (
    <KoochCompactDateRangePicker
      daySpacing={daySpacing}
      fieldSize={fieldSize}
      onChange={(nextValue) => {
        onCommit(nextValue);
        setValue(nextValue);
      }}
      value={value}
    />
  );
}

describe("KoochCompactDateRangePicker", () => {
  it("keeps Admin combined segment labels visible before and after selection without changing public defaults", () => {
    const props = { mode: "range" as const, combinedField: true, fieldSize: "compact" as const,
      showCombinedFieldLabels: true, labels: { start: "ورود", end: "خروج" }, onChange: vi.fn() };
    const view = render(<KoochDatePicker {...props} value={{ startDate: null, endDate: null }} />);
    let trigger = screen.getByRole("button", { name: /^ورود:/ });
    expect(within(trigger).getByText("ورود")).toBeTruthy();
    expect(within(trigger).getByText("خروج")).toBeTruthy();
    expect(trigger.querySelectorAll("[data-date-label]")).toHaveLength(2);
    view.rerender(<KoochDatePicker {...props} value={committedRange} />);
    trigger = screen.getByRole("button", { name: /^ورود:/ });
    expect(within(trigger).getByText("ورود")).toBeTruthy();
    expect(within(trigger).getByText("خروج")).toBeTruthy();
    expect(trigger.querySelector('[data-date-primary="start"]')?.textContent).toBeTruthy();
    expect(trigger.querySelector('[data-date-primary="end"]')?.textContent).toBeTruthy();
    view.rerender(<KoochCompactDateRangePicker value={committedRange} onChange={vi.fn()} />);
    expect(document.querySelector("[data-date-label]")).toBeNull();
  });

  it("keeps Admin compact dates keyboard-accessible and requires explicit confirmation", async () => {
    const onChange = vi.fn();
    render(<KoochDatePicker mode="range" combinedField fieldSize="compact" openOnDialog
      labels={{ start: "ورود", end: "خروج" }} value={committedRange} onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: /^ورود:/ });
    expect(trigger.getAttribute("data-field-size")).toBe("compact");
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    await screen.findByRole("dialog");
    fireEvent.click(findDay("2026-03-24"));
    fireEvent.click(findDay("2026-03-26"));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "تایید" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-24", endDate: "2026-03-26" });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("supports separate Direct arrival/departure fields with the same immediate range confirmation", async () => {
    installHolidayFetch([]);
    const onChange = vi.fn();
    render(<KoochCompactDateRangePicker combinedField={false} value={committedRange} onChange={onChange} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(document.querySelector("[data-combined-date-field]")).toBeNull();
    const arrival = screen.getByRole("button", { name: /^تاریخ ورود/ });
    arrival.focus();
    fireEvent.click(arrival);
    expect(arrival.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeTruthy();
    fireEvent.click(findDay("2026-03-24"));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(findDay("2026-03-26"));
    await waitFor(() => expect(onChange).toHaveBeenCalledExactlyOnceWith({ startDate: "2026-03-24", endDate: "2026-03-26" }));
    await waitFor(() => expect(document.activeElement).toBe(arrival));
    const departure = screen.getByRole("button", { name: /^تاریخ خروج/ });
    fireEvent.click(departure);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(departure));
  });

  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders one combined empty control with both placeholders", () => {
    render(
      <KoochCompactDateRangePicker
        onChange={vi.fn()}
        value={{ startDate: null, endDate: null }}
      />,
    );

    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText("تاریخ ورود")).toBeTruthy();
    expect(screen.getByText("تاریخ خروج")).toBeTruthy();
    expect(document.querySelector("[data-date-divider]")).not.toBeNull();
    expect(document.querySelector("[data-date-weekday]")).toBeNull();
  });

  it.each(["standard", "compact"] as const)(
    "keeps date above weekday in the %s field",
    (fieldSize) => {
      render(
        <KoochCompactDateRangePicker
          fieldSize={fieldSize}
          onChange={vi.fn()}
          value={committedRange}
        />,
      );

      const field = document.querySelector<HTMLElement>(
        "[data-combined-date-field]",
      )!;
      const startDate = field.querySelector<HTMLElement>(
        '[data-date-primary="start"]',
      )!;
      const startWeekday = field.querySelector<HTMLElement>(
        '[data-date-weekday="start"]',
      )!;
      const endDate = field.querySelector<HTMLElement>(
        '[data-date-primary="end"]',
      )!;
      const endWeekday = field.querySelector<HTMLElement>(
        '[data-date-weekday="end"]',
      )!;

      expect(field.dataset.fieldSize).toBe(fieldSize);
      expect(startDate.textContent).toMatch(/[۰-۹]/);
      expect(endDate.textContent).toMatch(/[۰-۹]/);
      expect(startWeekday.textContent).not.toBe("");
      expect(endWeekday.textContent).not.toBe("");
      expect(
        startDate.compareDocumentPosition(startWeekday) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        endDate.compareDocumentPosition(endWeekday) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it("uses real compact spacing instead of scaling the standard field", () => {
    const first = render(
      <KoochCompactDateRangePicker
        fieldSize="standard"
        onChange={vi.fn()}
        value={committedRange}
      />,
    );
    const standard = first.container.querySelector<HTMLElement>(
      "[data-combined-date-field]",
    )!;
    expect(standard.className).toContain("min-h-16");
    expect(standard.className).not.toContain("scale-");
    first.unmount();

    render(
      <KoochCompactDateRangePicker
        fieldSize="compact"
        onChange={vi.fn()}
        value={committedRange}
      />,
    );
    const compact = document.querySelector<HTMLElement>(
      "[data-combined-date-field]",
    )!;
    expect(compact.className).toContain("min-h-12");
    expect(compact.className).not.toContain("scale-");
  });

  it("opens with pointer, Enter, and Space", () => {
    const rendered = render(<ControlledPicker />);
    const trigger = screen.getByRole("button", { name: /تاریخ ورود/ });

    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.keyDown(trigger, { key: " " });
    expect(screen.getByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeTruthy();
    rendered.unmount();
  });

  it("commits exactly once after the second date and closes", () => {
    const onCommit = vi.fn();
    render(<ControlledPicker onCommit={onCommit} />);
    fireEvent.click(screen.getByRole("button", { name: /تاریخ ورود/ }));

    fireEvent.click(findDay("2026-03-24"));
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeTruthy();

    fireEvent.click(findDay("2026-03-26"));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith({
      startDate: "2026-03-24",
      endDate: "2026-03-26",
    });
    expect(screen.queryByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeNull();
  });

  it("discards an incomplete draft on outside click", () => {
    const onCommit = vi.fn();
    render(<ControlledPicker onCommit={onCommit} />);
    fireEvent.click(screen.getByRole("button", { name: /تاریخ ورود/ }));
    fireEvent.click(findDay("2026-03-24"));

    fireEvent.pointerDown(document.body);

    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeNull();
    expect(document.querySelector('[data-date-primary="start"]')?.textContent)
      .toContain("۱۴۰۵");
  });

  it("discards an incomplete draft on Escape and restores trigger focus", async () => {
    const onCommit = vi.fn();
    render(<ControlledPicker onCommit={onCommit} />);
    const trigger = screen.getByRole("button", { name: /تاریخ ورود/ });
    fireEvent.click(trigger);
    fireEvent.click(findDay("2026-03-24"));

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "انتخاب تاریخ اقامت" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("loads holiday styling without rendering occasion details", async () => {
    const fetchMock = installHolidayFetch([
      officialHoliday("2026-03-21", ["Nowruz occasion"]),
    ]);
    render(<ControlledPicker daySpacing="compact" />);
    fireEvent.click(screen.getByRole("button", { name: /تاریخ ورود/ }));

    const holiday = findDay("2026-03-21");
    await waitFor(() => expect(holiday.dataset.holidayKind).toBe("official"));

    expect(document.querySelector("[data-picker-footer]")).toBeNull();
    expect(screen.queryByRole("button", { name: "تایید" })).toBeNull();
    expect(screen.queryByRole("button", { name: "انصراف" })).toBeNull();
    expect(document.querySelector("[data-holiday-details]")).toBeNull();
    expect(document.body.textContent).not.toContain("Nowruz occasion");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(holiday.dataset.holidayKind).toBe("official");
    expect(holiday.className).toContain("bg-[var(--theme-primary)]");
    expect(holiday.className).not.toContain("text-destructive");
    expect(document.querySelector("[data-calendar-day-spacing]")?.getAttribute(
      "data-calendar-day-spacing",
    )).toBe("compact");
  });

  it("uses the existing holiday class only for an unselected holiday", async () => {
    installHolidayFetch([
      officialHoliday("2026-03-24", ["Second holiday"]),
    ]);
    render(<ControlledPicker />);
    fireEvent.click(screen.getByRole("button", { name: /تاریخ ورود/ }));

    const holiday = findDay("2026-03-24");
    await waitFor(() => expect(holiday.dataset.holidayKind).toBe("official"));
    const regularDay = findDay("2026-03-25");

    expect(holiday.className).toContain("text-destructive");
    expect(holiday.className).toContain("hover:bg-[var(--theme-danger-soft)]");
    expect(regularDay.dataset.holiday).toBeUndefined();
    expect(regularDay.className).not.toContain("text-destructive");
    expect(document.body.textContent).not.toContain("Second holiday");
  });

  it("preserves default spacing, footer actions, and confirmation in the regular picker", () => {
    render(
      <SharedDateRangePicker
        onChange={vi.fn()}
        value={committedRange}
      />,
    );
    fireEvent.click(screen.getAllByRole("button")[0]);

    expect(document.querySelector("[data-calendar-day-spacing]")?.getAttribute(
      "data-calendar-day-spacing",
    )).toBe("normal");
    expect(document.querySelector("[data-picker-footer]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "تایید" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "انصراف" })).toBeTruthy();
  });

  it.each(["jalali", "gregorian"] as const)("announces full %s dates, range boundaries and selected middle days without changing constraints", (calendarType) => {
    const onChange = vi.fn();
    const view = render(<SharedDateRangePicker calendarType={calendarType} disabledDates={["2026-03-25"]}
      labels={{ start: "ورود", end: "خروج" }} loadHolidayData={false} maxDate="2026-04-01"
      minDate="2026-03-20" onChange={onChange} value={committedRange} />);
    fireEvent.click(view.container.querySelector("button")!);
    const start = findDay("2026-03-21");
    const middle = findDay("2026-03-22");
    const end = findDay("2026-03-23");
    expect(start.getAttribute("aria-label")).toContain(calendarType === "jalali" ? "۱ فروردین ۱۴۰۵" : "۲۱ مارس ۲۰۲۶");
    expect(start.getAttribute("aria-label")).toContain("شنبه");
    expect(start.getAttribute("aria-label")).toContain("ورود انتخاب‌شده");
    expect(end.getAttribute("aria-label")).toContain("خروج انتخاب‌شده");
    for (const day of [start, middle, end]) expect(day.getAttribute("aria-pressed")).toBe("true");
    expect(middle.getAttribute("aria-label")).toContain("در بازه انتخاب‌شده");
    expect(findDay("2026-03-24").getAttribute("aria-pressed")).toBe("false");
    expect(findDay("2026-03-25").disabled).toBe(true);
    if (calendarType === "gregorian") expect(findDay("2026-03-19").disabled).toBe(true);
    expect(findDay("2026-04-02").disabled).toBe(true);
    fireEvent.click(findDay("2026-03-25"));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(findDay("2026-03-26"));
    expect(findDay("2026-03-26").getAttribute("aria-label")).toContain("ورود انتخاب‌شده");
    expect(end.getAttribute("aria-pressed")).toBe("false");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("limits the test navigation to development", () => {
    expect(shouldShowDevelopmentNavigation("development")).toBe(true);
    expect(shouldShowDevelopmentNavigation("production")).toBe(false);
    expect(shouldShowDevelopmentNavigation("test")).toBe(false);

    const development = render(
      <DevelopmentDatePickerNavigation environment="development" />,
    );
    expect(screen.getByRole("link", { name: "تست تقویم" }).getAttribute("href"))
      .toBe("/dev/date-picker-test");
    development.unmount();

    render(<DevelopmentDatePickerNavigation environment="production" />);
    expect(screen.queryByRole("link", { name: "تست تقویم" })).toBeNull();
  });
});

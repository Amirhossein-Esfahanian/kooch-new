import dayjs from "dayjs";
import { describe, expect, it } from "vitest";
import {
  asCalendarDate, buildCalendarMonthDays, calendarMonthNames, calendarWeekdayLabels,
  formatCalendarDate, getCalendarDateParts, getCalendarMonthLength, getCalendarMonthTitle,
  getCalendarNavigationBounds, getDateRangeValidationError, getExclusiveRangeLength,
  isCalendarMonthOutsideBounds, isDateDisabled, navigateCalendarTo, shiftCalendarMonth,
  toCalendarIsoDate,
} from "@/lib/date-utils";
import { toLatinDigits, toPersianDigits } from "@/lib/persian-digits";

describe("shared calendar calculations", () => {
  it.each([
    ["gregorian", "1900-02-01", 28], ["gregorian", "2000-02-01", 29],
    ["gregorian", "2023-02-01", 28], ["gregorian", "2024-02-01", 29],
    ["jalali", "2021-03-01", 30], ["jalali", "2022-03-01", 29],
    ["jalali", "2025-03-01", 30], ["jalali", "2026-03-01", 29],
  ] as const)("uses %s leap/month rules for %s", (calendar, iso, length) => {
    expect(getCalendarMonthLength(dayjs(iso), calendar)).toBe(length);
    const dates = buildCalendarMonthDays(dayjs(iso), calendar).filter(date => date !== null);
    expect(dates).toHaveLength(length);
    expect(asCalendarDate(dates.at(-1)!, calendar).date()).toBe(length);
  });

  it.each(["2020-02-29", "2021-03-20", "2024-03-20", "2025-03-20", "2026-12-31"])("round-trips %s without changing ISO or the original date", iso => {
    const original = dayjs(iso);
    const jalali = asCalendarDate(original, "jalali");
    expect(toCalendarIsoDate(jalali)).toBe(iso);
    expect(toCalendarIsoDate(asCalendarDate(jalali, "gregorian"))).toBe(iso);
    expect(original.format("YYYY-MM-DD")).toBe(iso);
    expect(toCalendarIsoDate(asCalendarDate(asCalendarDate(jalali, "gregorian"), "jalali"))).toBe(iso);
  });

  it("preserves localized titles, date formats and Saturday-first definitions", () => {
    expect(calendarWeekdayLabels).toEqual(["ش", "ی", "د", "س", "چ", "پ", "ج"]);
    expect(calendarMonthNames.jalali).toHaveLength(12);
    expect(calendarMonthNames.gregorian).toHaveLength(12);
    expect(formatCalendarDate("2021-03-20", "jalali", "")).toBe("۱۳۹۹/۱۲/۳۰");
    expect(formatCalendarDate("2021-03-20", "gregorian", "")).toBe("۲۰۲۱-۰۳-۲۰");
    expect(getCalendarMonthTitle(dayjs("2021-03-20"), "jalali")).toBe("اسفند ۱۳۹۹");
    expect(getCalendarMonthTitle(dayjs("2021-03-20"), "gregorian")).toBe("مارس ۲۰۲۱");
    expect(getCalendarDateParts("2021-03-20", "jalali")).toEqual({ date: "۳۰ اسفند ۱۳۹۹", weekday: "شنبه" });
    expect(formatCalendarDate(null, "jalali", "Date 1 ٢")).toBe("Date 1 ٢");
    expect(toLatinDigits("۰۰۱٢34")).toBe("001234");
    expect(toPersianDigits("001٢34")).toBe("۰۰۱۲۳۴");
  });

  it.each(["jalali", "gregorian"] as const)("generates padded, sequential %s grids without changing calendar context", calendar => {
    const month = asCalendarDate(dayjs("2024-03-20"), calendar);
    const grid = buildCalendarMonthDays(month, calendar);
    const first = month.startOf("month");
    const offset = (first.calendar("gregory").day() + 1) % 7;
    expect(grid.length % 7).toBe(0);
    expect(grid.slice(0, offset).every(date => date === null)).toBe(true);
    const dates = grid.filter(date => date !== null);
    for (let index = 0; index < dates.length; index++) {
      expect(toCalendarIsoDate(dates[index]!)).toBe(toCalendarIsoDate(first.add(index, "day")));
      expect(asCalendarDate(dates[index]!, calendar).month()).toBe(month.month());
    }
    expect(grid.slice(offset + dates.length).every(date => date === null)).toBe(true);
  });

  it.each([
    ["gregorian", "2024-12-31", 1, "2025-01-01"],
    ["gregorian", "2025-01-31", -1, "2024-12-01"],
    ["jalali", "2021-03-20", 1, "2021-03-21"],
    ["jalali", "2021-03-21", -1, "2021-02-19"],
  ] as const)("navigates %s across a year boundary", (calendar, iso, offset, expected) => {
    const original = dayjs(iso);
    expect(toCalendarIsoDate(shiftCalendarMonth(original, calendar, offset))).toBe(expected);
    expect(original.format("YYYY-MM-DD")).toBe(iso);
  });

  it.each(["jalali", "gregorian"] as const)("navigates directly to short %s months without day overflow", calendar => {
    const original = dayjs("2024-01-31");
    const year = calendar === "jalali" ? 1400 : 2023;
    const month = calendar === "jalali" ? 11 : 1;
    const target = navigateCalendarTo(original, calendar, year, month);
    const view = asCalendarDate(target, calendar);
    expect([view.year(), view.month(), view.date()]).toEqual([year, month, 1]);
    expect(getCalendarMonthLength(view, calendar)).toBe(calendar === "jalali" ? 29 : 28);
    expect(original.format("YYYY-MM-DD")).toBe("2024-01-31");
  });

  it.each(["jalali", "gregorian"] as const)("calculates inclusive navigation bounds and clamps %s views, not selections", calendar => {
    const bounds = { minDate: "2025-03-21", maxDate: "2026-03-20" };
    const { firstYear, lastYear, minMonth, maxMonth } = getCalendarNavigationBounds(calendar, bounds);
    expect(firstYear).toBe(asCalendarDate(dayjs(bounds.minDate), calendar).year());
    expect(lastYear).toBe(asCalendarDate(dayjs(bounds.maxDate), calendar).year());
    expect(isCalendarMonthOutsideBounds(dayjs(bounds.minDate), calendar, bounds)).toBe(false);
    expect(isCalendarMonthOutsideBounds(dayjs(bounds.maxDate), calendar, bounds)).toBe(false);
    expect(isCalendarMonthOutsideBounds(shiftCalendarMonth(minMonth!, calendar, -1), calendar, bounds)).toBe(true);
    expect(isCalendarMonthOutsideBounds(shiftCalendarMonth(maxMonth!, calendar, 1), calendar, bounds)).toBe(true);
    const selected = dayjs("2025-06-20");
    expect(toCalendarIsoDate(navigateCalendarTo(selected, calendar, firstYear - 1, 0, bounds))).toBe(toCalendarIsoDate(minMonth!));
    expect(toCalendarIsoDate(navigateCalendarTo(selected, calendar, lastYear + 1, 11, bounds))).toBe(toCalendarIsoDate(maxMonth!));
    expect(selected.format("YYYY-MM-DD")).toBe("2025-06-20");
    const unbounded = getCalendarNavigationBounds(calendar, {}, dayjs("2025-03-21"));
    expect(unbounded.firstYear).toBe(1);
    expect(unbounded.lastYear).toBe(asCalendarDate(dayjs("2025-03-21"), calendar).year() + 100);
  });

  it("keeps shared day constraints and range duration semantics intact", () => {
    const range = { startDate: "2024-02-28", endDate: "2024-03-01" };
    expect(getExclusiveRangeLength(range.startDate, range.endDate)).toBe(2);
    expect(getDateRangeValidationError(range, { minRangeLength: 2, maxRangeLength: 2, rangeDurationMode: "exclusive" })).toBeNull();
    expect(getDateRangeValidationError(range, { minRangeLength: 3, maxRangeLength: 3, rangeDurationMode: "inclusive" })).toBeNull();
    expect(getDateRangeValidationError(range, { disabledDates: ["2024-02-29"], validateInteriorDates: true })).not.toBeNull();
    expect(getDateRangeValidationError(range, { disabledDates: ["2024-02-29"] })).toBeNull();
    expect(isDateDisabled("2024-03-01", { minDate: "2024-03-01", maxDate: "2024-03-01" })).toBe(false);
    expect(isDateDisabled("2024-03-02", { maxDate: "2024-03-01" })).toBe(true);
    expect(isDateDisabled("2024-02-28", { minDate: "2024-02-29" })).toBe(true);
    expect(isDateDisabled("2024-02-29", { disabledDates: date => date === "2024-02-29" })).toBe(true);
    expect(isDateDisabled("2023-02-29", {})).toBe(true);
    expect(isDateDisabled("2000-01-01", { disablePastDates: true })).toBe(true);
  });
});

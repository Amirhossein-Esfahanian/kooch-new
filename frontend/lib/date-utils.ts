import dayjs, { type Dayjs } from "dayjs";
import jalaliday from "jalaliday/dayjs";
import "dayjs/locale/fa";
import { toLatinDigits, toPersianDigits } from "@/lib/persian-digits";

dayjs.extend(jalaliday);

export type CalendarType = "jalali" | "gregorian";
export const calendarIsoFormat = "YYYY-MM-DD";
export const calendarWeekdayLabels = ["ش", "ی", "د", "س", "چ", "پ", "ج"] as const;
export const calendarMonthNames = {
  jalali: ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"],
  gregorian: ["ژانویه", "فوریه", "مارس", "آوریل", "مه", "ژوئن", "ژوئیه", "اوت", "سپتامبر", "اکتبر", "نوامبر", "دسامبر"],
} as const;

export function asCalendarDate(date: Dayjs, calendarType: CalendarType): Dayjs {
  return date.calendar(calendarType === "jalali" ? "jalali" : "gregory")
    .locale(calendarType === "jalali" ? "fa" : "en");
}

export function toCalendarIsoDate(date: Dayjs): string {
  return date.calendar("gregory").format(calendarIsoFormat);
}

/** Fixed-width editable dates use slashes in both calendars; persisted dates remain Gregorian ISO. */
export function formatCalendarInput(iso: string | null, calendarType: CalendarType): string {
  return iso ? toPersianDigits(asCalendarDate(dayjs(iso), calendarType).format("YYYY/MM/DD")) : "";
}

export function parseCalendarInput(text: string, calendarType: CalendarType): string | null {
  const match = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(toLatinDigits(text));
  if (!match) return null;
  const [, y, m, d] = match;
  const year = Number(y), month = Number(m), day = Number(d);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const first = asCalendarDate(dayjs("2000-01-01"), calendarType).date(1).year(year).month(month - 1).date(1);
  if (day > getCalendarMonthLength(first, calendarType)) return null;
  const date = first.date(day);
  // Round-trip fields, never accept a library-normalized overflow or invalid leap day.
  if (date.year() !== year || date.month() !== month - 1 || date.date() !== day) return null;
  const iso = toCalendarIsoDate(date);
  return isDateDisabled(iso, {}) ? null : iso;
}

/** Map caret by digit position rather than jumping to the end after inserting separators. */
export function maskCalendarInput(raw: string, caret: number, previous = "") {
  const latin = toLatinDigits(raw);
  const digits = latin.replace(/\D/g, "");
  const deleting = raw.length < previous.length;
  let text = digits.slice(0, 4);
  if (digits.length > 4 || (digits.length === 4 && (!deleting || latin.endsWith("/")))) text += "/" + digits.slice(4, 6);
  if (digits.length > 6 || (digits.length === 6 && (!deleting || latin.endsWith("/")))) text += "/" + digits.slice(6);
  const before = latin.slice(0, caret).replace(/\D/g, "").length;
  let position = 0, seen = 0;
  while (position < text.length && seen < before) { if (/\d/.test(text[position])) seen++; position++; }
  if (!deleting && text[position] === "/") position++;
  return { text: toPersianDigits(text), caret: position };
}

/** Callers retain their existing placeholder localization policy. */
export function formatCalendarDate(isoDate: string | null, calendarType: CalendarType, placeholder: string): string {
  if (!isoDate) return placeholder;
  return toPersianDigits(asCalendarDate(dayjs(isoDate), calendarType)
    .format(calendarType === "jalali" ? "YYYY/MM/DD" : calendarIsoFormat));
}

export function getCalendarDateParts(isoDate: string, calendarType: CalendarType) {
  const date = asCalendarDate(dayjs(isoDate), calendarType);
  return {
    date: `${toPersianDigits(date.format("D"))} ${calendarMonthNames[calendarType][date.month()]} ${toPersianDigits(date.format("YYYY"))}`,
    weekday: dayjs(isoDate).locale("fa").format("dddd"),
  };
}

export function getCalendarMonthTitle(month: Dayjs, calendarType: CalendarType): string {
  const view = asCalendarDate(month, calendarType);
  return `${calendarMonthNames[calendarType][view.month()]} ${toPersianDigits(view.format("YYYY"))}`;
}

export function getCalendarMonthLength(month: Dayjs, calendarType: CalendarType): number {
  return asCalendarDate(month, calendarType).daysInMonth();
}

export function buildCalendarMonthDays(month: Dayjs, calendarType: CalendarType): (Dayjs | null)[] {
  const first = asCalendarDate(month, calendarType).startOf("month");
  const offset = (first.calendar("gregory").day() + 1) % 7;
  const days: (Dayjs | null)[] = Array.from({ length: offset }, () => null);
  for (let day = 0; day < getCalendarMonthLength(first, calendarType); day++) days.push(first.add(day, "day"));
  while (days.length % 7 !== 0) days.push(null);
  return days;
}

/** Visible-month helpers never commit or modify a selected date. */
export function shiftCalendarMonth(month: Dayjs, calendarType: CalendarType, offset: number): Dayjs {
  return asCalendarDate(month, calendarType).startOf("month").add(offset, "month").startOf("month");
}

/** RTL grids start at the right: Left advances a cell, Right goes back. */
export function getCalendarGridOffset(key: string, index: number, columns: number): number | null {
  switch (key) {
    case "ArrowLeft": return 1;
    case "ArrowRight": return -1;
    case "ArrowUp": return -columns;
    case "ArrowDown": return columns;
    case "Home": return -(index % columns);
    case "End": return columns - 1 - index % columns;
    default: return null;
  }
}

export function getCalendarKeyboardDate(iso: string, calendarType: CalendarType, key: string, shift = false): string | null {
  const date = asCalendarDate(dayjs(iso), calendarType);
  if (key === "PageUp" || key === "PageDown") {
    const offset = (key === "PageUp" ? -1 : 1) * (shift ? 12 : 1);
    const month = shiftCalendarMonth(date, calendarType, offset);
    return toCalendarIsoDate(month.date(Math.min(date.date(), getCalendarMonthLength(month, calendarType))));
  }
  const offset = getCalendarGridOffset(key, (date.calendar("gregory").day() + 1) % 7, 7);
  return offset === null ? null : toCalendarIsoDate(date.add(offset, "day"));
}

export type CalendarYearRange = { past?: number; future?: number; min?: number; max?: number };
export interface CalendarNavigationOptions {
  showMonthYearSelectors?: boolean | "inline";
  yearRange?: CalendarYearRange;
}
type CalendarNavigationConstraints = Pick<DateSelectionConstraints, "minDate" | "maxDate"> & { yearRange?: CalendarYearRange };

export function getCalendarNavigationBounds(calendarType: CalendarType, bounds: CalendarNavigationConstraints, today = dayjs()) {
  const minMonth = bounds.minDate ? asCalendarDate(dayjs(bounds.minDate), calendarType).startOf("month") : null;
  const maxMonth = bounds.maxDate ? asCalendarDate(dayjs(bounds.maxDate), calendarType).startOf("month") : null;
  const currentYear = asCalendarDate(today, calendarType).year();
  const range = bounds.yearRange;
  const invalid = range && Object.entries(range).some(([key, value]) => value !== undefined &&
    (!Number.isInteger(value) || value < (key === "min" || key === "max" ? 1 : 0)));
  return { minMonth, maxMonth,
    firstYear: invalid ? 1 : Math.max(1, minMonth?.year() ?? 1, range?.min ?? (range?.past === undefined ? 1 : currentYear - range.past)),
    lastYear: invalid ? 0 : Math.min(maxMonth?.year() ?? Infinity,
      range?.max ?? (range?.future === undefined ? maxMonth?.year() ?? currentYear + 100 : currentYear + range.future)) };
}

export function isCalendarMonthOutsideBounds(month: Dayjs, calendarType: CalendarType, bounds: CalendarNavigationConstraints): boolean {
  const view = asCalendarDate(month, calendarType).startOf("month");
  if (bounds.yearRange) {
    const { firstYear, lastYear } = getCalendarNavigationBounds(calendarType, bounds);
    if (view.year() < firstYear || view.year() > lastYear) return true;
  }
  return Boolean((bounds.minDate && toCalendarIsoDate(view.endOf("month")) < bounds.minDate) ||
    (bounds.maxDate && toCalendarIsoDate(view) > bounds.maxDate));
}

export function navigateCalendarTo(visibleMonth: Dayjs, calendarType: CalendarType, year: number, month: number,
  bounds: CalendarNavigationConstraints = {}): Dayjs {
  // Reset the day before changing year/month, so short months cannot overflow.
  const { minMonth, maxMonth, firstYear, lastYear } = getCalendarNavigationBounds(calendarType, bounds);
  if (bounds.yearRange && firstYear > lastYear) return visibleMonth;
  const targetYear = bounds.yearRange ? Math.max(firstYear, Math.min(lastYear, year)) : year;
  let next = asCalendarDate(visibleMonth, calendarType).startOf("month").year(targetYear).month(month).startOf("month");
  if (maxMonth && bounds.maxDate && toCalendarIsoDate(next) > bounds.maxDate) next = maxMonth;
  if (minMonth && bounds.minDate && toCalendarIsoDate(next.endOf("month")) < bounds.minDate) next = minMonth;
  return next;
}

export type CurrentJalaliPeriod = "week" | "month" | "quarter";

export interface LocalIsoDateRange {
  startDate: string;
  endDate: string;
}

export interface DateSelectionConstraints {
  disablePastDates?: boolean;
  minDate?: string;
  maxDate?: string;
  disabledDates?: string[] | ((isoDate: string) => boolean);
}

export interface DateRangeSelectionOptions {
  rangeClickBehavior?: "editEndpoint" | "restartRange";
  independentEndpoints?: boolean;
  allowSameDay?: boolean;
  minRangeLength?: number;
  maxRangeLength?: number;
  rangeDurationMode?: "inclusive" | "exclusive";
  validateInteriorDates?: boolean;
}

/** Shared day eligibility for rendering and commit-time validation in both pickers. */
export function isDateDisabled(iso: string, constraints: DateSelectionConstraints): boolean {
  const date = dayjs(iso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !date.isValid() || date.format("YYYY-MM-DD") !== iso) return true;
  if (constraints.disablePastDates && date.isBefore(dayjs().startOf("day"), "day")) return true;
  if (constraints.minDate && date.isBefore(dayjs(constraints.minDate), "day")) return true;
  if (constraints.maxDate && date.isAfter(dayjs(constraints.maxDate), "day")) return true;
  return Array.isArray(constraints.disabledDates)
    ? constraints.disabledDates.includes(iso)
    : constraints.disabledDates?.(iso) ?? false;
}

export function getDateRangeValidationError(
  range: { startDate: string | null; endDate: string | null },
  constraints: DateSelectionConstraints & DateRangeSelectionOptions,
): string | null {
  const { startDate, endDate } = range;
  if (!startDate || !endDate) return "تاریخ شروع و پایان را انتخاب کنید.";
  if (isDateDisabled(startDate, constraints) || isDateDisabled(endDate, constraints))
    return "تاریخ شروع یا پایان با محدودیت‌های فعلی سازگار نیست؛ تاریخ دیگری انتخاب کنید.";
  if (endDate < startDate) return "تاریخ پایان نباید پیش از تاریخ شروع باشد.";
  if (constraints.allowSameDay === false && startDate === endDate)
    return "تاریخ پایان باید پس از تاریخ شروع باشد.";
  const { minRangeLength, maxRangeLength } = constraints;
  if ([minRangeLength, maxRangeLength].some(limit => limit !== undefined && (!Number.isInteger(limit) || limit < 0)) ||
    (minRangeLength !== undefined && maxRangeLength !== undefined && minRangeLength > maxRangeLength))
    return "محدودیت طول بازه معتبر نیست؛ تنظیمات را بررسی کنید.";
  const length = getExclusiveRangeLength(startDate, endDate) + (constraints.rangeDurationMode === "inclusive" ? 1 : 0);
  if (minRangeLength !== undefined && length < minRangeLength)
    return `طول بازه باید حداقل ${toPersianDigits(minRangeLength)} روز باشد.`;
  if (maxRangeLength !== undefined && length > maxRangeLength)
    return `طول بازه نباید بیشتر از ${toPersianDigits(maxRangeLength)} روز باشد.`;
  if (constraints.validateInteriorDates) {
    // Both endpoints are always validated above, including an exclusive end.
    for (let date = dayjs(startDate).add(1, "day"); date.format("YYYY-MM-DD") < endDate; date = date.add(1, "day")) {
      if (isDateDisabled(date.format("YYYY-MM-DD"), constraints))
        return "بازهٔ انتخاب‌شده شامل تاریخ غیرقابل انتخاب است؛ بازهٔ دیگری انتخاب کنید.";
    }
  }
  return null;
}

export function getCurrentJalaliPeriodRange(
  period: CurrentJalaliPeriod,
  today = new Date(),
): LocalIsoDateRange {
  const current = dayjs(today);
  let start = current;
  let end = current;

  if (period === "week") {
    start = current.subtract((current.day() + 1) % 7, "day");
    end = start.add(6, "day");
  } else {
    const jalali = current.calendar("jalali");
    const startMonth =
      period === "quarter" ? Math.floor(jalali.month() / 3) * 3 : jalali.month();
    start = jalali.month(startMonth).date(1).startOf("day");
    end = start
      .add(period === "quarter" ? 3 : 1, "month")
      .subtract(1, "day");
  }

  return {
    startDate: start.calendar("gregory").format("YYYY-MM-DD"),
    endDate: end.calendar("gregory").format("YYYY-MM-DD"),
  };
}

export function parseLocalIsoDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function getCheckInCheckoutDates(
  startDate: string,
  endDate: string,
): string[] {
  const dates: string[] = [];

  if (!startDate || !endDate) return dates;

  let current = parseLocalIsoDate(startDate);
  const checkout = parseLocalIsoDate(endDate);

  while (current < checkout) {
    dates.push(formatLocalIsoDate(current));
    current = addLocalDays(current, 1);
  }

  return dates;
}

export function getExclusiveRangeLength(
  startDate: string,
  endDate: string,
): number {
  if (!startDate || !endDate) return 0;

  const start = parseLocalIsoDate(startDate);
  const end = parseLocalIsoDate(endDate);

  if (start >= end) return 0;

  return Math.round(
    (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24),
  );
}

export function isBeforeLocalIsoDate(first: string, second: string): boolean {
  return parseLocalIsoDate(first) < parseLocalIsoDate(second);
}

export function isSameOrAfterLocalIsoDate(
  first: string,
  second: string,
): boolean {
  return parseLocalIsoDate(first) >= parseLocalIsoDate(second);
}

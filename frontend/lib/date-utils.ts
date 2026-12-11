import dayjs from "dayjs";
import jalaliday from "jalaliday/dayjs";
import { toPersianDigits } from "@/lib/persian-digits";

dayjs.extend(jalaliday);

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

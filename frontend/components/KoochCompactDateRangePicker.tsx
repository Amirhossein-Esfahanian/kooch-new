"use client";
import type { DatePickerPopupAnimation } from "@/hooks/useDatePickerPopup";
import type { ReactNode } from "react";
import type { CalendarNavigationOptions, DateRangeSelectionOptions } from "@/lib/date-utils";

import {
  type CalendarDaySpacing,
  type CalendarType,
  type DateRangeFieldSize,
  type DatePickerAccessibilityProps,
  SharedDateRangePicker,
  type SharedDateRangeValue,
} from "@/components/SharedDateRangePicker";

type DisabledDates = string[] | ((isoDate: string) => boolean);

export type KoochCompactDateRangePickerProps = DatePickerAccessibilityProps & DateRangeSelectionOptions & CalendarNavigationOptions & {
  popupAnimation?: DatePickerPopupAnimation;
  showTitle?: boolean;
  showGregorianToggle?: boolean;
  value: SharedDateRangeValue;
  onChange: (value: SharedDateRangeValue) => void;
  calendarType?: CalendarType;
  disablePastDates?: boolean;
  minDate?: string;
  maxDate?: string;
  disabledDates?: DisabledDates;
  daySpacing?: CalendarDaySpacing;
  fieldSize?: DateRangeFieldSize;
  combinedField?: boolean;
  portal?: boolean | "dialog";
  size?: "default" | "compact";
  visibleMonthCount?: "auto" | 1 | 2;
  showCalendarIcon?: boolean;
  triggerIcon?: ReactNode;
  clearable?: boolean;
  manualInput?: boolean;
  loadHolidayData?: boolean;
  highlightHolidays?: boolean;
  showOccasions?: boolean;
};

export function KoochCompactDateRangePicker({
  value,
  onChange,
  calendarType = "jalali",
  disablePastDates = false,
  minDate,
  maxDate,
  disabledDates,
  daySpacing = "normal",
  fieldSize = "standard",
  combinedField = true,
  loadHolidayData = true,
  showOccasions = false,
  ...accessibility
}: KoochCompactDateRangePickerProps) {
  return (
    <div className="[&_[data-date-divider]+span]:ps-2">
      <SharedDateRangePicker
        {...accessibility}
        autoCommit
        calendarType={calendarType}
        combinedField={combinedField}
        daySpacing={daySpacing}
        disabledDates={disabledDates}
        disablePastDates={disablePastDates}
        fieldSize={fieldSize}
        labels={{
          start: "تاریخ ورود",
          end: "تاریخ خروج",
          rangeTitle: "انتخاب تاریخ اقامت",
        }}
        maxDate={maxDate}
        minDate={minDate}
        loadHolidayData={loadHolidayData}
        onChange={onChange}
        placeholderEnd="تاریخ خروج"
        placeholderStart="تاریخ ورود"
        showFooterActions={false}
        showOccasions={showOccasions}
        value={value}
      />
    </div>
  );
}

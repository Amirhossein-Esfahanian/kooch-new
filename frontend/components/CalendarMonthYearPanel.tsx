"use client";

import { useLayoutEffect, useRef } from "react";
import type { Dayjs } from "dayjs";
import { KoochButton } from "@/components/KoochButton";
import { KoochSelect } from "@/components/KoochFormControls";
import { asCalendarDate, calendarMonthNames, getCalendarNavigationBounds,
  isCalendarMonthOutsideBounds, navigateCalendarTo, type CalendarType, type CalendarYearRange } from "@/lib/date-utils";
import { toPersianDigits } from "@/lib/persian-digits";
import { CalendarRows } from "@/components/CalendarRows";
import { useCalendarOptionKeyboard } from "@/hooks/useCalendarKeyboard";
import { handlePopoverEscape } from "@/lib/use-anchored-popover";

type Props = {
  id?: string;
  mode?: "native" | "inline";
  visibleMonth: Dayjs;
  calendarType: CalendarType;
  minDate?: string;
  maxDate?: string;
  yearRange?: CalendarYearRange;
  onNavigate: (month: Dayjs) => void;
  onClose?: () => void;
};

export function CalendarMonthYearPanel({ id, mode = "inline", visibleMonth, calendarType,
  minDate, maxDate, yearRange, onNavigate, onClose }: Props) {
  const view = asCalendarDate(visibleMonth, calendarType);
  const bounds = { minDate, maxDate, yearRange };
  const { firstYear, lastYear } = getCalendarNavigationBounds(calendarType, bounds);
  const years = Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, index) => lastYear - index);
  const outsideWindow = view.year() < firstYear || view.year() > lastYear;
  const yearScroll = useRef<HTMLDivElement>(null);
  const selectedYear = useRef<HTMLButtonElement>(null);
  const monthGrid = useRef<HTMLDivElement>(null);
  const displayedYears = outsideWindow ? [view.year(), ...years] : years;
  const monthKeys = useCalendarOptionKeyboard(monthGrid, 3, view.month(), mode === "inline");
  const yearKeys = useCalendarOptionKeyboard(yearScroll, 4, displayedYears.indexOf(view.year()), mode === "inline", false);
  useLayoutEffect(() => {
    const scroller = yearScroll.current;
    const selected = selectedYear.current;
    if (scroller && selected) scroller.scrollTop = Math.max(0, selected.offsetTop - (scroller.clientHeight - selected.offsetHeight) / 2);
  }, [calendarType, view.year(), firstYear, lastYear]);
  const monthDisabled = (month: number) => isCalendarMonthOutsideBounds(view.month(month), calendarType, bounds);
  const navigate = (year: number, month: number) => onNavigate(navigateCalendarTo(view, calendarType, year, month, bounds));

  if (mode === "native") return <div data-picker-month-year="true" className="flex min-w-0 items-center gap-2 px-2">
    <KoochSelect aria-label="ماه" value={view.month()} onChange={event => navigate(view.year(), Number(event.target.value))}>
      {calendarMonthNames[calendarType].map((month, index) => <option key={month} value={index} disabled={monthDisabled(index)}>{month}</option>)}
    </KoochSelect>
    <KoochSelect aria-label="سال" value={view.year()} onChange={event => navigate(Number(event.target.value), view.month())}>
      {years.map(year => <option key={year} value={year}>{toPersianDigits(year)}</option>)}
    </KoochSelect>
  </div>;

  return <div id={id} className="grid min-w-0 gap-3" data-month-year-panel="true"
    onKeyDown={event => handlePopoverEscape(event, () => onClose?.())}>
    <div ref={monthGrid} role="grid" aria-label="انتخاب ماه" className="grid grid-cols-3 gap-2">
      <CalendarRows columns={3}>
      {calendarMonthNames[calendarType].map((name, month) => <KoochButton key={name} size="sm"
        {...monthKeys(month)} data-calendar-selected={view.month() === month}
        variant={view.month() === month ? "primary" : "outline"} className="min-w-0 flex-col gap-0.5"
        aria-label={`ماه ${name}`} aria-pressed={view.month() === month} disabled={monthDisabled(month)}
        onClick={() => navigate(view.year(), month)}>
        <span aria-hidden="true">{toPersianDigits(month + 1)}</span><span>{name}</span>
      </KoochButton>)}
      </CalendarRows>
    </div>
    <div>
      <p className="mb-2 text-xs font-semibold text-muted-foreground">سال</p>
      <div ref={yearScroll} role="grid" aria-label="انتخاب سال" data-year-scroll="true"
        className="relative grid max-h-48 grid-cols-4 gap-2 overflow-y-auto overscroll-contain p-1">
        <CalendarRows columns={4}>
        {displayedYears.map((year, index) => <KoochButton key={year} size="sm"
          {...yearKeys(index)} data-calendar-selected={year === view.year()}
          ref={year === view.year() ? selectedYear : undefined} variant={year === view.year() ? "primary" : "outline"}
          aria-label={`سال ${toPersianDigits(year)}`} aria-pressed={year === view.year()}
          disabled={year < firstYear || year > lastYear} data-year={year}
          onClick={() => navigate(year, view.month())}>{toPersianDigits(year)}</KoochButton>)}
        </CalendarRows>
      </div>
      {outsideWindow && <p className="mt-1 text-xs text-muted-foreground">سال نمایش‌داده‌شده خارج از محدودهٔ پیمایش است؛ تاریخ ذخیره‌شده تغییر نکرده است.</p>}
      {firstYear > lastYear && <p role="alert" className="mt-1 text-xs text-destructive">محدودهٔ سال قابل پیمایش نیست؛ تنظیمات را بررسی کنید.</p>}
    </div>
    <KoochButton variant="ghost" size="sm" onClick={onClose}>نمایش روزها</KoochButton>
  </div>;
}

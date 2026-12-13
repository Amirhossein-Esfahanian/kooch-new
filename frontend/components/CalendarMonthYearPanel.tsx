"use client";

import { useLayoutEffect, useRef, useState } from "react";
import styles from "@/components/KoochDatePicker.module.css";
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
  onClose?: (month?: Dayjs) => void;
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
  const [yearColumns, setYearColumns] = useState(2);
  const explicit = useRef({ month: false, year: false });
  useLayoutEffect(() => { explicit.current = { month: false, year: false }; }, [calendarType]);
  useLayoutEffect(() => {
    const node = yearScroll.current;
    if (!node || mode !== "inline") return;
    const update = () => setYearColumns(node.clientWidth >= 200 ? 3 : 2);
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [mode]);
  const monthKeys = useCalendarOptionKeyboard(monthGrid, 3, view.month(), mode === "inline");
  const yearKeys = useCalendarOptionKeyboard(yearScroll, yearColumns, displayedYears.indexOf(view.year()), mode === "inline", false);
  useLayoutEffect(() => {
    const scroller = yearScroll.current;
    const selected = selectedYear.current;
    if (scroller && selected) scroller.scrollTop = Math.max(0, selected.offsetTop - (scroller.clientHeight - selected.offsetHeight) / 2);
  }, [calendarType, view.year(), firstYear, lastYear, yearColumns]);
  const monthDisabled = (month: number) => isCalendarMonthOutsideBounds(view.month(month), calendarType, bounds);
  const navigate = (year: number, month: number) => onNavigate(navigateCalendarTo(view, calendarType, year, month, bounds));
  function choose(kind: "month" | "year", year: number, month: number) {
    explicit.current[kind] = true;
    const next = navigateCalendarTo(view, calendarType, year, month, bounds);
    onNavigate(next);
    if (explicit.current.month && explicit.current.year) onClose?.(next);
  }

  if (mode === "native") return <div data-picker-month-year="true" className="flex min-w-0 items-center gap-2 px-2">
    <KoochSelect aria-label="ماه" value={view.month()} onChange={event => navigate(view.year(), Number(event.target.value))}>
      {calendarMonthNames[calendarType].map((month, index) => <option key={month} value={index} disabled={monthDisabled(index)}>{month}</option>)}
    </KoochSelect>
    <KoochSelect aria-label="سال" value={view.year()} onChange={event => navigate(Number(event.target.value), view.month())}>
      {years.map(year => <option key={year} value={year}>{toPersianDigits(year)}</option>)}
    </KoochSelect>
  </div>;

  return <div id={id} className={styles.monthYearPanel} data-month-year-panel="true" dir="rtl"
    onKeyDown={event => handlePopoverEscape(event, () => onClose?.())}>
    <div ref={monthGrid} role="grid" aria-label="انتخاب ماه" className={styles.monthGrid}>
      <CalendarRows columns={3}>
      {calendarMonthNames[calendarType].map((name, month) => <KoochButton key={name} size="sm"
        {...monthKeys(month)} data-calendar-selected={view.month() === month}
        variant={view.month() === month ? "primary" : "outline"} className={styles.monthYearOption}
        title={name}
        aria-label={`ماه ${name}`} aria-pressed={view.month() === month} disabled={monthDisabled(month)}
        onClick={() => choose("month", view.year(), month)}>
        <span aria-hidden="true">{toPersianDigits(month + 1)}</span>
      </KoochButton>)}
      </CalendarRows>
    </div>
    <div className="min-w-0">
      <div ref={yearScroll} role="grid" aria-label="انتخاب سال" data-year-scroll="true"
        className={styles.yearGrid} style={{ gridTemplateColumns: `repeat(${yearColumns}, minmax(0, 1fr))` }}>
        <CalendarRows columns={yearColumns}>
        {displayedYears.map((year, index) => <KoochButton key={year} size="sm"
          {...yearKeys(index)} data-calendar-selected={year === view.year()} className={styles.monthYearOption}
          ref={year === view.year() ? selectedYear : undefined} variant={year === view.year() ? "primary" : "outline"}
          aria-label={`سال ${toPersianDigits(year)}`} aria-pressed={year === view.year()}
          disabled={year < firstYear || year > lastYear} data-year={year}
          onClick={() => choose("year", year, view.month())}>{toPersianDigits(year)}</KoochButton>)}
        </CalendarRows>
      </div>
      {outsideWindow && <p className="mt-1 text-xs text-muted-foreground">سال نمایش‌داده‌شده خارج از محدودهٔ پیمایش است؛ تاریخ ذخیره‌شده تغییر نکرده است.</p>}
      {firstYear > lastYear && <p role="alert" className="mt-1 text-xs text-destructive">محدودهٔ سال قابل پیمایش نیست؛ تنظیمات را بررسی کنید.</p>}
    </div>
    <KoochButton variant="ghost" size="sm" className={styles.monthYearReturn} onClick={() => onClose?.(view)}>نمایش روزها</KoochButton>
  </div>;
}

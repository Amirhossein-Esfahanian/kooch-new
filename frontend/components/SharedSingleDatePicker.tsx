"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useAnchoredPopover } from "@/lib/use-anchored-popover";
import dayjs, { Dayjs } from "dayjs";
import jalaliday from "jalaliday/dayjs";
import "dayjs/locale/fa";
import { type CalendarType, type DatePickerAccessibilityProps, displayDateParts } from "@/components/SharedDateRangePicker";
import { toPersianDigits } from "@/lib/persian-digits";
import { KoochSelect } from "@/components/KoochFormControls";
import {
  HolidayCalendarDayContent,
  HolidayCalendarDetails,
  holidayAccessibleLabel,
  holidayDayStateClass,
  useHolidayCalendarDetails,
} from "@/components/HolidayCalendarDayContent";
import { useHolidayCalendarMonths } from "@/hooks/useHolidayCalendarMonths";

dayjs.extend(jalaliday);

export interface SharedSingleDateLabels {
  today?: string;
  gregorian?: string;
  jalali?: string;
  title?: string;
}

export interface SharedSingleDatePickerProps extends DatePickerAccessibilityProps {
  /** Confirmed value as Gregorian ISO date: YYYY-MM-DD. */
  value: string | null;
  /** Called only after confirm; returns Gregorian ISO date. */
  onChange: (value: string | null) => void;
  /** Initial calendar type. Jalali is the default. */
  calendarType?: CalendarType;
  /** Disable days before today. */
  disablePastDates?: boolean;
  /** Minimum selectable Gregorian ISO date. */
  minDate?: string;
  /** Maximum selectable Gregorian ISO date. */
  maxDate?: string;
  /** Disabled Gregorian ISO dates or predicate. */
  disabledDates?: string[] | ((isoDate: string) => boolean);
  /** Placeholder shown when no date is selected. */
  placeholder?: string;
  /** Field label. Pass null to hide the internal label. */
  label?: string | null;
  /** Visual density of the control and calendar popover. */
  size?: "default" | "compact";
  /**
   * Commit immediately after selecting a day and hide footer actions.
   * Clicking outside closes the popover without changing the confirmed value.
   */
  autoConfirmOnSelect?: boolean;
  /** Direct calendar navigation; existing arrow-only presentation remains the default. */
  showMonthYearSelectors?: boolean;
  triggerIcon?: ReactNode;
  /** true portals to body; "dialog" uses the shared top-layer popover while retaining dialog focus scope. */
  portal?: boolean | "dialog";
  /** Persian label overrides. */
  labels?: SharedSingleDateLabels;
  /** Confirm button text. */
  confirmText?: string;
  /** Cancel button text. */
  cancelText?: string;
  /** Show Jalali/Gregorian toggle. */
  showGregorianToggle?: boolean;
  /** Extra classes for field button. */
  controlClassName?: string;
}

const jalaliMonths = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];
const gregorianMonths = [
  "ژانویه",
  "فوریه",
  "مارس",
  "آوریل",
  "مه",
  "ژوئن",
  "ژوئیه",
  "اوت",
  "سپتامبر",
  "اکتبر",
  "نوامبر",
  "دسامبر",
];
const weekdayLabels = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
const isoFormat = "YYYY-MM-DD";

function calendarName(calendarType: CalendarType) {
  return calendarType === "jalali" ? "jalali" : "gregory";
}

function asCalendar(date: Dayjs, calendarType: CalendarType) {
  return date
    .calendar(calendarName(calendarType))
    .locale(calendarType === "jalali" ? "fa" : "en");
}

function toIso(date: Dayjs) {
  return date.calendar("gregory").format(isoFormat);
}

function displayDate(
  isoDate: string | null,
  calendarType: CalendarType,
  placeholder: string,
) {
  if (!isoDate) return placeholder;
  return toPersianDigits(
    asCalendar(dayjs(isoDate), calendarType).format(
      calendarType === "jalali" ? "YYYY/MM/DD" : "YYYY-MM-DD",
    ),
  );
}

function monthTitle(month: Dayjs, calendarType: CalendarType) {
  const view = asCalendar(month, calendarType);
  const monthName =
    calendarType === "jalali"
      ? jalaliMonths[view.month()]
      : gregorianMonths[view.month()];
  return `${monthName} ${toPersianDigits(view.format("YYYY"))}`;
}

function firstWeekdayOffset(month: Dayjs, calendarType: CalendarType) {
  const day = asCalendar(month, calendarType)
    .startOf("month")
    .calendar("gregory")
    .day();
  return (day + 1) % 7;
}

function buildMonthDays(month: Dayjs, calendarType: CalendarType) {
  const calendarMonth = asCalendar(month, calendarType).startOf("month");
  const days: (Dayjs | null)[] = Array.from(
    { length: firstWeekdayOffset(month, calendarType) },
    () => null,
  );
  for (let day = 0; day < calendarMonth.daysInMonth(); day += 1)
    days.push(calendarMonth.add(day, "day"));
  while (days.length % 7 !== 0) days.push(null);
  return days;
}

function isDisabled(
  date: Dayjs,
  disablePastDates: boolean,
  minDate?: string,
  maxDate?: string,
  disabledDates?: string[] | ((isoDate: string) => boolean),
) {
  const iso = toIso(date);
  if (disablePastDates && dayjs(iso).isBefore(dayjs().startOf("day"), "day"))
    return true;
  if (minDate && dayjs(iso).isBefore(dayjs(minDate), "day")) return true;
  if (maxDate && dayjs(iso).isAfter(dayjs(maxDate), "day")) return true;
  if (Array.isArray(disabledDates) && disabledDates.includes(iso)) return true;
  if (typeof disabledDates === "function" && disabledDates(iso)) return true;
  return false;
}

function PopupHost({ portal, children }: { portal: boolean; children: ReactNode }) {
  return portal && typeof document !== "undefined"
    ? createPortal(children, document.body)
    : children;
}

export function SharedSingleDatePicker({
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  "aria-required": ariaRequired,
  value,
  onChange,
  calendarType = "jalali",
  disablePastDates = false,
  minDate,
  maxDate,
  disabledDates,
  placeholder = "انتخاب تاریخ",
  label = "تاریخ",
  size = "default",
  autoConfirmOnSelect = false,
  showMonthYearSelectors = false,
  triggerIcon,
  portal = false,
  labels,
  confirmText = "تایید",
  cancelText = "انصراف",
  showGregorianToggle = true,
  controlClassName,
}: SharedSingleDatePickerProps) {
  const generatedId = useId();
  const controlId = id ?? `kooch-date-${generatedId}`;
  const popupId = `${controlId}-popup`;
  const text = {
    today: labels?.today ?? "برو به امروز",
    gregorian: labels?.gregorian ?? "تقویم میلادی",
    jalali: labels?.jalali ?? "تقویم شمسی",
    title: labels?.title ?? "انتخاب تاریخ",
  };
  const [activeCalendar, setActiveCalendar] =
    useState<CalendarType>(calendarType);
  const [open, setOpen] = useState(false);
  const [tempDate, setTempDate] = useState<string | null>(value);
  const [visibleMonth, setVisibleMonth] = useState(() =>
    asCalendar(dayjs(), calendarType).startOf("month"),
  );
  const holidayDetails = useHolidayCalendarDetails();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [dialogPosition] = useAnchoredPopover(open && portal === "dialog", triggerRef, popoverRef);
  const [portalPosition, setPortalPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const buttonClass = `kooch-form-control ${
    controlClassName ??
    (size === "compact"
      ? "grid h-10 w-full min-w-0 max-w-full px-3 py-2 text-right text-sm transition"
      : "grid px-4 py-3 text-right transition")
  }`;
  const popoverClass =
    size === "compact"
      ? "absolute right-0 top-full z-50 mt-2 max-h-[min(72vh,360px)] w-[300px] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
      : "absolute right-0 top-full z-50 mt-3 w-full min-w-[min(92vw,360px)] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl sm:w-[360px]";
  const portalPopoverClass =
    size === "compact"
      ? "fixed z-[80] max-h-[min(72vh,360px)] w-[300px] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
      : "fixed z-[80] w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl";
  const { holidayByDate } = useHolidayCalendarMonths({
    visibleMonth,
    calendarType: activeCalendar,
    enabled: open,
  });
  const calendarMonth = asCalendar(visibleMonth, activeCalendar).startOf("month");
  const firstYear = minDate ? asCalendar(dayjs(minDate), activeCalendar).year() : 1;
  const lastYear = asCalendar(dayjs(maxDate), activeCalendar).year() + (maxDate ? 0 : 100);
  function monthOutsideBounds(month: Dayjs) {
    return Boolean((minDate && toIso(month.endOf("month")) < minDate) ||
      (maxDate && toIso(month.startOf("month")) > maxDate));
  }
  function navigateMonth(month: Dayjs) {
    let next = month.startOf("month");
    if (maxDate && toIso(next) > maxDate) next = asCalendar(dayjs(maxDate), activeCalendar).startOf("month");
    if (minDate && toIso(next.endOf("month")) < minDate) next = asCalendar(dayjs(minDate), activeCalendar).startOf("month");
    setVisibleMonth(next);
  }

  useEffect(() => setActiveCalendar(calendarType), [calendarType]);
  useEffect(
    () => holidayDetails.reset(),
    [activeCalendar, holidayDetails.reset, open, visibleMonth],
  );
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (
        !wrapperRef.current?.contains(event.target as Node) &&
        !popoverRef.current?.contains(event.target as Node)
      ) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);
  const updatePortalPosition = useCallback(() => {
    const trigger = triggerRef.current;
    const popup = popoverRef.current;
    if (!trigger || !popup) return;
    const triggerRect = trigger.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const margin = 16;
    const gap = size === "compact" ? 8 : 12;
    const left = Math.max(
      margin,
      Math.min(triggerRect.right - popupRect.width, window.innerWidth - popupRect.width - margin),
    );
    const below = triggerRect.bottom + gap;
    const above = triggerRect.top - popupRect.height - gap;
    const top = below + popupRect.height <= window.innerHeight - margin || above < margin
      ? Math.max(margin, Math.min(below, window.innerHeight - popupRect.height - margin))
      : above;
    setPortalPosition((previous) =>
      previous?.top === top && previous.left === left ? previous : { top, left },
    );
  }, [size]);

  useLayoutEffect(() => {
    if (!open || portal !== true) return;
    updatePortalPosition();
    window.addEventListener("resize", updatePortalPosition);
    window.addEventListener("scroll", updatePortalPosition, true);
    return () => {
      window.removeEventListener("resize", updatePortalPosition);
      window.removeEventListener("scroll", updatePortalPosition, true);
    };
  }, [open, portal, updatePortalPosition, visibleMonth, activeCalendar]);

  return (
    <div
      className={`relative grid ${size === "compact" ? "gap-1.5" : "gap-2"}`}
      ref={wrapperRef}
      dir="rtl"
    >
      {label && (
        <label htmlFor={controlId}
          className={
            size === "compact"
              ? "text-xs font-semibold text-slate-700"
              : "text-sm font-bold text-slate-700"
          }
        >
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={controlId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-required={ariaRequired}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={popupId}
        className={buttonClass}
        data-control-active={open ? "true" : undefined}
        onClick={() => {
          if (portal) setPortalPosition(null);
          setTempDate(value);
          setVisibleMonth(
            asCalendar(value ? dayjs(value) : dayjs(), activeCalendar).startOf(
              "month",
            ),
          );
          setOpen(true);
        }}
        type="button"
      >
        {triggerIcon ? <span className="flex items-center gap-2">
          {triggerIcon}<span className={`text-sm font-normal ${value ? "text-foreground" : "text-muted-foreground"}`}>{displayDate(value, activeCalendar, placeholder)}</span>
        </span> : <span className={`text-sm font-normal ${value ? "text-foreground" : "text-muted-foreground"}`}>
          {displayDate(value, activeCalendar, placeholder)}
        </span>}
      </button>

      {open && (
        <PopupHost portal={portal === true}>
        <div
          ref={popoverRef}
          id={popupId}
          role="dialog"
          aria-label={text.title}
          dir="rtl"
          popover={portal === "dialog" ? "manual" : undefined}
          className={portal ? portalPopoverClass : popoverClass}
          onKeyDown={portal ? (event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
              triggerRef.current?.focus();
            }
          } : undefined}
          style={portal ? {
            ...(portal === "dialog" ? { inset: "auto", margin: 0, maxHeight: dialogPosition?.maxHeight } : {}),
            top: (portal === "dialog" ? dialogPosition : portalPosition)?.top ?? 0,
            left: (portal === "dialog" ? dialogPosition : portalPosition)?.left ?? 0,
            visibility: (portal === "dialog" ? dialogPosition : portalPosition) ? "visible" : "hidden",
          } : undefined}
        >
          <div
            className={`flex flex-wrap items-center justify-between ${
              size === "compact" ? "mb-3 gap-2" : "mb-4 gap-3"
            }`}
          >
            <p
              className={
                size === "compact"
                  ? "text-xs font-bold text-slate-700"
                  : "text-sm font-bold text-slate-700"
              }
            >
              {text.title}
            </p>
            {showGregorianToggle && (
              <button
                className={
                  size === "compact"
                    ? "rounded-md border border-slate-200 px-2 py-1.5 text-xs font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
                    : "rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
                }
                onClick={() => {
                  const nextCalendar =
                    activeCalendar === "jalali" ? "gregorian" : "jalali";
                  setActiveCalendar(nextCalendar);
                  setVisibleMonth(
                    asCalendar(
                      tempDate ? dayjs(tempDate) : visibleMonth,
                      nextCalendar,
                    ).startOf("month"),
                  );
                }}
                type="button"
              >
                {activeCalendar === "jalali" ? text.gregorian : text.jalali}
              </button>
            )}
          </div>
          <div
            className={`flex items-center justify-between ${
              size === "compact" ? "mb-3" : "mb-4"
            }`}
            dir="rtl"
          >
            <button
              aria-label="ماه قبل"
              disabled={showMonthYearSelectors && monthOutsideBounds(calendarMonth.add(-1, "month"))}
              className={
                size === "compact"
                  ? "grid h-8 w-8 place-items-center rounded-full border border-slate-200 text-base font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
                  : "grid h-9 w-9 place-items-center rounded-full border border-slate-200 text-lg font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
              }
              onClick={() =>
                setVisibleMonth((current) =>
                  asCalendar(current, activeCalendar)
                    .add(-1, "month")
                    .startOf("month"),
                )
              }
              type="button"
            >
              ›
            </button>
            {showMonthYearSelectors ? <div className="flex min-w-0 items-center gap-2 px-2">
              <KoochSelect aria-label="ماه" value={calendarMonth.month()} onChange={event => navigateMonth(calendarMonth.month(Number(event.target.value)))}>
                {(activeCalendar === "jalali" ? jalaliMonths : gregorianMonths).map((month, index) =>
                  <option key={month} value={index} disabled={monthOutsideBounds(calendarMonth.month(index))}>{month}</option>)}
              </KoochSelect>
              <KoochSelect aria-label="سال" value={calendarMonth.year()} onChange={event => navigateMonth(calendarMonth.year(Number(event.target.value)))}>
                {Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, index) => lastYear - index).map(year =>
                  <option key={year} value={year}>{toPersianDigits(year)}</option>)}
              </KoochSelect>
            </div> : <h3
              className={
                size === "compact"
                  ? "text-center text-sm font-bold text-slate-950"
                  : "text-center text-base font-bold text-slate-950"
              }
            >
              {monthTitle(visibleMonth, activeCalendar)}
            </h3>}
            <button
              aria-label="ماه بعد"
              disabled={showMonthYearSelectors && monthOutsideBounds(calendarMonth.add(1, "month"))}
              className={
                size === "compact"
                  ? "grid h-8 w-8 place-items-center rounded-full border border-slate-200 text-base font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
                  : "grid h-9 w-9 place-items-center rounded-full border border-slate-200 text-lg font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
              }
              onClick={() =>
                setVisibleMonth((current) =>
                  asCalendar(current, activeCalendar)
                    .add(1, "month")
                    .startOf("month"),
                )
              }
              type="button"
            >
              ‹
            </button>
          </div>
          <div
            className={`grid grid-cols-7 text-center font-bold text-slate-400 ${
              size === "compact" ? "text-[11px]" : "text-xs"
            }`}
          >
            {weekdayLabels.map((weekday) => (
              <span className="py-1" key={weekday}>
                {weekday}
              </span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7">
            {buildMonthDays(visibleMonth, activeCalendar).map((date, index) => {
              if (!date)
                return (
                  <span
                    className={size === "compact" ? "h-8" : "h-10"}
                    key={`empty-${index}`}
                  />
                );
              const iso = toIso(date);
              const disabled = isDisabled(
                date,
                disablePastDates,
                minDate,
                maxDate,
                disabledDates,
              );
              const selected = tempDate === iso;
              const today = iso === dayjs().format(isoFormat);
              const holiday = holidayByDate.get(iso);
              const dayText = toPersianDigits(
                asCalendar(date, activeCalendar).format("D"),
              );
              const visualState = { selected, disabled, today };
              const fullDate = displayDateParts(iso, activeCalendar);
              const accessibleDate = `${fullDate.weekday}، ${fullDate.date}`;
              return (
                <button
                  aria-label={holidayAccessibleLabel(accessibleDate, holiday) ?? accessibleDate}
                  aria-pressed={selected}
                  aria-current={today ? "date" : undefined}
                  className={`${
                    size === "compact" ? "h-8 text-xs" : "h-10 text-sm"
                  } rounded-[4px] font-bold transition ${holidayDayStateClass(
                    visualState,
                    holiday,
                    "text-slate-700 hover:bg-[var(--theme-primary-soft)]",
                  )}`}
                  data-calendar-date={iso}
                  data-holiday={holiday ? "true" : undefined}
                  data-holiday-kind={
                    holiday?.isOfficialHoliday
                      ? "official"
                      : holiday?.isWeeklyHoliday
                        ? "weekly"
                        : undefined
                  }
                  disabled={disabled}
                  key={iso}
                  onBlur={holidayDetails.clearFocusedHoliday}
                  onClick={() => {
                    if (disabled) return;
                    setTempDate(iso);
                    holidayDetails.selectHoliday(holiday);
                    if (autoConfirmOnSelect) {
                      onChange(iso);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }
                  }}
                  onFocus={() => holidayDetails.focusHoliday(holiday)}
                  onMouseEnter={() => holidayDetails.hoverHoliday(holiday)}
                  onMouseLeave={holidayDetails.clearHoveredHoliday}
                  type="button"
                >
                  <HolidayCalendarDayContent
                    dayText={dayText}
                    holiday={holiday}
                    state={visualState}
                  />
                </button>
              );
            })}
          </div>
          {!autoConfirmOnSelect && (
            <div
              className={
                size === "compact"
                  ? "mt-3 border-t border-slate-100 pt-2"
                  : "mt-5 border-t border-slate-100 pt-3"
              }
              data-picker-footer="true"
            >
            <div className="sm:hidden" data-mobile-holiday-details-row="true">
              <HolidayCalendarDetails titles={holidayDetails.titles} />
            </div>
            <div
              className={`grid w-full min-w-0 grid-cols-[auto_1fr_auto] items-center ${
                size === "compact" ? "min-h-10 gap-2" : "min-h-12 gap-3"
              }`}
              data-picker-footer-grid="true"
              dir="rtl"
            >
              <div
                className="col-start-1 flex flex-nowrap items-center gap-2 justify-self-start whitespace-nowrap"
                data-picker-action-group="true"
              >
                <button
                  className={
                    size === "compact"
                      ? "shrink-0 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700"
                      : "shrink-0 rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700"
                  }
                  onClick={() => setOpen(false)}
                  type="button"
                >
                  {cancelText}
                </button>
                <button
                  disabled={Boolean(tempDate && isDisabled(dayjs(tempDate), disablePastDates, minDate, maxDate, disabledDates))}
                  className={
                    size === "compact"
                      ? "shrink-0 rounded-md bg-[var(--theme-primary)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--theme-primary-hover)]"
                      : "shrink-0 rounded-lg bg-[var(--theme-primary)] px-5 py-2 text-sm font-bold text-white hover:bg-[var(--theme-primary-hover)]"
                  }
                  onClick={() => {
                    if (tempDate && isDisabled(dayjs(tempDate), disablePastDates, minDate, maxDate, disabledDates)) return;
                    onChange(tempDate);
                    setOpen(false);
                  }}
                  type="button"
                >
                  {confirmText}
                </button>
              </div>
              <span
                aria-hidden="true"
                className="col-start-2 sm:hidden"
                data-mobile-footer-spacer="true"
              />
              <div
                className="col-start-2 hidden min-w-0 justify-self-stretch sm:block"
                data-desktop-holiday-details="true"
              >
                <HolidayCalendarDetails titles={holidayDetails.titles} />
              </div>
              <button
                className={
                  size === "compact"
                    ? "col-start-3 min-w-0 max-w-full justify-self-end whitespace-normal rounded-md border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
                    : "col-start-3 min-w-0 max-w-full justify-self-end whitespace-normal rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
                }
                data-picker-today-action="true"
                disabled={isDisabled(dayjs(), disablePastDates, minDate, maxDate, disabledDates)}
                onClick={() => {
                  const today = dayjs();
                  setVisibleMonth(
                    asCalendar(today, activeCalendar).startOf("month"),
                  );
                  setTempDate(toIso(today));
                }}
                type="button"
              >
                {text.today}
              </button>
              </div>
            </div>
          )}
        </div>
        </PopupHost>
      )}
    </div>
  );
}

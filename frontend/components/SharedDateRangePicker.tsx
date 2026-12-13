"use client";

import { type AriaAttributes, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toPersianDigits as normalizePersianDigits } from "@/lib/persian-digits";
import { handlePopoverEscape, useAnchoredPopover } from "@/lib/use-anchored-popover";
import {
  getDateRangeValidationError, isDateDisabled, type DateRangeSelectionOptions,
  type CalendarNavigationOptions, isCalendarMonthOutsideBounds, navigateCalendarTo, getCalendarNavigationBounds,
  type CalendarType, asCalendarDate as asCalendar, toCalendarIsoDate as toIso,
  formatCalendarDate as displayDate, getCalendarDateParts as displayDateParts,
  getCalendarMonthTitle as monthTitle, buildCalendarMonthDays as buildMonthDays,
  calendarWeekdayLabels as weekdayLabels, calendarIsoFormat as isoFormat,
  shiftCalendarMonth, getExclusiveRangeLength,
} from "@/lib/date-utils";
import dayjs, { Dayjs } from "dayjs";
import { KoochDialog } from "@/components/KoochDialog";
import { CalendarMonthYearPanel } from "@/components/CalendarMonthYearPanel";
import { KoochIcon } from "@/components/KoochIcon";
import { KoochButton } from "@/components/KoochButton";
import styles from "@/components/KoochDatePicker.module.css";
import {
  HolidayCalendarDayContent,
  HolidayCalendarDetails,
  holidayAccessibleLabel,
  holidayDayStateClass,
  useHolidayCalendarDetails,
} from "@/components/HolidayCalendarDayContent";
import { useHolidayCalendarMonths } from "@/hooks/useHolidayCalendarMonths";
import { useShowsTwoCalendarMonths } from "@/hooks/useShowsTwoCalendarMonths";
import { useCalendarKeyboard } from "@/hooks/useCalendarKeyboard";
import { CalendarRows } from "@/components/CalendarRows";
import { useDatePickerPopup, type DatePickerPopupAnimation } from "@/hooks/useDatePickerPopup";
import { useManualDateEntry } from "@/hooks/useManualDateEntry";
import { KoochInput } from "@/components/KoochFormControls";

export type { CalendarType } from "@/lib/date-utils";
export { getCalendarDateParts as displayDateParts } from "@/lib/date-utils";
export type CalendarDaySpacing = "compact" | "normal" | "comfortable";
export type DateRangeFieldSize = "standard" | "compact";

export type SharedDateRangeValue = {
  startDate: string | null;
  endDate: string | null;
};

export interface SharedDateLabels {
  start?: string;
  end?: string;
  today?: string;
  gregorian?: string;
  jalali?: string;
  rangeTitle?: string;
}

export type DatePickerAccessibilityProps = Pick<AriaAttributes,
  "aria-label" | "aria-labelledby" | "aria-describedby" | "aria-invalid" | "aria-required"> & { id?: string };

export interface SharedDateRangePickerProps extends DatePickerAccessibilityProps, DateRangeSelectionOptions, CalendarNavigationOptions {
  popupAnimation?: DatePickerPopupAnimation;
  visibleMonthCount?: "auto" | 1 | 2;
  dialogContentClassName?: string;
  dialogBodyClassName?: string;
  dialogFooterClassName?: string;
  /** Confirmed value. Dates must be Gregorian ISO strings: YYYY-MM-DD. */
  value: SharedDateRangeValue;
  /** Called only after confirm; returns Gregorian ISO strings. */
  onChange: (value: SharedDateRangeValue) => void;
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
  /** Placeholder for start input. */
  placeholderStart?: string;
  /** Placeholder for end input. */
  placeholderEnd?: string;
  /** Persian label overrides. */
  labels?: SharedDateLabels;
  /** Confirm button text. */
  confirmText?: string;
  /** Cancel button text. */
  cancelText?: string;
  /** Show Jalali/Gregorian toggle. */
  showGregorianToggle?: boolean;
  /** Use labels above fields. */
  labelsAbove?: boolean;
  /** Hide labels inside field buttons. */
  showFieldLabels?: boolean;
  /** Extra classes for field buttons. */
  controlClassName?: string;
  /** Separate triggers only; combined booking fields keep fieldSize and their existing icons. */
  size?: "default" | "compact";
  triggerIcon?: ReactNode;
  showCalendarIcon?: boolean;
  clearable?: boolean;
  manualInput?: boolean;
  highlightHolidays?: boolean;
  /** Open the calendar panel inside KoochDialog instead of the inline popover. */
  openOnDialog?: boolean;
  /** Opt-in overflow-safe popup; openOnDialog takes precedence. */
  portal?: boolean | "dialog";
  /** @internal Render a single two-part range control. */
  combinedField?: boolean;
  /** Keep segment labels visible in the combined control, including after selection. */
  showCombinedFieldLabels?: boolean;
  /** @internal Commit and close as soon as the second date is selected. */
  autoCommit?: boolean;
  /** Keep the existing footer actions by default. */
  showFooterActions?: boolean;
  /** Load holiday metadata for day classification, styling, and labels. */
  loadHolidayData?: boolean;
  /** Show holiday occasion details in the picker footer. */
  showOccasions?: boolean;
  /** Calendar density. The normal value preserves the existing layout. */
  daySpacing?: CalendarDaySpacing;
  /** @internal Size of the combined field presentation. */
  fieldSize?: DateRangeFieldSize;
}

type ActiveField = "startDate" | "endDate";

// Preserve range-label compatibility: localize ASCII digits without rewriting literal Arabic digits.
const toPersianDigits = (value: string | number) => String(value).replace(/[0-9]+/g, digits => normalizePersianDigits(digits));

function CalendarFieldIcon({ type }: { type: "in" | "out" }) {
  const icon = type === "in" ? "/svgs/calin.svg" : "/svgs/calout.svg";

  return (
    <span
      aria-hidden="true"
      className="h-7 w-7 shrink-0 bg-current"
      style={{
        WebkitMask: `url("${icon}") center / contain no-repeat`,
        mask: `url("${icon}") center / contain no-repeat`,
      }}
    />
  );
}

function isBefore(firstDate: string, secondDate: string) {
  return dayjs(firstDate).isBefore(dayjs(secondDate), "day");
}

function isAfter(firstDate: string, secondDate: string) {
  return dayjs(firstDate).isAfter(dayjs(secondDate), "day");
}

function isBetween(
  date: string,
  startDate: string | null,
  endDate: string | null,
) {
  if (!startDate || !endDate) return false;
  return isAfter(date, startDate) && isBefore(date, endDate);
}

export function SharedDateRangePicker({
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
  showMonthYearSelectors = false,
  yearRange,
  visibleMonthCount = "auto",
  independentEndpoints = false,
  rangeClickBehavior = "editEndpoint",
  popupAnimation = "none",
  allowSameDay = true,
  minRangeLength,
  maxRangeLength,
  rangeDurationMode = "exclusive",
  validateInteriorDates = false,
  placeholderStart = "انتخاب تاریخ",
  placeholderEnd = "انتخاب تاریخ",
  labels,
  confirmText = "تایید",
  cancelText = "انصراف",
  showGregorianToggle = true,
  labelsAbove = false,
  showFieldLabels = true,
  controlClassName,
  size = "default",
  triggerIcon,
  showCalendarIcon = false,
  clearable = false,
  manualInput = false,
  highlightHolidays = true,
  openOnDialog = false,
  portal = false,
  dialogContentClassName = "",
  dialogBodyClassName = "",
  dialogFooterClassName = "",
  combinedField = false,
  showCombinedFieldLabels = false,
  autoCommit = false,
  showFooterActions = true,
  loadHolidayData = true,
  showOccasions = true,
  daySpacing = "normal",
  fieldSize = "standard",
}: SharedDateRangePickerProps) {
  const generatedId = useId();
  const controlId = id ?? `kooch-range-${generatedId}`;
  const popupId = `${controlId}-popup`;
  const errorId = `${controlId}-validation`;
  const text = {
    start: labels?.start ?? "تاریخ رفت",
    end: labels?.end ?? "تاریخ برگشت",
    today: labels?.today ?? "برو به امروز",
    gregorian: labels?.gregorian ?? "تقویم میلادی",
    jalali: labels?.jalali ?? "تقویم شمسی",
    rangeTitle: labels?.rangeTitle ?? "انتخاب بازه سفر",
  };
  const [activeCalendar, setActiveCalendar] =
    useState<CalendarType>(calendarType);
  const [activeField, setActiveField] = useState<ActiveField | null>(null);
  const [tempStartDate, setTempStartDate] = useState<string | null>(
    value.startDate,
  );
  const [tempEndDate, setTempEndDate] = useState<string | null>(value.endDate);
  const [editingEndpoint, setEditingEndpoint] = useState<ActiveField>("startDate");
  const [restartPending, setRestartPending] = useState(true);
  const [panelIndex, setPanelIndex] = useState<number | null>(null);
  const monthHeaderRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const visibleContextRef = useRef(dayjs(value.startDate ?? undefined));
  const inlineNavigation = showMonthYearSelectors === "inline";
  const navigationBounds = { minDate, maxDate, yearRange: inlineNavigation ? yearRange ?? {} : yearRange };
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const constraints = { disablePastDates, minDate, maxDate, disabledDates,
    allowSameDay, minRangeLength, maxRangeLength, rangeDurationMode, validateInteriorDates };
  const draftError = activeField ? getDateRangeValidationError({ startDate: tempStartDate, endDate: tempEndDate }, constraints) : null;
  const calendarValidationMessage = activeField ? selectionError ?? ((tempStartDate || tempEndDate) ? draftError : null) : null;
  const [visibleMonth, setVisibleMonth] = useState(() =>
    asCalendar(dayjs(), calendarType).startOf("month"),
  );
  const holidayDetails = useHolidayCalendarDetails();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const combinedTriggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const manual = useManualDateEntry({ enabled: manualInput, values: [value.startDate, value.endDate], calendarType: activeCalendar, immediate: autoCommit,
    validate: dates => {
      if (yearRange && dates.some(date => date && isCalendarMonthOutsideBounds(dayjs(date), activeCalendar, { ...constraints, yearRange })))
        return "تاریخ واردشده خارج از سال‌های مجاز است.";
      return getDateRangeValidationError({ startDate: dates[0], endDate: dates[1] }, constraints);
    },
    onDraft: (dates, index) => {
      let end = dates[1];
      if (index === 0 && dates[0] && end && (!independentEndpoints || getDateRangeValidationError({ startDate: dates[0], endDate: end }, constraints))) {
        end = null; manual.stage([dates[0], null]);
      }
      setTempStartDate(dates[0]); setTempEndDate(end); setSelectionError(null);
    },
    onCommit: (dates, restoreFocus) => commit({ startDate: dates[0], endDate: dates[1] }, restoreFocus),
    onConfirm: index => {
      const field = index === 0 ? "startDate" : "endDate";
      combinedTriggerRef.current = wrapperRef.current?.querySelector<HTMLButtonElement>(`[data-manual-calendar="${field}"]`) ?? null;
      open(field, field, false);
    }, onEscape: () => close(false),
  });
  const validationMessage = manual.error ?? calendarValidationMessage;
  const describedBy = [ariaDescribedBy, validationMessage ? errorId : null].filter(Boolean).join(" ") || undefined;
  const dateButtonBase = `kooch-form-control ${
    controlClassName ?? (size === "compact" ? "grid min-h-10 w-full min-w-0 px-3 py-2 text-right text-sm transition" : "grid px-4 py-3 text-right text-sm transition")
  }`;
  const icon = triggerIcon ?? (showCalendarIcon ? <KoochIcon name="calendar" className="text-muted-foreground" /> : null);
  const isOpen = activeField !== null;
  const popup = useDatePickerPopup(isOpen, openOnDialog ? "none" : popupAnimation, popupRef);
  const animationField = useRef<ActiveField>("startDate");
  const [position, , portalTarget, nativePopover] = useAnchoredPopover(popup.present, combinedTriggerRef, popupRef, false, {
    interactive: isOpen, untransformedMeasurements: popup.animated,
    animationAnchor: () => combinedField && !manualInput
      ? combinedTriggerRef.current?.querySelector<HTMLElement>(`[data-date-endpoint="${animationField.current}"]`)?.getBoundingClientRect()
      : undefined,
    portal: openOnDialog ? false : portal, strategy: portal ? "fixed" : "absolute", position: !openOnDialog,
    dismissOnOutside: !openOnDialog, onDismiss: reason => close(reason !== "outside", reason !== "outside"),
    onEscape: () => { if (inlineNavigation && panelIndex !== null) { closePanel(); return true; } return false; },
  });
  function close(restoreFocus = true, discardManual = true) {
    if (manualInput && discardManual) manual.reset();
    setTempStartDate(value.startDate);
    setTempEndDate(value.endDate);
    setActiveField(null);
    setPanelIndex(null);
    setSelectionError(null);
    if (restoreFocus) window.requestAnimationFrame(() => { if (!popup.openRef.current) combinedTriggerRef.current?.focus(); });
  }
  const { holidayByDate } = useHolidayCalendarMonths({
    visibleMonth,
    calendarType: activeCalendar,
    includeResponsiveSecondMonth: visibleMonthCount === "auto",
    monthCount: visibleMonthCount === "auto" ? undefined : visibleMonthCount,
    enabled: isOpen && loadHolidayData,
  });

  useEffect(() => {
    setActiveCalendar(calendarType);
    if (inlineNavigation) setVisibleMonth(asCalendar(visibleContextRef.current, calendarType).startOf("month"));
  }, [calendarType, inlineNavigation]);
  useEffect(() => setPanelIndex(null), [visibleMonthCount, showMonthYearSelectors]);
  useEffect(() => {
    setTempStartDate(value.startDate);
    setTempEndDate(value.endDate);
    setSelectionError(null);
    setRestartPending(true);
  }, [value.startDate, value.endDate]);
  useEffect(() => setSelectionError(null), [disablePastDates, minDate, maxDate, disabledDates,
    allowSameDay, minRangeLength, maxRangeLength, rangeDurationMode, validateInteriorDates]);
  useEffect(
    () => holidayDetails.reset(),
    [activeCalendar, holidayDetails.reset, isOpen, visibleMonth, loadHolidayData, showOccasions],
  );

  const months = useMemo(
    () => [
      visibleMonth,
      ...(visibleMonthCount === 1 ? [] : [shiftCalendarMonth(visibleMonth, activeCalendar, 1)]),
    ],
    [activeCalendar, visibleMonth, visibleMonthCount],
  );
  function navigateMonth(month: Dayjs, index = 0) {
    let first = shiftCalendarMonth(month, activeCalendar, -index);
    if (showMonthYearSelectors && isCalendarMonthOutsideBounds(first, activeCalendar, navigationBounds)) {
      const { firstYear, lastYear } = getCalendarNavigationBounds(activeCalendar, navigationBounds);
      const year = Math.max(firstYear, Math.min(lastYear, first.year()));
      const boundaryMonth = first.year() < firstYear ? 0 : first.year() > lastYear ? 11 : first.month();
      first = navigateCalendarTo(first, activeCalendar, year, boundaryMonth, navigationBounds);
      if (panelIndex !== null) setPanelIndex(0);
    }
    visibleContextRef.current = first;
    setVisibleMonth(first);
  }
  const monthOutsideBounds = (month: Dayjs) => isCalendarMonthOutsideBounds(month, activeCalendar, navigationBounds);
  function closePanel() {
    setPanelIndex(null);
  }
  const responsiveSecondMonth = useShowsTwoCalendarMonths(visibleMonthCount === "auto");
  const actualMonthCount = visibleMonthCount === "auto" ? (responsiveSecondMonth ? 2 : 1) : visibleMonthCount;
  const keyboard = useCalendarKeyboard({ open: isOpen, expanded: inlineNavigation && panelIndex !== null, root: popupRef,
    calendarType: activeCalendar, visibleMonth, monthCount: actualMonthCount,
    preferredDate: activeField === "endDate" ? tempEndDate ?? tempStartDate : tempStartDate,
    disabled: iso => isDateDisabled(iso, constraints) || (Boolean(yearRange) && isCalendarMonthOutsideBounds(dayjs(iso), activeCalendar, navigationBounds)),
    navigate: next => navigateMonth(next), modalFocus: openOnDialog });

  function open(field: ActiveField, originField = field, toggle = true) {
    if (toggle && isOpen && popupAnimation === "anchored" && activeField === field) { close(); return; }
    animationField.current = originField;
    setRestartPending(true);
    if (openOnDialog) combinedTriggerRef.current?.focus({ preventScroll: true });
    setPanelIndex(null);
    setActiveField(field);
    setEditingEndpoint(field === "endDate" && !(manualInput && manual.dirty ? manual.parsed[0] : value.startDate) ? "startDate" : field);
    setSelectionError(null);
    setTempStartDate(manualInput && manual.dirty ? manual.parsed[0] : value.startDate);
    setTempEndDate(manualInput && manual.dirty ? manual.parsed[1] : value.endDate);
    const visibleDate = manualInput && manual.dirty ? manual.parsed[field === "endDate" ? 1 : 0] : independentEndpoints && field === "endDate" ? value.endDate ?? value.startDate : value.startDate;
    visibleContextRef.current = visibleDate ? dayjs(visibleDate) : dayjs();
    setVisibleMonth(asCalendar(visibleDate ? dayjs(visibleDate) : dayjs(), activeCalendar).startOf("month"));
  }

  function commit(range: SharedDateRangeValue, restoreFocus = true) {
    const error = getDateRangeValidationError(range, constraints);
    setSelectionError(error);
    if (error) return;
    if (rangeClickBehavior === "restartRange" && range.startDate === value.startDate && range.endDate === value.endDate) {
      close(restoreFocus);
      return;
    }
    onChange(range);
    close(restoreFocus);
  }

  function selectDay(date: Dayjs) {
    if (isDateDisabled(toIso(date), constraints))
      return;
    const iso = toIso(date);
    const holiday = holidayByDate.get(iso);
    holidayDetails.selectHoliday(holiday);
    let nextStartDate: string | null;
    let nextEndDate: string | null;

    setSelectionError(null);
    if (rangeClickBehavior === "restartRange") {
      if (restartPending || !tempStartDate || tempEndDate) {
        nextStartDate = iso;
        nextEndDate = null;
        setRestartPending(false);
      } else {
        const error = getDateRangeValidationError({ startDate: tempStartDate, endDate: iso }, constraints);
        if (error) { setSelectionError(error); return; }
        nextStartDate = tempStartDate;
        nextEndDate = iso;
      }
    } else if (independentEndpoints) {
      if (editingEndpoint === "startDate") {
        nextStartDate = iso;
        nextEndDate = tempEndDate;
        if (nextEndDate && getDateRangeValidationError({ startDate: iso, endDate: nextEndDate }, constraints)) nextEndDate = null;
        setEditingEndpoint("endDate");
      } else {
        const error = getDateRangeValidationError({ startDate: tempStartDate, endDate: iso }, constraints);
        if (error) { setSelectionError(error); return; }
        nextStartDate = tempStartDate;
        nextEndDate = iso;
      }
    } else if (!tempStartDate || tempEndDate) {
      nextStartDate = iso;
      nextEndDate = null;
    } else if (isBefore(iso, tempStartDate)) {
      nextStartDate = iso;
      nextEndDate = tempStartDate;
    } else {
      nextStartDate = tempStartDate;
      nextEndDate = iso;
    }

    setTempStartDate(nextStartDate);
    setTempEndDate(nextEndDate);
    if (manualInput) manual.stage([nextStartDate, nextEndDate]);

    if (autoCommit && nextEndDate) {
      commit({ startDate: nextStartDate, endDate: nextEndDate });
    }
  }

  function renderCombinedField() {
    const start = value.startDate
      ? displayDateParts(value.startDate, activeCalendar)
      : null;
    const end = value.endDate
      ? displayDateParts(value.endDate, activeCalendar)
      : null;
    const compact = fieldSize === "compact";

    return (
      <button
        ref={combinedTriggerRef}
        id={controlId}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={describedBy}
        aria-invalid={validationMessage ? true : ariaInvalid}
        aria-required={ariaRequired}
        aria-controls={popupId}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : `${text.start}: ${start?.date ?? placeholderStart}، ${text.end}: ${end?.date ?? placeholderEnd}`)}
        className={`kooch-form-control grid w-full min-w-0 grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] items-stretch text-right transition ${compact ? "min-h-12 px-3 py-1.5" : "min-h-16 px-4 py-2.5"}`}
        data-control-active={isOpen ? "true" : undefined}
        data-combined-date-field="true"
        data-field-size={fieldSize}
        onClick={(event) => {
          const field = event.target instanceof Element && event.target.closest('[data-date-endpoint="endDate"]') ? "endDate" : "startDate";
          open(independentEndpoints ? field : "startDate", field);
        }}
        onKeyDown={(event) => {
          if (independentEndpoints && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
            event.preventDefault();
            open(event.key === "ArrowLeft" ? "endDate" : "startDate");
            return;
          }
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          open("startDate");
        }}
        type="button"
      >
        <span
          data-date-endpoint="startDate"
          className={`flex min-w-0 items-center ${compact ? "gap-2" : "gap-3"}`}
        >
          <CalendarFieldIcon type="in" />
          <span className={`grid min-w-0 ${compact ? "gap-0" : "gap-0.5"}`}>
            {showCombinedFieldLabels && <span className="text-xs font-semibold text-muted-foreground" data-date-label="start">{text.start}</span>}
            {start ? (
              <>
                <span
                  className={`${compact ? "text-xs" : "text-sm"} font-semibold leading-5`}
                  data-date-primary="start"
                >
                  {start.date}
                </span>
                <span
                  className="text-xs leading-4 text-muted-foreground"
                  data-date-weekday="start"
                >
                  {start.weekday}
                </span>
              </>
            ) : (
              <span
                className={`${compact ? "text-xs" : "text-sm"} font-medium text-muted-foreground`}
              >
                {placeholderStart}
              </span>
            )}
          </span>
        </span>

        <span
          aria-hidden="true"
          className="my-1 w-px bg-border"
          data-date-divider="true"
        />

        <span
          className={`flex min-w-0 items-center ${compact ? "gap-2 pe-3" : "gap-3 pe-4"}`}
          data-date-endpoint="endDate"
        >
          <CalendarFieldIcon type="out" />
          <span className={`grid min-w-0 ${compact ? "gap-0" : "gap-0.5"}`}>
            {showCombinedFieldLabels && <span className="text-xs font-semibold text-muted-foreground" data-date-label="end">{text.end}</span>}
            {end ? (
              <>
                <span
                  className={`${compact ? "text-xs" : "text-sm"} font-semibold leading-5`}
                  data-date-primary="end"
                >
                  {end.date}
                </span>
                <span
                  className="text-xs leading-4 text-muted-foreground"
                  data-date-weekday="end"
                >
                  {end.weekday}
                </span>
              </>
            ) : (
              <span
                className={`${compact ? "text-xs" : "text-sm"} font-medium text-muted-foreground`}
              >
                {placeholderEnd}
              </span>
            )}
          </span>
        </span>
      </button>
    );
  }

  function renderDateButton(
    field: ActiveField,
    label: string,
    valueDate: string | null,
    placeholder: string,
  ) {
    const active = activeField === field;
    if (manualInput) {
      const index = field === "startDate" ? 0 : 1;
      const inputId = index === 0 ? controlId : `${controlId}-end`;
      return <div className="grid min-w-0 gap-1.5">
        <label htmlFor={inputId} className="text-xs font-semibold text-muted-foreground">{label}</label>
        <div className={styles.manualControl}>
          <KoochInput {...manual.inputProps(index)} id={inputId}
            aria-label={ariaLabelledBy ? undefined : `${ariaLabel ? `${ariaLabel}، ` : ""}${label}`}
            aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${inputId}-manual-label` : undefined}
            aria-describedby={describedBy} aria-invalid={Boolean(validationMessage) || ariaInvalid}
            aria-required={ariaRequired} required={ariaRequired === true || ariaRequired === "true"}
            className={`min-w-0 w-full ${combinedField ? "" : controlClassName ?? ""}`} />
          <span className="sr-only" id={`${inputId}-manual-label`}>{label}</span>
          <button type="button" className={styles.calendarTrigger} data-manual-calendar={field}
            id={`${inputId}-calendar`} aria-label={`تقویم ${label}`} aria-haspopup="dialog" aria-controls={popupId} aria-expanded={isOpen}
            onClick={event => { combinedTriggerRef.current = event.currentTarget; open(field); }}>
            {icon ?? <KoochIcon name="calendar" />}
          </button>
        </div>
      </div>;
    }
    const content = <>
      {showFieldLabels && !labelsAbove && <span className="text-xs font-semibold text-muted-foreground">{toPersianDigits(label)}</span>}
      <span className={`${showFieldLabels && !labelsAbove ? "mt-1" : ""} text-sm font-normal ${valueDate ? "text-foreground" : "text-muted-foreground"}`}>
        {displayDate(valueDate, activeCalendar, toPersianDigits(placeholder))}
      </span>
    </>;
    return (
      <div className="grid gap-2">
        {labelsAbove && (
          <span className="text-sm font-semibold text-foreground">
            {toPersianDigits(label)}
          </span>
        )}
        <button
          id={field === "startDate" ? controlId : `${controlId}-end`}
          aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${controlId}-${field}-name` : undefined}
          aria-label={ariaLabelledBy ? undefined : `${ariaLabel ? `${ariaLabel}، ` : ""}${label}: ${displayDate(valueDate, activeCalendar, toPersianDigits(placeholder))}`}
          aria-describedby={describedBy}
          aria-invalid={validationMessage ? true : ariaInvalid}
          aria-required={ariaRequired}
          aria-controls={popupId}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          className={dateButtonBase}
          data-control-active={active ? "true" : undefined}
          onClick={(event) => {
            combinedTriggerRef.current = event.currentTarget;
            open(field);
          }}
          type="button"
        >
          <span className="sr-only" id={`${controlId}-${field}-name`}>{label}: {displayDate(valueDate, activeCalendar, toPersianDigits(placeholder))}</span>
          {icon ? <span className="flex min-w-0 items-center gap-2">{icon}<span className="grid min-w-0">{content}</span></span> : content}
        </button>
      </div>
    );
  }

  // Only touching endpoints need an inset; separate weeks/month panels already have a visual break.
  const separateAdjacentEndpoints = Boolean(tempStartDate && tempEndDate &&
    getExclusiveRangeLength(tempStartDate, tempEndDate) === 1 &&
    dayjs(tempStartDate).day() !== 5 &&
    asCalendar(dayjs(tempStartDate), activeCalendar).format("YYYY-MM") ===
      asCalendar(dayjs(tempEndDate), activeCalendar).format("YYYY-MM"));

  const pickerPanel = (
    <div
      ref={popupRef}
      inert={popup.exiting || undefined}
      aria-hidden={popup.exiting || undefined}
      data-popup-animation={popup.animated ? "anchored" : undefined}
      data-popup-state={isOpen ? "open" : "closing"}
      data-popup-positioned={Boolean(position)}
      data-popup-placement={position?.placement}
      onClickCapture={event => { if (!isOpen) { event.preventDefault(); event.stopPropagation(); } }}
      onKeyDownCapture={event => { if (!isOpen) { event.preventDefault(); event.stopPropagation(); } }}
      onKeyDown={event => handlePopoverEscape(event, () => { if (inlineNavigation && panelIndex !== null) closePanel(); else close(); })}
      popover={!openOnDialog && nativePopover ? "manual" : undefined}
      style={openOnDialog ? undefined : { position: portal ? "fixed" : "absolute", inset: "auto", right: "auto", margin: 0,
        top: position?.top ?? 0, left: position?.left ?? 0, maxHeight: position?.maxHeight,
        minWidth: "min(360px, calc(100vw - 2rem))", maxWidth: "calc(100vw - 2rem)", overflowY: "auto", overscrollBehavior: "contain", pointerEvents: isOpen ? "auto" : "none",
        transformOrigin: popup.animated && position ? `${position.originX}px ${position.originY}px` : undefined,
        visibility: position ? "visible" : "hidden" }}
      id={openOnDialog ? undefined : popupId}
      className={
        openOnDialog
          ? `${styles.calendar} text-card-foreground`
          : `${styles.calendar} absolute right-0 top-full z-50 mt-3 w-full min-w-[min(92vw,360px)] rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl sm:w-[680px] ${daySpacing === "compact" ? "p-3" : daySpacing === "comfortable" ? "p-5" : "p-4"}`
      }
      aria-label={!openOnDialog ? toPersianDigits(text.rangeTitle) : undefined}
      data-calendar-day-spacing={daySpacing}
      role={!openOnDialog ? "dialog" : undefined}
    >
      <div
        className={`${daySpacing === "compact" ? "mb-3" : daySpacing === "comfortable" ? "mb-5" : "mb-4"} flex flex-wrap items-center justify-between gap-3`}
      >
        <div>
          {/* <p className="text-xs font-semibold text-muted-foreground">
                مبدا · مقصد
              </p> */}
          <p className="mt-1 text-sm font-semibold text-foreground">
            {toPersianDigits(text.rangeTitle)}
          </p>
        </div>
        {showGregorianToggle && (
          <button
            data-picker-calendar-toggle="true"
            className="  rounded-lg border border-border bg-background px-2 py-1 text-xs font-semibold text-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              const nextCalendar =
                activeCalendar === "jalali" ? "gregorian" : "jalali";
              setActiveCalendar(nextCalendar);
              setVisibleMonth(
                asCalendar(
                  inlineNavigation ? visibleContextRef.current : tempStartDate ? dayjs(tempStartDate) : visibleMonth,
                  nextCalendar,
                ).startOf("month"),
              );
            }}
            type="button"
          >
            {toPersianDigits(
              activeCalendar === "jalali" ? text.gregorian : text.jalali,
            )}
          </button>
        )}
      </div>
      <div
        className={`${styles.monthNavigation} ${daySpacing === "compact" ? "mb-3" : daySpacing === "comfortable" ? "mb-5" : "mb-4"}`}
        dir="rtl"
      >
        <button
          aria-label="ماه قبل"
          data-navigation-side="previous"
          data-picker-nav="true"
          disabled={Boolean(showMonthYearSelectors) && monthOutsideBounds(shiftCalendarMonth(visibleMonth, activeCalendar, -1))}
          className="grid h-9 w-9 place-items-center rounded-full border border-border text-lg font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
          onClick={() =>
            navigateMonth(shiftCalendarMonth(visibleMonth, activeCalendar, -1))
          }
          type="button"
        >
          ‹
        </button>

        <div
          className={`grid min-w-0 text-center ${visibleMonthCount === 1 ? "" : "sm:grid-cols-2"} ${daySpacing === "compact" ? "gap-3" : daySpacing === "comfortable" ? "gap-7" : "gap-5"}`}
        >
          {months.map((month, monthIndex) => (
            <div
              className={`${styles.monthHeading} truncate text-base font-bold text-foreground ${
                monthIndex === 1 && visibleMonthCount === "auto" ? "hidden sm:block" : ""
              }`}
              key={`${activeCalendar}-title-${month.format("YYYY-MM")}-${monthIndex}`}
            >
              {inlineNavigation ? <button type="button" ref={node => { monthHeaderRefs.current[monthIndex] = node; }}
                data-picker-month-year-toggle="true" aria-expanded={panelIndex === monthIndex} aria-controls={`${controlId}-month-year`}
                onClick={() => setPanelIndex(current => current === monthIndex ? null : monthIndex)}
                className="rounded-md px-2 py-2 text-sm font-bold text-foreground hover:bg-muted">{monthTitle(month, activeCalendar)}</button>
                : showMonthYearSelectors === true ? <CalendarMonthYearPanel mode="native" visibleMonth={month} calendarType={activeCalendar}
                  {...navigationBounds} onNavigate={next => navigateMonth(next, monthIndex)} />
                : <h3>{monthTitle(month, activeCalendar)}</h3>}
            </div>
          ))}
        </div>

        <button
          aria-label="ماه بعد"
          data-navigation-side="next"
          data-picker-nav="true"
          disabled={Boolean(showMonthYearSelectors) && monthOutsideBounds(shiftCalendarMonth(visibleMonth, activeCalendar, 1))}
          className="grid h-9 w-9 place-items-center rounded-full border border-border text-lg font-semibold text-foreground hover:border-[var(--theme-primary-border)] hover:text-[var(--theme-primary-text)]"
          onClick={() =>
            navigateMonth(shiftCalendarMonth(visibleMonth, activeCalendar, 1))
          }
          type="button"
        >
          ›
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{months.slice(0, actualMonthCount).map(month => monthTitle(month, activeCalendar)).join("، ")}</p>
      {inlineNavigation && panelIndex !== null && months[panelIndex] ? <CalendarMonthYearPanel id={`${controlId}-month-year`}
        visibleMonth={months[panelIndex]} calendarType={activeCalendar} {...navigationBounds}
        onNavigate={next => navigateMonth(next, panelIndex)} onClose={closePanel} /> : <div
        data-visible-month-count={visibleMonthCount}
        className={`grid ${visibleMonthCount === 1 ? "" : "sm:grid-cols-2"} ${daySpacing === "compact" ? "gap-3" : daySpacing === "comfortable" ? "gap-7" : "gap-5"}`}
      >
        {months.map((month, monthIndex) => (
          <section
            role="grid" aria-label={monthTitle(month, activeCalendar)} aria-multiselectable="true"
            data-calendar-hidden={monthIndex >= actualMonthCount ? "true" : undefined} aria-hidden={monthIndex >= actualMonthCount || undefined}
            className={`min-w-0 ${monthIndex === 1 && visibleMonthCount === "auto" ? "hidden sm:block" : ""}`}
            key={`${activeCalendar}-${month.format("YYYY-MM")}-${monthIndex}`}
          >
            <div role="row" className={`${styles.weekColumns} text-center text-xs font-semibold text-muted-foreground`}>
              {weekdayLabels.map((weekday) => (
                <span role="columnheader" className="py-1" key={toPersianDigits(weekday)}>
                  {toPersianDigits(weekday)}
                </span>
              ))}
            </div>
            <div
              role="rowgroup"
              className={`${styles.weekColumns} ${daySpacing === "compact" ? "mt-0" : daySpacing === "comfortable" ? "mt-2 gap-y-1" : "mt-1"}`}
            >
              <CalendarRows columns={7}>
              {buildMonthDays(month, activeCalendar).map((date, index) => {
                if (!date)
                  return <span className="h-10" data-calendar-cell="true" key={`empty-${index}`} />;
                const iso = toIso(date);
                const disabled = isDateDisabled(iso, constraints) || (Boolean(showMonthYearSelectors) && monthOutsideBounds(month));
                const isRangeStart = tempStartDate === iso;
                const isRangeEnd = tempEndDate === iso;
                const inRange = isBetween(iso, tempStartDate, tempEndDate);
                const selected = isRangeStart || isRangeEnd;
                const today = iso === dayjs().format(isoFormat);
                const holiday = holidayByDate.get(iso);
                const dayText = toPersianDigits(
                  asCalendar(date, activeCalendar).format("D"),
                );
                const visualState = { selected, disabled, today, inRange };
                const fullDate = displayDateParts(iso, activeCalendar);
                const accessibleDate = [
                  fullDate.weekday, fullDate.date,
                  isRangeStart ? `${text.start} انتخاب‌شده` : "",
                  isRangeEnd ? `${text.end} انتخاب‌شده` : "",
                  inRange ? "در بازه انتخاب‌شده" : "",
                ].filter(Boolean).join("، ");
                return (
                  <div
                    data-calendar-selected={selected || inRange} data-calendar-disabled={disabled}
                    data-adjacent-endpoint={separateAdjacentEndpoints && selected ? (isRangeStart ? "start" : "end") : undefined}
                    className={`h-10 ${inRange || selected ? "bg-[var(--theme-primary-soft)]" : ""} ${isRangeStart ? "rounded-r-[4px]" : ""} ${isRangeEnd ? "rounded-l-[4px]" : ""}`}
                    data-calendar-cell="true"
                    key={iso}
                  >
                    <button
                      {...keyboard.dayProps(iso, monthIndex >= actualMonthCount)}
                      aria-current={today ? "date" : undefined}
                      aria-label={holidayAccessibleLabel(accessibleDate, holiday) ?? accessibleDate}
                      aria-pressed={selected || inRange}
                      className={`h-10 w-full rounded-[4px] text-sm font-semibold transition ${holidayDayStateClass(visualState, highlightHolidays ? holiday : undefined, "text-foreground hover:bg-[var(--theme-primary-soft)]")}`}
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
                      onBlur={holidayDetails.clearFocusedHoliday}
                      onClick={() => selectDay(date)}
                      onFocus={() => { keyboard.dayProps(iso).onFocus(); holidayDetails.focusHoliday(holiday); }}
                      onMouseEnter={() => holidayDetails.hoverHoliday(holiday)}
                      onMouseLeave={holidayDetails.clearHoveredHoliday}
                      type="button"
                    >
                      <HolidayCalendarDayContent
                        dayText={dayText}
                        holiday={highlightHolidays ? holiday : undefined}
                        state={visualState}
                      />
                    </button>
                  </div>
                );
              })}
              </CalendarRows>
            </div>
          </section>
        ))}
      </div>
      }
      {!manualInput && validationMessage && <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">{validationMessage}</p>}
      {showFooterActions && (
        <div
          className="mt-5 border-t border-border pt-3"
          data-picker-footer="true"
        >
          <div className="sm:hidden" data-mobile-holiday-details-row="true">
            {loadHolidayData && showOccasions && (
              <HolidayCalendarDetails titles={holidayDetails.titles} />
            )}
          </div>
          <div
            className="grid min-h-12 w-full min-w-0 grid-cols-[auto_1fr_auto] items-center gap-3 sm:grid-cols-[minmax(max-content,1fr)_minmax(220px,360px)_minmax(max-content,1fr)]"
            data-picker-footer-grid="true"
            dir="rtl"
          >
            <div
              className="col-start-1 flex flex-nowrap items-center gap-2 justify-self-start whitespace-nowrap"
              data-picker-action-group="true"
            >
              <button
                className="shrink-0 rounded-lg bg-[var(--theme-primary)] px-5 py-2 text-sm font-semibold text-primary-foreground hover:bg-[var(--theme-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={Boolean(draftError || selectionError || (manualInput && manual.dirty && manual.validation))}
                onClick={() => manualInput && manual.dirty ? manual.commit(true) : commit({ startDate: tempStartDate, endDate: tempEndDate })}
                type="button"
              >
                {toPersianDigits(confirmText)}
              </button>

              <button
                className="shrink-0 rounded-lg border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted"
                onClick={() => close()}
                type="button"
              >
                {toPersianDigits(cancelText)}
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
              {loadHolidayData && showOccasions && (
                <HolidayCalendarDetails titles={holidayDetails.titles} />
              )}
            </div>

            <button
              className="col-start-3 min-w-0 max-w-full justify-self-end whitespace-normal rounded-lg border border-border bg-background px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted hover:text-foreground"
              data-picker-today-action="true"
              disabled={Boolean(showMonthYearSelectors) && monthOutsideBounds(dayjs())}
              onClick={() => {
                visibleContextRef.current = dayjs();
                setVisibleMonth(
                  asCalendar(dayjs(), activeCalendar).startOf("month"),
                );
              }}
              type="button"
            >
              {toPersianDigits(text.today)}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="relative" ref={wrapperRef} dir="rtl">
      <div className={clearable ? styles.clearableControl : "contents"}>
      {combinedField && !manualInput ? (
        renderCombinedField()
      ) : (
        <div className={manualInput && combinedField ? styles.manualRange : "grid gap-3 sm:grid-cols-2"}>
          {renderDateButton(
            "startDate",
            text.start,
            value.startDate,
            placeholderStart,
          )}
          {renderDateButton("endDate", text.end, value.endDate, placeholderEnd)}
        </div>
      )}
      {clearable && (value.startDate || value.endDate) && <KoochButton
        type="button" variant="ghost" size="icon" className={styles.clearControl}
        aria-label="پاک کردن بازه"
        data-date-clear={controlId} onBlur={manualInput ? manual.blur : undefined}
        onClick={() => {
          const trigger = combinedTriggerRef.current ?? wrapperRef.current?.querySelector<HTMLButtonElement>("button");
          setTempStartDate(null);
          setTempEndDate(null);
          setSelectionError(null);
          setActiveField(null);
          setPanelIndex(null);
          holidayDetails.reset();
          if (manualInput) manual.reset([null, null]);
          onChange({ startDate: null, endDate: null });
          window.requestAnimationFrame(() => trigger?.focus());
        }}
      ><KoochIcon name="close" /></KoochButton>}
      </div>
      {manualInput && validationMessage && <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">{validationMessage}</p>}
      {popup.present && !openOnDialog && (portalTarget ? createPortal(pickerPanel, portalTarget) : pickerPanel)}
      {openOnDialog && (
        <KoochDialog
          initialFocusRef={keyboard.initialFocusRef}
          id={popupId}
          contentClassName={dialogContentClassName}
          footerClassName={dialogFooterClassName}
          bodyClassName={`px-4 py-4 sm:px-6 ${dialogBodyClassName}`}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              close(false, false);
            }
          }}
          open={isOpen}
          size="md"
          title={toPersianDigits(text.rangeTitle)}
        >
          {pickerPanel}
        </KoochDialog>
      )}
    </div>
  );
}

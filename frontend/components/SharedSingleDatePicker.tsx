"use client";

import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { handlePopoverEscape, useAnchoredPopover } from "@/lib/use-anchored-popover";
import {
  isDateDisabled,
  type CalendarNavigationOptions,
  type CalendarType, asCalendarDate as asCalendar, toCalendarIsoDate as toIso,
  formatCalendarDate as displayDate, getCalendarDateParts as displayDateParts,
  getCalendarMonthTitle as monthTitle, buildCalendarMonthDays as buildMonthDays,
  calendarWeekdayLabels as weekdayLabels, calendarIsoFormat as isoFormat,
  shiftCalendarMonth,
  isCalendarMonthOutsideBounds,
} from "@/lib/date-utils";
import dayjs, { Dayjs } from "dayjs";
import type { DatePickerAccessibilityProps } from "@/components/SharedDateRangePicker";
import { toPersianDigits } from "@/lib/persian-digits";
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
import { useManualDateEntry } from "@/hooks/useManualDateEntry";
import { useCalendarKeyboard } from "@/hooks/useCalendarKeyboard";
import { CalendarRows } from "@/components/CalendarRows";
import { useDatePickerPopup, type DatePickerPopupAnimation } from "@/hooks/useDatePickerPopup";
import { KoochInput } from "@/components/KoochFormControls";

export interface SharedSingleDateLabels {
  today?: string;
  gregorian?: string;
  jalali?: string;
  title?: string;
}

export interface SharedSingleDatePickerProps extends DatePickerAccessibilityProps, CalendarNavigationOptions {
  popupAnimation?: DatePickerPopupAnimation;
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
  /** Optional decorative trigger icon. */
  triggerIcon?: ReactNode;
  showCalendarIcon?: boolean;
  clearable?: boolean;
  manualInput?: boolean;
  loadHolidayData?: boolean;
  highlightHolidays?: boolean;
  showOccasions?: boolean;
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
  showTitle?: boolean;
  /** Extra classes for field button. */
  controlClassName?: string;
}

function PopupHost({ target, children }: { target: HTMLElement | null; children: ReactNode }) {
  return target
    ? createPortal(children, target)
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
  yearRange,
  triggerIcon,
  showCalendarIcon = false,
  clearable = false,
  manualInput = false,
  loadHolidayData = true,
  highlightHolidays = true,
  showOccasions = true,
  portal = false,
  popupAnimation = "none",
  labels,
  confirmText = "تایید",
  cancelText = "انصراف",
  showGregorianToggle = true,
  showTitle = true,
  controlClassName,
}: SharedSingleDatePickerProps) {
  const generatedId = useId();
  const controlId = id ?? `kooch-date-${generatedId}`;
  const popupId = `${controlId}-popup`;
  const errorId = `${controlId}-validation`;
  const text = {
    today: labels?.today ?? "برو به امروز",
    gregorian: labels?.gregorian ?? "تقویم میلادی",
    jalali: labels?.jalali ?? "تقویم شمسی",
    title: labels?.title ?? "انتخاب تاریخ",
  };
  const [activeCalendar, setActiveCalendar] =
    useState<CalendarType>(calendarType);
  const [open, setOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const monthHeaderRef = useRef<HTMLButtonElement>(null);
  const visibleContextRef = useRef(dayjs(value ?? undefined));
  const inlineNavigation = showMonthYearSelectors === "inline";
  const navigationBounds = { minDate, maxDate, yearRange: inlineNavigation ? yearRange ?? {} : yearRange };
  const [tempDate, setTempDate] = useState<string | null>(value);
  const [commitError, setCommitError] = useState<string | null>(null);
  const constraints = { disablePastDates, minDate, maxDate, disabledDates };
  const calendarValidationMessage = open ? commitError ?? (tempDate && isDateDisabled(tempDate, constraints)
    ? "تاریخ انتخاب‌شده با محدودیت‌های فعلی سازگار نیست؛ تاریخ دیگری انتخاب کنید." : null) : null;
  const [visibleMonth, setVisibleMonth] = useState(() =>
    asCalendar(dayjs(), calendarType).startOf("month"),
  );
  const holidayDetails = useHolidayCalendarDetails();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const manual = useManualDateEntry({ enabled: manualInput, values: [value], calendarType: activeCalendar, immediate: autoConfirmOnSelect,
    validate: dates => dates[0] && (isDateDisabled(dates[0], constraints) || (yearRange && isCalendarMonthOutsideBounds(dayjs(dates[0]), activeCalendar, { ...constraints, yearRange })))
      ? "تاریخ واردشده با محدودیت‌های مجاز سازگار نیست." : null,
    onDraft: dates => { setTempDate(dates[0]); setCommitError(null); },
    onCommit: (dates, restoreFocus) => commit(dates[0], restoreFocus),
    onConfirm: () => openPicker(), onEscape: () => close(false),
  });
  const validationMessage = manual.error ?? calendarValidationMessage;
  const popup = useDatePickerPopup(open, popupAnimation, popoverRef);
  const [position, , portalTarget, nativePopover] = useAnchoredPopover(popup.present, triggerRef, popoverRef, false, {
    interactive: open, untransformedMeasurements: popup.animated,
    portal, strategy: portal ? "fixed" : "absolute", gap: size === "compact" ? 8 : 12,
    maxHeight: size === "compact" ? viewportHeight => Math.min(viewportHeight * .72, 360) : undefined,
    onDismiss: reason => close(reason !== "outside", reason !== "outside"),
    onEscape: () => { if (panelOpen && inlineNavigation) { closePanel(); return true; } return false; },
  });
  function close(restoreFocus = true, discardManual = true) {
    if (manualInput && discardManual) manual.reset();
    setTempDate(value);
    setOpen(false);
    setPanelOpen(false);
    setCommitError(null);
    if (restoreFocus) window.requestAnimationFrame(() => { if (!popup.openRef.current) triggerRef.current?.focus(); });
  }
  function openPicker() {
    const openingDate = manualInput && manual.dirty ? manual.parsed[0] : value;
    visibleContextRef.current = openingDate ? dayjs(openingDate) : dayjs();
    setPanelOpen(false);
    setTempDate(openingDate);
    setCommitError(null);
    setVisibleMonth(asCalendar(visibleContextRef.current, activeCalendar).startOf("month"));
    setOpen(true);
  }
  function commit(date: string | null, restoreFocus = true) {
    if (date && isDateDisabled(date, constraints)) {
      setCommitError("تاریخ انتخاب‌شده با محدودیت‌های فعلی سازگار نیست؛ تاریخ دیگری انتخاب کنید.");
      return;
    }
    onChange(date);
    close(restoreFocus);
  }
  const buttonClass = `kooch-form-control ${
    controlClassName ??
    (size === "compact"
      ? "grid h-10 w-full min-w-0 max-w-full px-3 py-2 text-right text-sm transition"
      : "grid px-4 py-3 text-right transition")
  }`;
  const icon = triggerIcon ?? (showCalendarIcon ? <KoochIcon name="calendar" className="text-muted-foreground" /> : null);
  const popoverClass =
    size === "compact"
      ? "absolute right-0 top-full z-50 mt-2 max-h-[min(72vh,360px)] w-[300px] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover text-popover-foreground p-3 shadow-xl"
      : "absolute right-0 top-full z-50 mt-3 w-full min-w-[min(92vw,360px)] rounded-2xl border border-border bg-popover text-popover-foreground p-4 shadow-2xl sm:w-[360px]";
  const portalPopoverClass =
    size === "compact"
      ? "fixed z-[80] max-h-[min(72vh,360px)] w-[300px] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover text-popover-foreground p-3 shadow-xl"
      : "fixed z-[80] w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-popover text-popover-foreground p-4 shadow-2xl";
  const { holidayByDate } = useHolidayCalendarMonths({
    visibleMonth,
    calendarType: activeCalendar,
    enabled: open && loadHolidayData,
  });
  const calendarMonth = asCalendar(visibleMonth, activeCalendar).startOf("month");
  const monthOutsideBounds = (month: Dayjs) => isCalendarMonthOutsideBounds(month, activeCalendar, navigationBounds);
  function navigateMonth(month: Dayjs) {
    visibleContextRef.current = month;
    setVisibleMonth(month);
  }
  function closePanel(month = visibleMonth) { keyboard.focusMonth(month); setPanelOpen(false); }
  const keyboard = useCalendarKeyboard({ open, expanded: panelOpen && inlineNavigation, root: popoverRef,
    calendarType: activeCalendar, visibleMonth, monthCount: 1, preferredDate: tempDate,
    disabled: iso => isDateDisabled(iso, constraints) || (Boolean(yearRange) && isCalendarMonthOutsideBounds(dayjs(iso), activeCalendar, navigationBounds)),
    navigate: navigateMonth });

  useEffect(() => {
    setActiveCalendar(calendarType);
    if (inlineNavigation) setVisibleMonth(asCalendar(visibleContextRef.current, calendarType).startOf("month"));
  }, [calendarType, inlineNavigation]);
  useEffect(() => { setTempDate(value); setCommitError(null); }, [value]);
  useEffect(() => setPanelOpen(false), [showMonthYearSelectors]);
  useEffect(() => setCommitError(null), [disablePastDates, minDate, maxDate, disabledDates]);
  useEffect(
    () => holidayDetails.reset(),
    [activeCalendar, holidayDetails.reset, open, visibleMonth, loadHolidayData, showOccasions],
  );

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
              ? "text-xs font-semibold text-foreground"
              : "text-sm font-bold text-foreground"
          }
        >
          {label}
        </label>
      )}
      <div className={manualInput ? styles.integratedSingleField : clearable ? styles.clearableControl : "contents"} data-clearable={clearable || undefined}>
      <div className="contents">
      {manualInput && <KoochInput {...manual.inputProps(0)} id={controlId}
        aria-label={ariaLabel ?? (ariaLabelledBy ? undefined : label ?? placeholder)} aria-labelledby={ariaLabelledBy}
        aria-describedby={[ariaDescribedBy, validationMessage ? errorId : null].filter(Boolean).join(" ") || undefined}
        aria-invalid={Boolean(validationMessage) || ariaInvalid} aria-required={ariaRequired}
        required={ariaRequired === true || ariaRequired === "true"}
        className={`${styles.integratedInput} min-w-0 w-full ${controlClassName ?? ""}`} />}
      <button
        ref={triggerRef}
        id={manualInput ? `${controlId}-calendar` : controlId}
        aria-label={manualInput ? ariaLabel ?? label ?? placeholder : ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={[ariaDescribedBy, validationMessage ? errorId : null].filter(Boolean).join(" ") || undefined}
        aria-invalid={validationMessage ? true : ariaInvalid}
        aria-required={ariaRequired}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={popupId}
        className={manualInput ? styles.calendarTrigger : buttonClass}
        data-control-active={open ? "true" : undefined}
        onClick={() => {
          if (open && popupAnimation === "anchored") { close(); return; }
          openPicker();
        }}
        type="button"
      >
        {manualInput ? icon ?? <KoochIcon name="calendar" /> : icon ? <span className="flex min-w-0 items-center gap-2">
          {icon}<span className={`min-w-0 text-sm font-normal ${value ? "text-foreground" : "text-muted-foreground"}`}>{displayDate(value, activeCalendar, placeholder)}</span>
        </span> : <span className={`text-sm font-normal ${value ? "text-foreground" : "text-muted-foreground"}`}>
          {displayDate(value, activeCalendar, placeholder)}
        </span>}
      </button>
      </div>
      {clearable && (manualInput || value) && <KoochButton
        type="button" variant="ghost" size="icon" className={styles.clearControl}
        disabled={!value && !manual.dirty}
        aria-label="پاک کردن تاریخ"
        data-date-clear={controlId} onBlur={manualInput ? manual.blur : undefined}
        onClick={() => {
          setTempDate(null);
          setCommitError(null);
          setOpen(false);
          setPanelOpen(false);
          holidayDetails.reset();
          if (manualInput) manual.reset([null]);
          onChange(null);
          window.requestAnimationFrame(() => triggerRef.current?.focus());
        }}
      ><KoochIcon name="close" /></KoochButton>}
      </div>
      {manualInput && validationMessage && <p id={errorId} role="alert" className="text-sm text-destructive">{validationMessage}</p>}

      {popup.present && (
        <PopupHost target={portalTarget}>
        <div
          ref={popoverRef}
          inert={popup.exiting || undefined}
          aria-hidden={popup.exiting || undefined}
          data-popup-animation={popup.animated ? "anchored" : undefined}
          data-popup-state={open ? "open" : "closing"}
          data-popup-positioned={Boolean(position)}
          data-popup-placement={position?.placement}
          onClickCapture={event => { if (!open) { event.preventDefault(); event.stopPropagation(); } }}
          onKeyDownCapture={event => { if (!open) { event.preventDefault(); event.stopPropagation(); } }}
          onKeyDown={event => handlePopoverEscape(event, () => { if (panelOpen && inlineNavigation) closePanel(); else close(); })}
          id={popupId}
          role="dialog"
          aria-label={text.title}
          dir="rtl"
          popover={nativePopover ? "manual" : undefined}
          className={`${styles.calendar} ${portal ? portalPopoverClass : popoverClass}`}
          data-single-density={size}
          style={{ position: portal ? "fixed" : "absolute", inset: "auto", right: "auto", margin: 0,
            top: position?.top ?? 0, left: position?.left ?? 0, maxHeight: position?.maxHeight,
            minWidth: size === "default" && !portal ? "min(360px, calc(100vw - 2rem))" : 0,
            maxWidth: "calc(100vw - 2rem)", overflowY: "auto", overscrollBehavior: "contain", pointerEvents: open ? "auto" : "none",
            transformOrigin: popup.animated && position ? `${position.originX}px ${position.originY}px` : undefined,
            visibility: position ? "visible" : "hidden" }}
        >
          {(showTitle || showGregorianToggle) && <div
            data-picker-header-controls="true"
            className={`flex flex-wrap items-center justify-between ${
              size === "compact" ? "mb-3 gap-2" : "mb-4 gap-3"
            }`}
          >
            {showTitle && <p
              className={
                size === "compact"
                  ? "text-xs font-bold text-foreground"
                  : "text-sm font-bold text-foreground"
              }
            >
              {text.title}
            </p>}
            {showGregorianToggle && (
              <button
                data-picker-calendar-toggle="true"
                className={
                  size === "compact"
                    ? "rounded-md border border-border bg-background px-2 py-1.5 text-xs font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
                    : "rounded-lg border border-border bg-background px-3 py-2 text-sm font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
                }
                onClick={() => {
                  const nextCalendar =
                    activeCalendar === "jalali" ? "gregorian" : "jalali";
                  setActiveCalendar(nextCalendar);
                  setVisibleMonth(
                    asCalendar(
                      inlineNavigation ? visibleContextRef.current : tempDate ? dayjs(tempDate) : visibleMonth,
                      nextCalendar,
                    ).startOf("month"),
                  );
                }}
                type="button"
              >
                {activeCalendar === "jalali" ? text.gregorian : text.jalali}
              </button>
            )}
          </div>}
          <div
            className={`${styles.monthNavigation} ${
              size === "compact" ? "mb-3" : "mb-4"
            }`}
            dir="rtl"
          >
            <button
              aria-label="ماه قبل"
              data-navigation-side="previous"
              data-picker-nav="true"
              disabled={Boolean(showMonthYearSelectors) && monthOutsideBounds(calendarMonth.add(-1, "month"))}
              className={
                size === "compact"
                  ? "grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-base font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
                  : "grid h-9 w-9 place-items-center rounded-full border border-border bg-background text-lg font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
              }
              onClick={() =>
                navigateMonth(shiftCalendarMonth(visibleMonth, activeCalendar, -1))
              }
              type="button"
            >
              <span aria-hidden="true" dir="ltr">›</span>
            </button>
            <div data-picker-month-title="true" className={styles.monthHeading}>
            {showMonthYearSelectors === true ? <CalendarMonthYearPanel mode="native" visibleMonth={calendarMonth} calendarType={activeCalendar}
              {...navigationBounds} onNavigate={navigateMonth} /> : inlineNavigation ? <button type="button" ref={monthHeaderRef}
              data-picker-month-year-toggle="true" aria-expanded={panelOpen} aria-controls={`${controlId}-month-year`} onClick={() => setPanelOpen(current => !current)}
              className="rounded-md px-2 py-2 text-xs font-bold text-foreground hover:bg-muted">{monthTitle(visibleMonth, activeCalendar)}</button> : <h3
              className={
                size === "compact"
                  ? "text-center text-xs font-bold text-foreground"
                  : "text-center text-sm font-bold text-foreground"
              }
            >
              {monthTitle(visibleMonth, activeCalendar)}
            </h3>}
            </div>
            <button
              aria-label="ماه بعد"
              data-navigation-side="next"
              data-picker-nav="true"
              disabled={Boolean(showMonthYearSelectors) && monthOutsideBounds(calendarMonth.add(1, "month"))}
              className={
                size === "compact"
                  ? "grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-base font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
                  : "grid h-9 w-9 place-items-center rounded-full border border-border bg-background text-lg font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
              }
              onClick={() =>
                navigateMonth(shiftCalendarMonth(visibleMonth, activeCalendar, 1))
              }
              type="button"
            >
              <span aria-hidden="true" dir="ltr">‹</span>
            </button>
          </div>
          <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{monthTitle(calendarMonth, activeCalendar)}</p>
          {panelOpen && inlineNavigation ? <CalendarMonthYearPanel id={`${controlId}-month-year`} visibleMonth={calendarMonth}
            calendarType={activeCalendar} {...navigationBounds} onNavigate={navigateMonth} onClose={closePanel} /> : <div role="grid" aria-label={monthTitle(calendarMonth, activeCalendar)}><div
            role="row"
            className={`${styles.weekColumns} ${styles.weekdayRow} text-center font-bold text-muted-foreground ${
              size === "compact" ? "text-[11px]" : "text-xs"
            }`}
          >
            {weekdayLabels.map((weekday) => (
              <span role="columnheader" className="py-1" key={weekday}>
                {weekday}
              </span>
            ))}
          </div>
          <div role="rowgroup" className="mt-1 grid grid-cols-7">
            <CalendarRows columns={7}>
            {buildMonthDays(visibleMonth, activeCalendar).map((date, index) => {
              if (!date)
                return (
                  <span
                    className={size === "compact" ? "h-8" : "h-10"}
                    data-calendar-cell="true"
                    key={`empty-${index}`}
                  />
                );
              const iso = toIso(date);
              const disabled = isDateDisabled(iso, constraints) || (Boolean(showMonthYearSelectors) && monthOutsideBounds(visibleMonth));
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
                  {...keyboard.dayProps(iso)} data-calendar-selected={selected}
                  aria-label={holidayAccessibleLabel(accessibleDate, holiday) ?? accessibleDate}
                  aria-pressed={selected}
                  aria-current={today ? "date" : undefined}
                  className={`${
                    size === "compact" ? "h-8 text-xs" : "h-10 text-sm"
                  } rounded-[4px] font-bold transition ${holidayDayStateClass(
                    visualState,
                    highlightHolidays ? holiday : undefined,
                    "text-foreground hover:bg-[var(--theme-primary-soft)]",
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
                    if (manualInput) manual.stage([iso]);
                    setCommitError(null);
                    holidayDetails.selectHoliday(holiday);
                    if (autoConfirmOnSelect) {
                      commit(iso);
                    }
                  }}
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
              );
            })}
            </CalendarRows>
          </div>
          </div>}
          {!manualInput && validationMessage && <p id={errorId} role="alert" className="mt-2 text-sm text-destructive">{validationMessage}</p>}
          {!autoConfirmOnSelect && (
            <div
              className={
                size === "compact"
                  ? "mt-3 border-t border-border pt-2"
                  : "mt-5 border-t border-border pt-3"
              }
              data-picker-footer="true"
            >
            <div className="sm:hidden" data-mobile-holiday-details-row="true">
              {loadHolidayData && showOccasions && <HolidayCalendarDetails titles={holidayDetails.titles} />}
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
                      ? "shrink-0 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:bg-muted"
                      : "shrink-0 rounded-lg border border-border bg-background px-4 py-2 text-sm font-bold text-foreground hover:bg-muted"
                  }
                  onClick={() => close()}
                  type="button"
                >
                  {cancelText}
                </button>
                <button
                  disabled={Boolean((manualInput && manual.dirty && manual.validation) || (tempDate && isDateDisabled(tempDate, constraints)))}
                  className={
                    size === "compact"
                      ? "shrink-0 rounded-md bg-[var(--theme-primary)] px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-[var(--theme-primary-hover)]"
                      : "shrink-0 rounded-lg bg-[var(--theme-primary)] px-5 py-2 text-sm font-bold text-primary-foreground hover:bg-[var(--theme-primary-hover)]"
                  }
                  onClick={() => manualInput && manual.dirty ? manual.commit(true) : commit(tempDate)}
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
                {loadHolidayData && showOccasions && <HolidayCalendarDetails titles={holidayDetails.titles} />}
              </div>
              <button
                className={
                  size === "compact"
                    ? "col-start-3 min-w-0 max-w-full justify-self-end whitespace-normal rounded-md border border-border bg-background px-3 py-1.5 text-xs font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
                    : "col-start-3 min-w-0 max-w-full justify-self-end whitespace-normal rounded-lg border border-border bg-background px-4 py-2 text-sm font-bold text-foreground hover:border-[var(--theme-primary-border)] hover:bg-muted hover:text-[var(--theme-primary-text)]"
                }
                data-picker-today-action="true"
                disabled={isDateDisabled(toIso(dayjs()), constraints) || (Boolean(showMonthYearSelectors) && monthOutsideBounds(dayjs()))}
                onClick={() => {
                  const today = dayjs();
                  visibleContextRef.current = today;
                  setVisibleMonth(
                    asCalendar(today, activeCalendar).startOf("month"),
                  );
                  setTempDate(toIso(today));
                  if (manualInput) manual.stage([toIso(today)]);
                  setCommitError(null);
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

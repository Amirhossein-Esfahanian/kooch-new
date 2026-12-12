import { KoochSvgIcon } from "@/components/KoochSvgIcon";

/** Shared creation/editing preset; birth-date bounds use Tehran's calendar day. */
export function guestBirthDateOptions() {
  return {
    mode: "single" as const,
    label: null,
    placeholder: "انتخاب تاریخ تولد",
    portal: "dialog" as const,
    autoConfirmOnSelect: true,
    showMonthYearSelectors: "inline" as const,
    yearRange: { past: 90, future: 0 },
    maxDate: new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date()),
    manualInput: true,
    clearable: true,
    loadHolidayData: false,
    highlightHolidays: false,
    showOccasions: false,
    triggerIcon: <KoochSvgIcon src="/svgs/calendar-2.svg" className="text-muted-foreground" />,
    controlClassName: "h-10 w-full px-3 py-2 text-start text-sm",
  };
}

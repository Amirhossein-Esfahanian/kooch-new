/** Presentation-only preset. Bounds and query semantics remain with each filter. */
export const dateFilterOptions = {
  showMonthYearSelectors: "inline",
  manualInput: true,
  clearable: true,
  showCalendarIcon: true,
  loadHolidayData: false,
  highlightHolidays: false,
  showOccasions: false,
  autoConfirmOnSelect: true,
} as const;

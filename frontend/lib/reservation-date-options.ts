/** Stay selection only; constraints, holiday presentation and commit mode belong to callers. */
export const reservationDateOptions = {
  showMonthYearSelectors: false,
  manualInput: false,
  clearable: false,
  independentEndpoints: true,
  allowSameDay: false,
  minRangeLength: 1,
  rangeDurationMode: "exclusive",
  validateInteriorDates: false,
  visibleMonthCount: "auto",
} as const;

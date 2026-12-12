import { dateFilterOptions } from "./date-filter-options";

export const financialDateOptions = {
  ...dateFilterOptions,
  clearable: false,
  portal: "dialog",
} as const;

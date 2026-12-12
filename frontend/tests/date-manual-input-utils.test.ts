import { expect, it } from "vitest";
import { formatCalendarInput, maskCalendarInput, parseCalendarInput } from "@/lib/date-utils";

it.each([
  ["gregorian", "2024/02/29", "2024-02-29"],
  ["gregorian", "۲۰۲۴/۰۲/۲۹", "2024-02-29"],
  ["gregorian", "٢٠٢٤/٠٢/٢٩", "2024-02-29"],
  ["jalali", "1399/12/30", "2021-03-20"],
  ["jalali", "۱۴۰۰/۰۱/۰۱", "2021-03-21"],
  ["jalali", "١٤٠٠/٠١/٠١", "2021-03-21"],
] as const)("strictly parses %s %s and round trips ISO", (calendar, input, iso) => {
  expect(parseCalendarInput(input, calendar)).toBe(iso);
  expect(parseCalendarInput(formatCalendarInput(iso, calendar), calendar)).toBe(iso);
});

it.each([
  ["gregorian", "2023/02/29"], ["gregorian", "1900/02/29"], ["gregorian", "2024/04/31"],
  ["jalali", "1400/12/30"], ["jalali", "1400/07/31"], ["jalali", "1400/13/01"],
  ["gregorian", "2024/00/10"], ["gregorian", "0000/01/01"], ["jalali", "1400/01/00"],
  ["gregorian", "2024/2/29"], ["gregorian", "2024/02/"], ["gregorian", "2024/02/291"],
] as const)("rejects impossible or incomplete %s date %s without rolling", (calendar, input) => {
  expect(parseCalendarInput(input, calendar)).toBeNull();
});

it("inserts separators, normalizes digits, and maps the caret without truncating excess input", () => {
  expect(maskCalendarInput("١٤۰۰0101", 8)).toEqual({ text: "۱۴۰۰/۰۱/۰۱", caret: 10 });
  expect(maskCalendarInput("1400", 4)).toEqual({ text: "۱۴۰۰/", caret: 5 });
  expect(maskCalendarInput("1400", 4, "۱۴۰۰/")).toEqual({ text: "۱۴۰۰", caret: 4 });
  expect(maskCalendarInput("1400/02/01", 7, "۱۴۰۰/۰۱/۰۱")).toEqual({ text: "۱۴۰۰/۰۲/۰۱", caret: 8 });
  expect(parseCalendarInput(maskCalendarInput("202402299", 9).text, "gregorian")).toBeNull();
});

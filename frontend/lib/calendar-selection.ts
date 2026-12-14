import { addLocalDays, formatLocalIsoDate, parseLocalIsoDate } from "@/lib/date-utils";

type CalendarRow = { id: string | number };
type CalendarDay = { date: string };
type CalendarRange = { id: string; roomTypeId: string | number; startDate: string; endDate: string };

/** Selection eligibility only: capacity and availability remain server-owned. */
export function calendarSelectionDomain(rows: readonly CalendarRow[], days: readonly CalendarDay[],
  disabledDate?: (date: string) => boolean, readonly = false) {
  return {
    roomIds: new Set(rows.map(row => String(row.id))),
    dates: new Set(days.filter(day => !readonly && !disabledDate?.(day.date)).map(day => day.date)),
  };
}
type SelectionDomain = ReturnType<typeof calendarSelectionDomain>;

export function pruneCalendarKeys(selection: Set<string>, domain: SelectionDomain) {
  const valid = new Set([...selection].filter(key => {
    const separator = key.indexOf("|");
    return domain.roomIds.has(key.slice(0, separator)) && domain.dates.has(key.slice(separator + 1));
  }));
  return valid.size === selection.size ? selection : valid;
}

/** Retain group provenance; invalid interior dates split, never merge, existing groups. */
export function pruneCalendarRanges<T extends CalendarRange>(ranges: T[], days: readonly CalendarDay[], domain: SelectionDomain): T[] {
  let changed = false;
  const valid = ranges.flatMap(range => {
    if (!domain.roomIds.has(String(range.roomTypeId))) { changed = true; return []; }
    const runs: string[][] = [];
    let run: string[] | null = null;
    for (const day of days) {
      if (day.date < range.startDate || day.date > range.endDate || !domain.dates.has(day.date)) {
        run = null;
      } else {
        if (run && formatLocalIsoDate(addLocalDays(parseLocalIsoDate(run[run.length - 1]), 1)) !== day.date) run = null;
        if (!run) { run = []; runs.push(run); }
        run.push(day.date);
      }
    }
    if (runs.length === 1 && runs[0][0] === range.startDate && runs[0].at(-1) === range.endDate) return [range];
    changed = true;
    return runs.map((dates, index) => ({ ...range,
      id: index === 0 ? range.id : `${range.id}/split/${dates[0]}`,
      startDate: dates[0], endDate: dates[dates.length - 1],
    }));
  });
  return changed ? valid : ranges;
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochButton } from "@/components/KoochButton";
import { addLocalDays, formatCalendarDate, formatLocalIsoDate, parseLocalIsoDate } from "@/lib/date-utils";
import { formatDate } from "@/lib/account-reservations";
import { formatLocalizedAmount } from "@/lib/localized-amount";
import type { CalendarHistoryScope } from "@/lib/calendar-operation-history";
import { getInventoryOperationDetails, getPricingOperationDetails, type CalendarOperationDetails, type HistoricalInventoryValue, type InventoryOperationCellDetails, type PricingOperationCellDetails } from "@/lib/owner-api";

const number = (value: number | null) => value == null ? "ثبت نشده" : formatLocalizedAmount(value, { preserveDecimals: true });
const operationLabels: Record<string, string> = { InventoryUpdate: "تغییر موجودی", BulkUpdate: "تغییر گروهی نرخ", Copy: "کپی نرخ" };

const inventoryFields = [
  ["remainingCapacity", "ظرفیت قابل فروش"], ["status", "وضعیت"],
  ["isClosed", "فروش بسته"], ["minNightsOverride", "حداقل شب"],
  ["price", "قیمت"], ["originalPrice", "قیمت اولیه"],
] as const;

type Cell = InventoryOperationCellDetails | PricingOperationCellDetails;
type Change = { label: string; before: string; after: string };

function roomName(cell: Cell) {
  return cell.historicalRoomName ?? cell.currentRoomName ?? "نام ثبت نشده";
}

function changesForCell(cell: Cell): Change[] {
  if ("guestType" in cell) {
    return cell.before.recordExists !== cell.after.recordExists || cell.before.basePrice !== cell.after.basePrice
      ? [{ label: "قیمت تاریخی", before: cell.before.recordExists ? number(cell.before.basePrice) : "رکورد وجود نداشت",
        after: cell.after.recordExists ? number(cell.after.basePrice) : "رکورد وجود نداشت" }] : [];
  }
  const fields: Array<readonly [Exclude<keyof HistoricalInventoryValue, "recordExists">, string]> = [...inventoryFields];
  if (cell.before.remainingCapacity === cell.after.remainingCapacity && cell.before.configuredCapacity !== cell.after.configuredCapacity)
    fields.push(["configuredCapacity", "ظرفیت روز"]);
  const value = (record: HistoricalInventoryValue, key: typeof fields[number][0]) => {
    if (!record.recordExists) return "رکورد وجود نداشت";
    const raw = record[key];
    if (raw == null) return "ثبت نشده";
    if (typeof raw === "boolean") return raw ? "بله" : "خیر";
    if (typeof raw === "string") return { Available: "موجود", OnRequest: "نیازمند استعلام", Unavailable: "ناموجود" }[raw];
    return number(raw);
  };
  const changes = fields.filter(([key]) => cell.before[key] !== cell.after[key])
    .map(([key, label]) => ({ label, before: value(cell.before, key), after: value(cell.after, key) }));
  if (!changes.length && cell.before.recordExists !== cell.after.recordExists)
    changes.push({ label: "موجودی روز", before: cell.before.recordExists ? "رکورد موجود است" : "رکورد وجود نداشت",
      after: cell.after.recordExists ? "رکورد موجود است" : "رکورد وجود نداشت" });
  return changes;
}

function dateRanges(dates: string[]) {
  const sorted = [...new Set(dates)].sort();
  const ranges: { start: string; end: string }[] = [];
  for (const date of sorted) {
    const last = ranges.at(-1);
    if (last && formatLocalIsoDate(addLocalDays(parseLocalIsoDate(last.end), 1)) === date) last.end = date;
    else ranges.push({ start: date, end: date });
  }
  return ranges.map(({ start, end }) => start === end
    ? formatCalendarDate(start, "jalali", "ثبت نشده")
    : `${formatCalendarDate(start, "jalali", "ثبت نشده")} تا ${formatCalendarDate(end, "jalali", "ثبت نشده")}`).join("، ");
}

function summarize(cells: Cell[]) {
  const groups = new Map<string, { changes: Change[]; guestType: string | null; rooms: Map<number, { name: string; dates: string[] }> }>();
  const changed = cells.filter(cell => changesForCell(cell).length > 0);
  for (const cell of changed) {
    const changes = changesForCell(cell);
    const guestType = "guestType" in cell ? cell.guestType : null;
    const key = JSON.stringify([guestType, changes]);
    let group = groups.get(key);
    if (!group) { group = { changes, guestType, rooms: new Map() }; groups.set(key, group); }
    const room = group.rooms.get(cell.roomTypeId);
    if (room) room.dates.push(cell.date);
    else group.rooms.set(cell.roomTypeId, { name: roomName(cell), dates: [cell.date] });
  }
  return {
    groups: [...groups.values()], names: [...new Set(changed.map(roomName))].join("، "),
    hasCurrentNames: changed.some(cell => cell.historicalRoomName == null && cell.currentRoomName != null),
    dates: dateRanges(changed.map(cell => cell.date)),
    count: new Set(changed.map(cell => `${cell.roomTypeId}:${cell.date}`)).size,
  };
}

// Mounted with a scope/operation key by the caller; requests cannot survive a scope change.
export function CalendarOperationDetailsDialog({ scope, operationId, onClose }: {
  scope: CalendarHistoryScope; operationId: string; onClose: () => void;
}) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<CalendarOperationDetails<Cell> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { propertyId, calendarType } = scope;
  const guestType = scope.calendarType === "pricing" ? scope.guestType : null;
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true); setError(null);
    async function load() {
      try {
        const getPage = async (page: number): Promise<CalendarOperationDetails<Cell>> => {
          const value = calendarType === "inventory"
            ? await getInventoryOperationDetails(propertyId, operationId, page, controller.signal)
            : await getPricingOperationDetails(propertyId, operationId, page, controller.signal);
          if (value.propertyId !== propertyId || value.operationId !== operationId || value.page !== page)
            throw new Error("پاسخ جزئیات با عملیات انتخاب‌شده مطابقت ندارد.");
          if (calendarType === "pricing" && value.items.some(cell => !("guestType" in cell) || cell.guestType !== guestType))
            throw new Error("نوع مهمان جزئیات با تقویم انتخاب‌شده مطابقت ندارد.");
          return value;
        };
        const first = await getPage(1);
        if (!active) return;
        if (!first.detailsAvailable) { setResult(first); return; }
        if (!Number.isSafeInteger(first.totalCount) || first.totalCount < 0 || !Number.isInteger(first.pageSize) || first.pageSize < 1 || first.pageSize > 100)
          throw new Error("اطلاعات صفحه‌بندی جزئیات معتبر نیست.");
        const items = [...first.items];
        const pages = Math.ceil(first.totalCount / first.pageSize);
        for (let page = 2; page <= pages; page++) {
          const next = await getPage(page);
          if (!active) return;
          if (!next.detailsAvailable || next.totalCount !== first.totalCount || next.pageSize !== first.pageSize ||
              next.occurredAtUtc !== first.occurredAtUtc || next.operationType !== first.operationType)
            throw new Error("جزئیات کامل عملیات دریافت نشد؛ دوباره تلاش کنید.");
          items.push(...next.items);
        }
        const identities = new Set(items.map(cell => `${cell.roomTypeId}:${cell.date}:${"guestType" in cell ? cell.guestType : "inventory"}`));
        if (items.length !== first.totalCount || identities.size !== first.totalCount)
          throw new Error("جزئیات کامل عملیات دریافت نشد؛ دوباره تلاش کنید.");
        setResult({ ...first, items });
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "دریافت جزئیات ممکن نشد.");
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; controller.abort(); };
  }, [propertyId, calendarType, guestType, operationId, retry]);
  const data = !loading && !error ? result : null;
  const summary = useMemo(() => summarize(data?.detailsAvailable ? data.items : []), [data]);

  return <KoochDialog open onOpenChange={open => { if (!open) onClose(); }} title={calendarType === "inventory" ? "جزئیات تغییر ظرفیت" : "جزئیات تغییر قیمت"}
    size="sm" className="!max-w-[25rem]" bodyClassName="max-h-[65vh] !px-4 !py-3" footerClassName="!px-4 !py-2" dir="rtl"
    footer={<KoochButton size="sm" variant="outline" onClick={onClose}>بستن</KoochButton>}>
    {loading && <p role="status">در حال دریافت جزئیات...</p>}
    {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p>
      <KoochButton size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</KoochButton></div>}
    {data && <div className="space-y-3 break-words">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">زمان ثبت</dt><dd><time dateTime={data.occurredAtUtc}>
          <span className="block">{formatDate(data.occurredAtUtc)}</span>
          <span className="block">{new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(data.occurredAtUtc))}</span>
        </time></dd></div>
        <div className="min-w-0"><dt className="text-xs text-muted-foreground">نوع عملیات</dt><dd>{data.operationType ? operationLabels[data.operationType] ?? "عملیات تقویم" : "ثبت نشده"}</dd></div>
        {data.detailsAvailable && <>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">نام اتاق‌ها</dt><dd>{summary.names || "اتاقی تغییر نکرده است"}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">تاریخ‌های تغییر</dt><dd>{summary.dates || "تاریخی ثبت نشده"}</dd></div>
        </>}
      </dl>
      {data.detailsAvailable && summary.hasCurrentNames && <p className="text-xs leading-5 text-muted-foreground">برای اتاق‌های فاقد نام تاریخی، نام فعلی نمایش داده شده است.</p>}
      {!data.detailsAvailable ? <p role="status" className="text-sm text-muted-foreground">{data.unavailableReason ?? "جزئیات تاریخی این عملیات در دسترس نیست."}</p> : <>
        <section aria-label="خلاصه تغییرات" className="divide-y divide-border border-t border-border">
          {summary.groups.map((group, index) => {
            const rooms = [...group.rooms.values()];
            const dates = JSON.stringify([...new Set(rooms[0]?.dates)].sort());
            const showAssociations = summary.groups.length > 1 || rooms.some(room => JSON.stringify([...new Set(room.dates)].sort()) !== dates);
            return <section key={index} aria-label={`گروه تغییر ${number(index + 1)}`} className="space-y-2 py-2 text-sm">
            {group.guestType && <p className="text-xs text-muted-foreground">نوع مهمان: {group.guestType === "Iranian" ? "ایرانی" : "خارجی"}</p>}
            <dl className="space-y-2">{group.changes.map(change => <div key={change.label}>
              <dt className="text-center text-xs text-muted-foreground">{change.label}</dt>
              <dd dir="rtl" className="mx-auto grid max-w-xs grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 text-center">
                <span className="min-w-0"><span className="block text-xs text-muted-foreground">قبل</span><span className="block text-lg font-medium leading-6 text-muted-foreground">{change.before}</span></span>
                <span aria-hidden="true" className="relative h-px w-5 shrink-0 bg-current text-muted-foreground before:absolute before:left-0 before:top-1/2 before:h-1.5 before:w-1.5 before:-translate-y-1/2 before:rotate-45 before:border-b before:border-l before:border-current" />
                <span className="min-w-0"><span className="block text-xs text-muted-foreground">بعد</span><span className="block text-lg font-semibold leading-6 text-foreground">{change.after}</span></span>
              </dd>
            </div>)}</dl>
            {showAssociations && <ul className="space-y-1 text-xs">{[...group.rooms].map(([id, room]) => <li key={id}>
              <span className="font-medium">{room.name}</span><span className="text-muted-foreground">: {dateRanges(room.dates)}</span>
            </li>)}</ul>}
          </section>; })}
          {!summary.groups.length && <p role="status" className="py-3 text-sm text-muted-foreground">تغییری برای نمایش وجود ندارد.</p>}
        </section>
        <p className="text-center text-xs text-muted-foreground"><span>اتاق/روز تغییرکرده: </span><span className="font-medium text-foreground">{number(summary.count)}</span></p>
      </>}
    </div>}
  </KoochDialog>;
}

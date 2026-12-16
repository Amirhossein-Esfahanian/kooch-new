"use client";

import { useEffect, useState } from "react";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochButton } from "@/components/KoochButton";
import { KoochTable, KoochTableBody, KoochTableCell, KoochTableHead, KoochTableHeader, KoochTableRow } from "@/components/KoochTable";
import { formatCalendarDate } from "@/lib/date-utils";
import { formatDate } from "@/lib/account-reservations";
import { formatLocalizedAmount } from "@/lib/localized-amount";
import type { CalendarHistoryScope } from "@/lib/calendar-operation-history";
import { getInventoryOperationDetails, getPricingOperationDetails, type CalendarOperationDetails, type HistoricalInventoryValue, type InventoryOperationCellDetails, type PricingOperationCellDetails } from "@/lib/owner-api";

const number = (value: number | null) => value == null ? "ثبت نشده" : formatLocalizedAmount(value, { preserveDecimals: true });
const operationLabels: Record<string, string> = { InventoryUpdate: "تغییر موجودی", BulkUpdate: "تغییر گروهی نرخ", Copy: "کپی نرخ" };

const inventoryFields = [
  ["remainingCapacity", "باقی‌مانده تاریخی"], ["status", "وضعیت"],
  ["isClosed", "فروش بسته"], ["minNightsOverride", "حداقل شب"],
  ["price", "قیمت"], ["originalPrice", "قیمت اولیه"],
] as const;

function changedInventoryFields(before: HistoricalInventoryValue, after: HistoricalInventoryValue) {
  const fields: ReadonlyArray<readonly [keyof HistoricalInventoryValue, string]> = inventoryFields;
  const changed = fields.filter(([key]) => before[key] !== after[key]);
  // Configured capacity is only useful here when it is the sole capacity change.
  if (before.remainingCapacity === after.remainingCapacity && before.configuredCapacity !== after.configuredCapacity)
    return [...changed, ["configuredCapacity", "ظرفیت روز"] as const];
  return changed;
}

function InventoryValue({ value, other }: { value: HistoricalInventoryValue; other: HistoricalInventoryValue }) {
  if (!value.recordExists) return <span>رکورد وجود نداشت</span>;
  const statuses = { Available: "موجود", OnRequest: "نیازمند استعلام", Unavailable: "ناموجود" };
  const fields = changedInventoryFields(value, other);
  return <div className="space-y-1 text-xs">
    {fields.map(([key, label]) => <div key={key}>{label}: {key === "status"
      ? value.status == null ? "ثبت نشده" : statuses[value.status]
      : key === "isClosed" ? value.isClosed == null ? "ثبت نشده" : value.isClosed ? "بله" : "خیر"
      : number(value[key] as number | null)}</div>)}
    {!fields.length && <span>رکورد موجود است</span>}
  </div>;
}

function roomName(cell: InventoryOperationCellDetails | PricingOperationCellDetails) {
  return cell.historicalRoomName ?? (cell.currentRoomName ? `${cell.currentRoomName} (نام فعلی)` : "نام ثبت نشده");
}

function cellChanged(cell: InventoryOperationCellDetails | PricingOperationCellDetails) {
  if (cell.before.recordExists !== cell.after.recordExists) return true;
  return "basePrice" in cell.before && "basePrice" in cell.after
    ? cell.before.basePrice !== cell.after.basePrice
    : "remainingCapacity" in cell.before && "remainingCapacity" in cell.after && changedInventoryFields(cell.before, cell.after).length > 0;
}

type Result = { kind: "inventory"; data: CalendarOperationDetails<InventoryOperationCellDetails> }
  | { kind: "pricing"; data: CalendarOperationDetails<PricingOperationCellDetails> };

// Mounted with a scope/operation key by the caller; requests cannot survive a scope change.
export function CalendarOperationDetailsDialog({ scope, operationId, onClose }: {
  scope: CalendarHistoryScope; operationId: string; onClose: () => void;
}) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ page: number; value: Result } | null>(null);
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
        const value: Result = calendarType === "inventory"
          ? { kind: "inventory", data: await getInventoryOperationDetails(propertyId, operationId, page, controller.signal) }
          : { kind: "pricing", data: await getPricingOperationDetails(propertyId, operationId, page, controller.signal) };
        if (!active) return;
        if (value.data.propertyId !== propertyId || value.data.operationId !== operationId || value.data.page !== page)
          throw new Error("پاسخ جزئیات با عملیات انتخاب‌شده مطابقت ندارد.");
        if (value.kind === "pricing" && value.data.items.some(cell => cell.guestType !== guestType))
          throw new Error("نوع مهمان جزئیات با تقویم انتخاب‌شده مطابقت ندارد.");
        setResult({ page, value });
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "دریافت جزئیات ممکن نشد.");
      } finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; controller.abort(); };
  }, [propertyId, calendarType, guestType, operationId, page, retry]);
  const current = !loading && !error && result?.page === page ? result.value : null;
  const data = current?.data;
  const pageCount = data ? Math.max(1, Math.ceil(data.totalCount / data.pageSize)) : 1;
  const cells = current?.data.items.filter(cellChanged) ?? [];
  const completeNames = data?.detailsAvailable && pageCount === 1 && data.items.length === data.totalCount;
  const names = completeNames ? [...new Set(cells.map(roomName))].join("، ") : null;

  return <KoochDialog open onOpenChange={open => { if (!open) onClose(); }} title="جزئیات تغییر تقویم" size="lg" dir="rtl"
    footer={<KoochButton variant="outline" onClick={onClose}>بستن</KoochButton>}>
    {loading && <p role="status">در حال دریافت جزئیات...</p>}
    {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p>
      <KoochButton size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</KoochButton></div>}
    {data && <div className="space-y-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div><dt className="text-muted-foreground">زمان ثبت</dt><dd><time dateTime={data.occurredAtUtc}>
          <span className="block">{formatDate(data.occurredAtUtc)}</span>
          <span className="block">{new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(data.occurredAtUtc))}</span>
        </time></dd></div>
        <div><dt className="text-muted-foreground">نوع عملیات</dt><dd>{data.operationType ? operationLabels[data.operationType] ?? "عملیات تقویم" : "ثبت نشده"}</dd></div>
        <div className="min-w-0 flex-1 basis-40"><dt className="text-muted-foreground">نام اتاق‌ها</dt>
          <dd className="break-words">{names || (completeNames ? "اتاقی ثبت نشده" : "فهرست کامل نام اتاق‌ها در پاسخ موجود نیست.")}</dd></div>
      </dl>
      {!data.detailsAvailable ? <p role="status" className="text-sm text-muted-foreground">{data.unavailableReason ?? "جزئیات تاریخی این عملیات در دسترس نیست."}</p> : <>
        <KoochTable aria-label="مقادیر تاریخی تغییر تقویم" className="!min-w-0 table-fixed break-words [&_th]:whitespace-normal [&_th]:px-2 [&_th]:py-2 [&_td]:px-2 [&_td]:py-2">
          <KoochTableHeader><KoochTableRow>
            <KoochTableHead>اتاق</KoochTableHead><KoochTableHead>تاریخ</KoochTableHead>
            {current.kind === "pricing" && <KoochTableHead>نوع مهمان</KoochTableHead>}
            <KoochTableHead>قبل</KoochTableHead><KoochTableHead>بعد</KoochTableHead>
          </KoochTableRow></KoochTableHeader>
          <KoochTableBody>{cells.map(cell => <KoochTableRow key={`${cell.roomTypeId}:${cell.date}:${"guestType" in cell ? cell.guestType : "inventory"}`}>
            <KoochTableCell>{roomName(cell)}</KoochTableCell>
            <KoochTableCell><time dateTime={cell.date}>{formatCalendarDate(cell.date, "jalali", "ثبت نشده")}</time></KoochTableCell>
            {"guestType" in cell && <KoochTableCell>{cell.guestType === "Iranian" ? "ایرانی" : "خارجی"}</KoochTableCell>}
            <KoochTableCell>{"basePrice" in cell.before ? cell.before.recordExists ? number(cell.before.basePrice) : "رکورد وجود نداشت" : <InventoryValue value={cell.before} other={cell.after as HistoricalInventoryValue} />}</KoochTableCell>
            <KoochTableCell>{"basePrice" in cell.after ? cell.after.recordExists ? number(cell.after.basePrice) : "رکورد وجود نداشت" : <InventoryValue value={cell.after} other={cell.before as HistoricalInventoryValue} />}</KoochTableCell>
          </KoochTableRow>)}</KoochTableBody>
        </KoochTable>
        {cells.length === 0 && <p role="status">تغییری برای نمایش در این صفحه وجود ندارد.</p>}
        {pageCount > 1 && <nav aria-label="صفحه‌بندی جزئیات" className="flex items-center justify-between gap-2 text-sm">
          <KoochButton size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>صفحه قبل</KoochButton>
          <span>صفحه {number(page)} از {number(pageCount)} · {number(data.totalCount)} سلول</span>
          <KoochButton size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(value => value + 1)}>صفحه بعد</KoochButton>
        </nav>}
      </>}
    </div>}
  </KoochDialog>;
}

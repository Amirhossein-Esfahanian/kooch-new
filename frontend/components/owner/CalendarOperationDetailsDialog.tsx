"use client";

import { useEffect, useState } from "react";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochButton } from "@/components/KoochButton";
import { KoochTable, KoochTableBody, KoochTableCell, KoochTableHead, KoochTableHeader, KoochTableRow } from "@/components/KoochTable";
import { formatCalendarDate } from "@/lib/date-utils";
import { formatDateTime } from "@/lib/account-reservations";
import { formatLocalizedAmount } from "@/lib/localized-amount";
import type { CalendarHistoryScope } from "@/lib/calendar-operation-history";
import { getInventoryOperationDetails, getPricingOperationDetails, type CalendarOperationDetails, type HistoricalInventoryValue, type InventoryOperationCellDetails, type PricingOperationCellDetails } from "@/lib/owner-api";

const number = (value: number | null) => value == null ? "ثبت نشده" : formatLocalizedAmount(value, { preserveDecimals: true });
const operationLabels: Record<string, string> = { InventoryUpdate: "تغییر موجودی", BulkUpdate: "تغییر گروهی نرخ", Copy: "کپی نرخ" };

function InventoryValue({ value }: { value: HistoricalInventoryValue }) {
  if (!value.recordExists) return <span>رکورد وجود نداشت</span>;
  const statuses = { Available: "موجود", OnRequest: "نیازمند استعلام", Unavailable: "ناموجود" };
  return <div className="space-y-1 text-xs">
    <div>ظرفیت تنظیم‌شده: {number(value.configuredCapacity)}</div>
    <div>باقی‌مانده تاریخی: {number(value.remainingCapacity)}</div>
    <div>وضعیت: {value.status == null ? "ثبت نشده" : statuses[value.status]}</div>
    <div>فروش بسته: {value.isClosed == null ? "ثبت نشده" : value.isClosed ? "بله" : "خیر"}</div>
    <div>حداقل شب: {number(value.minNightsOverride)}</div>
    <div>قیمت: {number(value.price)}</div>
    <div>قیمت اولیه: {number(value.originalPrice)}</div>
  </div>;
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

  return <KoochDialog open onOpenChange={open => { if (!open) onClose(); }} title="جزئیات تغییر تقویم" size="lg" dir="rtl"
    footer={<KoochButton variant="outline" onClick={onClose}>بستن</KoochButton>}>
    {loading && <p role="status">در حال دریافت جزئیات...</p>}
    {error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{error}</p>
      <KoochButton size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</KoochButton></div>}
    {data && <div className="space-y-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div><dt className="text-muted-foreground">زمان ثبت در سرور</dt><dd><time dateTime={data.occurredAtUtc}>{formatDateTime(data.occurredAtUtc)}</time></dd></div>
        <div><dt className="text-muted-foreground">نوع عملیات</dt><dd>{data.operationType ? operationLabels[data.operationType] ?? "عملیات تقویم" : "ثبت نشده"}</dd></div>
      </dl>
      {!data.detailsAvailable ? <p role="status" className="text-sm text-muted-foreground">{data.unavailableReason ?? "جزئیات تاریخی این عملیات در دسترس نیست."}</p> : <>
        <p className="text-xs text-muted-foreground">مقادیر مربوط به زمان عملیات هستند. عنوان ارز تاریخی ثبت نشده است.</p>
        <KoochTable aria-label="مقادیر تاریخی تغییر تقویم">
          <KoochTableHeader><KoochTableRow>
            <KoochTableHead>اتاق</KoochTableHead><KoochTableHead>تاریخ</KoochTableHead>
            {current.kind === "pricing" && <KoochTableHead>نوع مهمان</KoochTableHead>}
            <KoochTableHead>قبل</KoochTableHead><KoochTableHead>بعد</KoochTableHead>
          </KoochTableRow></KoochTableHeader>
          <KoochTableBody>{current.data.items.map(cell => <KoochTableRow key={`${cell.roomTypeId}:${cell.date}:${"guestType" in cell ? cell.guestType : "inventory"}`}>
            <KoochTableCell><div className="space-y-1 text-xs">
              <div>نام هنگام عملیات: {cell.historicalRoomName ?? "ثبت نشده"}</div>
              <div>نام فعلی: {cell.currentRoomName ?? "در دسترس نیست"}</div>
              <div className="text-muted-foreground">شناسه اتاق: {number(cell.roomTypeId)}</div>
              {"physicalCapacity" in cell && <><div>ظرفیت فیزیکی تاریخی: {number(cell.physicalCapacity)}</div><div>ظرفیت اشغال‌شده تاریخی: {number(cell.claimedCapacity)}</div></>}
            </div></KoochTableCell>
            <KoochTableCell><time dateTime={cell.date}>{formatCalendarDate(cell.date, "jalali", "ثبت نشده")}</time></KoochTableCell>
            {"guestType" in cell && <KoochTableCell>{cell.guestType === "Iranian" ? "ایرانی" : "خارجی"}</KoochTableCell>}
            <KoochTableCell>{"basePrice" in cell.before ? cell.before.recordExists ? number(cell.before.basePrice) : "رکورد وجود نداشت" : <InventoryValue value={cell.before} />}</KoochTableCell>
            <KoochTableCell>{"basePrice" in cell.after ? cell.after.recordExists ? number(cell.after.basePrice) : "رکورد وجود نداشت" : <InventoryValue value={cell.after} />}</KoochTableCell>
          </KoochTableRow>)}</KoochTableBody>
        </KoochTable>
        {data.items.length === 0 && <p role="status">سلولی برای نمایش وجود ندارد.</p>}
        <nav aria-label="صفحه‌بندی جزئیات" className="flex items-center justify-between gap-2 text-sm">
          <KoochButton size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>صفحه قبل</KoochButton>
          <span>صفحه {number(page)} از {number(pageCount)} · {number(data.totalCount)} سلول</span>
          <KoochButton size="sm" variant="outline" disabled={page >= pageCount} onClick={() => setPage(value => value + 1)}>صفحه بعد</KoochButton>
        </nav>
      </>}
    </div>}
  </KoochDialog>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { apiRequest, ApiRequestError, type AvailabilityStatus, type InventoryAdjustmentPreview, type InventoryDayResponse } from "@/lib/owner-api";
import { formatCalendarDate } from "@/lib/date-utils";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochButton } from "@/components/KoochButton";
import { KoochAlert } from "@/components/KoochAlert";
import { KoochTable, KoochTableHeader, KoochTableHead, KoochTableBody, KoochTableRow, KoochTableCell } from "@/components/KoochTable";
import type { CalendarRangeApplyPayload } from "@/components/CalendarRangeGridEditor";

const number = (value: number) => value.toLocaleString("fa-IR");

/** Existing calendar safeguard, shared without changing its historical thresholds. */
export function requiresBulkCalendarConfirmation(payload: Pick<CalendarRangeApplyPayload, "items" | "selectionRangeCount">) {
  return new Set(payload.items.map(item => item.date)).size > 14 || (payload.selectionRangeCount ?? 1) > 3;
}

type InventoryUpdate = {
  items: { roomTypeId: number; date: string }[];
  remainingCapacity: number;
  isClosed?: false;
  status?: AvailabilityStatus;
};

export function remainingInventoryRequest(items: InventoryUpdate["items"], value: number, status?: AvailabilityStatus): InventoryUpdate {
  return {
    items, remainingCapacity: value,
    // A positive explicit allocation reopens sales; zero is not a permanent closure.
    ...(value > 0 || status ? { isClosed: false as const, ...(status ? { status } : {}) } : {}),
  };
}

export function useInventoryAdjustmentReview(propertyId: number) {
  const [review, setReview] = useState<{ preview: InventoryAdjustmentPreview; stale: boolean; protectiveWarning?: string } | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const currentProperty = useRef(propertyId);
  currentProperty.current = propertyId;
  useEffect(() => {
    mounted.current = true;
    setReview(null);
    return () => {
      mounted.current = false;
      resolver.current?.(false);
      resolver.current = null;
    };
  }, [propertyId]);

  function resolve(confirmed: boolean) {
    resolver.current?.(confirmed);
    resolver.current = null;
    setReview(null);
  }

  async function save(request: InventoryUpdate, options?: { confirm: () => boolean | Promise<boolean>; protectiveWarning?: string }): Promise<InventoryDayResponse[] | null> {
    if (busy.current) return null;
    busy.current = true;
    const path = `/owner/properties/${propertyId}/inventory/bulk-cells`;
    const post = <T,>(url: string, body: object) => apiRequest<T>(url, { method: "POST", body: JSON.stringify(body) });
    try {
      let preview = await post<InventoryAdjustmentPreview>(`${path}/preview`, request);
      if (!mounted.current || currentProperty.current !== propertyId) return null;
      let needsReview = preview.hasConflicts;
      let stale = false;
      // Preview first: a conflict review absorbs the existing protective warning, not a second dialog.
      if (!needsReview && options && !(await options.confirm())) return null;
      for (;;) {
        if (!mounted.current || currentProperty.current !== propertyId) return null;
        if (needsReview) {
          const confirmed = await new Promise<boolean>(accept => {
            resolver.current = accept;
            setReview({ preview, stale, protectiveWarning: options?.protectiveWarning });
          });
          if (!confirmed) return null;
        }
        if (!mounted.current || currentProperty.current !== propertyId) return null;
        try {
          const updated = await post<InventoryDayResponse[]>(path, {
            ...request,
            ...(needsReview ? { confirmAdjustedCapacity: true, adjustmentReviewHash: preview.reviewHash } : {}),
          });
          return mounted.current && currentProperty.current === propertyId ? updated : null;
        } catch (error) {
          const body = error instanceof ApiRequestError ? error.body as { code?: string; preview?: InventoryAdjustmentPreview } | null : null;
          if (!body?.preview || !["InventoryCapacityConflict", "InventoryAdjustmentChanged"].includes(body.code ?? "")) throw error;
          // Both a raced strict update and a stale confirmation require a new explicit review.
          preview = body.preview;
          stale = true;
          needsReview = true;
        }
      }
    } finally { busy.current = false; }
  }

  return { save, review, resolve };
}

export function InventoryAdjustmentReview({ review, onResolve, roomNames }: {
  review: { preview: InventoryAdjustmentPreview; stale: boolean; protectiveWarning?: string } | null;
  onResolve: (confirmed: boolean) => void;
  roomNames: ReadonlyMap<number, string>;
}) {
  const preview = review?.preview;
  return <KoochDialog open={!!review} onOpenChange={open => { if (!open) onResolve(false); }}
    title="بررسی تعدیل موجودی" size="md" className="!h-auto" rootClassName="!z-[110]"
    footer={<><KoochButton type="button" variant="outline" onClick={() => onResolve(false)}>انصراف</KoochButton>
      <KoochButton type="button" onClick={() => onResolve(true)}>اعمال موجودی مجاز</KoochButton></>}>
    {preview && <div className="space-y-3">
      {review.stale && <KoochAlert variant="warning">موجودی تغییر کرده است. پیشنهاد جدید را بررسی و دوباره تأیید کنید.</KoochAlert>}
      {review.protectiveWarning && <KoochAlert variant="warning">{review.protectiveWarning}</KoochAlert>}
      {preview.conflicts.some(item => item.requiresCorrection) && <KoochAlert variant="warning">موجودی تنظیم‌شدهٔ برخی روزها ناسازگار است؛ فقط با تأیید شما و بدون تغییر رزروها، ظرفیت تنظیم‌شده اصلاح می‌شود.</KoochAlert>}
      <p className="text-sm text-foreground">موجودی درخواستی: {number(preview.requestedRemainingCapacity)}؛ {number(preview.affectedDateCount)} روز، {number(preview.affectedRoomTypeCount)} نوع اتاق، {number(preview.affectedCellCount)} سلول؛ {number(preview.conflicts.length)} تعارض.</p>
      <p className="text-sm text-muted-foreground">{preview.hasConflicts ? "موجودی مجاز هر تاریخ را بررسی کنید؛ مقدار روزهای دارای تعارض فقط با تأیید شما تعدیل می‌شود." : "تعارضی باقی نمانده است؛ نتیجهٔ جدید را دوباره تأیید کنید."}</p>
      <p className="text-sm text-muted-foreground">سلول‌های بدون تعارض، موجودی درخواستی اولیه را دریافت می‌کنند.</p>
      {preview.conflicts.length > 0 && <KoochTable className="!min-w-0">
        <KoochTableHeader><tr><KoochTableHead>اتاق / تاریخ</KoochTableHead><KoochTableHead>مصرف‌شده</KoochTableHead><KoochTableHead>موجودی مجاز</KoochTableHead></tr></KoochTableHeader>
        <KoochTableBody>{preview.conflicts.map(item => <KoochTableRow key={`${item.roomTypeId}|${item.date}`}>
          <KoochTableCell>{roomNames.get(item.roomTypeId) ?? number(item.roomTypeId)}<span className="block text-xs text-muted-foreground">{formatCalendarDate(item.date, "jalali", item.date)}</span></KoochTableCell>
          <KoochTableCell>{number(item.claimedCapacity)}{item.requiresCorrection && <span className="block text-xs text-muted-foreground">ظرفیت تنظیم‌شدهٔ فعلی: {number(item.configuredCapacity)}</span>}</KoochTableCell><KoochTableCell>{number(item.proposedRemainingCapacity)}{item.isAdjusted && <span className="block text-xs text-[var(--theme-warning)]">{item.requiresCorrection ? `اصلاح ظرفیت تنظیم‌شده به ${number(item.proposedConfiguredCapacity)}` : "تعدیل پیشنهادی"}</span>}</KoochTableCell>
        </KoochTableRow>)}</KoochTableBody>
      </KoochTable>}
    </div>}
  </KoochDialog>;
}

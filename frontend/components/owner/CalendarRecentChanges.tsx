"use client";

import { KoochButton } from "@/components/KoochButton";
import { KoochIcon } from "@/components/KoochIcon";
import type { useCalendarOperationHistory } from "./useCalendarOperationHistory";

const labels = { inventoryUpdate: "موجودی", pricingUpdate: "نرخ", pricingCopy: "کپی نرخ" };

export function CalendarRecentChanges({ history }: { history: ReturnType<typeof useCalendarOperationHistory> }) {
  if (!history.items.length) return null;
  return <section aria-label="تغییرات اخیر تقویم" dir="rtl" className="flex min-w-0 flex-1 items-center gap-2">
    <ol className="min-w-0 text-xs leading-3 text-muted-foreground">
      {history.items.slice(0, 3).map(item => <li key={item.operationId} className="truncate" title={`${labels[item.kind]} — ${item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز`}>
        <time dateTime={item.recordedAt}>{new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(item.recordedAt))}</time>
        {" · "}{labels[item.kind]}{" · "}{item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز
      </li>)}
    </ol>
    <KoochButton key={history.items[0].operationId} activationMode="hold" holdDuration={3000} size="sm" variant="outline"
      icon={<KoochIcon name="reset" />} loading={history.undoing} disabled={history.busy && !history.undoing}
      loadingText="در حال بازگردانی..." onClick={() => history.undo(history.items[0].operationId)}>
      بازگشت آخرین تغییر
    </KoochButton>
  </section>;
}

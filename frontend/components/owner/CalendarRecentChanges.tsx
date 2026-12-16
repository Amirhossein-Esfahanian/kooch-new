"use client";

import { KoochButton } from "@/components/KoochButton";
import { KoochIcon } from "@/components/KoochIcon";
import type { useCalendarOperationHistory } from "./useCalendarOperationHistory";

const labels = { inventoryUpdate: "موجودی", pricingUpdate: "نرخ", pricingCopy: "کپی نرخ" };

export function CalendarRecentChanges({ history, presentation = "compact" }: {
  history: ReturnType<typeof useCalendarOperationHistory>;
  presentation?: "compact" | "inventory";
}) {
  if (!history.items.length) return null;
  const structured = presentation === "inventory";
  const list = <div className={structured ? "min-w-0 flex-1" : "contents"}>
    <ol tabIndex={structured ? 0 : undefined} aria-label={structured ? "فهرست تغییرات اخیر" : undefined}
      className={structured ? "max-h-[3.75rem] min-w-0 flex-1 overflow-y-auto rounded-lg border border-border text-xs text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" : "min-w-0 text-xs leading-3 text-muted-foreground"}>
      {(structured ? history.items : history.items.slice(0, 3)).map(item => <li key={item.operationId} className={structured ? "grid h-5 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border px-2 last:border-b-0" : "truncate"} title={`${labels[item.kind]} — ${item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز`}>
        {!structured && <time dateTime={item.recordedAt}>{new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(item.recordedAt))}</time>}
        {structured ? <><span className="truncate">{labels[item.kind]}</span><span className="whitespace-nowrap">{item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز</span></> : <> · {labels[item.kind]} · {item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز</>}
      </li>)}
    </ol>
    {structured && <p className="mt-1 text-[10px] leading-3 text-muted-foreground">هر بازگردانی آخرین تغییر را برمی‌گرداند.</p>}
  </div>;
  const undo = <KoochButton key={history.items[0].operationId} activationMode="hold" holdDuration={3000} size="sm" variant="outline"
      progressColor={structured ? "var(--primary)" : undefined}
      icon={<KoochIcon name="reset" />} loading={history.undoing} disabled={history.busy && !history.undoing}
      loadingText="در حال بازگردانی..." onClick={() => history.undo(history.items[0].operationId)}>
      {structured ? "بازگردانی" : "بازگشت آخرین تغییر"}
    </KoochButton>;
  return <section aria-label="تغییرات اخیر تقویم" dir="rtl" className="flex min-w-0 flex-1 items-center gap-2">
    {structured ? <>{undo}{list}</> : <>{list}{undo}</>}
  </section>;
}

"use client";

import { useEffect, useId, useState } from "react";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import { KoochButton } from "@/components/KoochButton";
import { KoochIcon } from "@/components/KoochIcon";
import type { CalendarHistoryScope } from "@/lib/calendar-operation-history";
import type { PricingGuestType } from "@/lib/owner-api";
import { CalendarOperationDetailsDialog } from "./CalendarOperationDetailsDialog";
import type { useCalendarOperationHistory } from "./useCalendarOperationHistory";

const labels = { inventoryUpdate: "موجودی", pricingUpdate: "نرخ", pricingCopy: "کپی نرخ" };

export type CalendarDetailsContext = { propertyId: number; calendarType: "inventory" } | { propertyId: number; calendarType: "pricing"; guestType: PricingGuestType };

export function CalendarRecentChanges({ history, context, presentation = "compact", onDetailsOpenChange }: {
  history: ReturnType<typeof useCalendarOperationHistory>;
  context: CalendarDetailsContext;
  presentation?: "compact" | "inventory";
  onDetailsOpenChange?: (open: boolean) => void;
}) {
  const session = useAuthSession();
  const undoTooltipId = useId();
  const userId = session.authenticated && !session.loading ? session.user?.userId : undefined;
  const scope: CalendarHistoryScope | null = userId ? { ...context, userId } : null;
  const scopeKey = `${userId}:${context.propertyId}:${context.calendarType}:${context.calendarType === "pricing" ? context.guestType : ""}`;
  const [selected, setSelected] = useState<{ scopeKey: string; operationId: string } | null>(null);
  const detailsOpen = !!scope && selected?.scopeKey === scopeKey;
  useEffect(() => { setSelected(null); }, [scopeKey]);
  useEffect(() => {
    onDetailsOpenChange?.(detailsOpen);
    return () => onDetailsOpenChange?.(false);
  }, [detailsOpen, onDetailsOpenChange]);
  const dialog = detailsOpen && selected && scope && <CalendarOperationDetailsDialog
    key={`${scopeKey}:${selected.operationId}`} scope={scope} operationId={selected.operationId} onClose={() => setSelected(null)} />;
  if (!history.items.length) return dialog;
  const structured = presentation === "inventory";
  const list = <div className={structured ? "min-w-0 flex-1" : "contents"}>
    <ol tabIndex={structured ? 0 : undefined} aria-label={structured ? "فهرست تغییرات اخیر" : undefined}
      className={structured ? "box-content max-h-[4.5rem] min-w-0 flex-1 overflow-y-auto rounded-lg border border-border text-[11px] text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" : "min-w-0 flex-1 text-[11px] leading-3 text-muted-foreground"}>
      {(structured ? history.items : history.items.slice(0, 3)).map((item, index) => <li key={item.operationId} className={structured ? "h-6 border-b border-border last:border-b-0" : "truncate"} title={`${labels[item.kind]} — ${item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز`}>
        <button type="button" className={`w-full text-right hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${structured ? "grid h-full grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-1 px-2" : "truncate"}`}
          aria-label={`جزئیات ${labels[item.kind]}، ردیف ${(index + 1).toLocaleString("fa-IR")}`}
          aria-haspopup="dialog" disabled={!scope} onClick={() => setSelected({ scopeKey, operationId: item.operationId })}>
        {structured && <span aria-label={`ردیف ${(index + 1).toLocaleString("fa-IR")}`}>{(index + 1).toLocaleString("fa-IR")}</span>}
        {!structured && <time dateTime={item.recordedAt}>{new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit" }).format(new Date(item.recordedAt))}</time>}
        {structured ? <><span className="truncate">{labels[item.kind]}</span><span className="whitespace-nowrap">{item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز</span></> : <> · {labels[item.kind]} · {item.affectedRoomDayCount.toLocaleString("fa-IR")} اتاق/روز</>}
        </button>
      </li>)}
    </ol>
  </div>;
  const undo = <div className="group relative shrink-0">
    <KoochButton key={history.items[0].operationId} activationMode="hold" holdDuration={3000} size="sm" variant="outline"
      className="h-9 w-9 min-w-0 shrink-0 !p-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
      aria-label={history.undoing ? "در حال بازگردانی..." : structured ? "بازگردانی" : "بازگشت آخرین تغییر"}
      aria-describedby={undoTooltipId}
      style={{ gap: 0 }}
      progressColor={structured ? "var(--primary)" : undefined}
      icon={<KoochIcon name="undo" size="sm" mirrorInRtl={false} style={{ width: 16, height: 16 }} />} loading={history.undoing} disabled={history.busy && !history.undoing}
      loadingText={structured && !history.undoing ? undefined : <span className="sr-only">در حال بازگردانی...</span>} onClick={() => history.undo(history.items[0].operationId)}>
      <span className="sr-only">{structured ? "بازگردانی" : "بازگشت آخرین تغییر"}</span>
    </KoochButton>
    <span id={undoTooltipId} role="tooltip" className={`pointer-events-none invisible absolute z-30 whitespace-nowrap rounded border border-border bg-popover px-2 py-1 text-[11px] text-popover-foreground opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 ${structured ? "start-full top-1/2 ms-1 -translate-y-1/2" : "bottom-full end-0 mb-1"}`}>بازگردانی</span>
  </div>;
  return <><section aria-label="تغییرات اخیر تقویم" dir="rtl" className={structured ? "relative flex h-full min-w-0 flex-1 flex-col justify-center pb-4" : "flex min-w-0 flex-1 items-center gap-2"}>
    {structured ? <><div className="flex w-full min-w-0 items-center gap-2">{undo}{list}</div>
      <p className="absolute bottom-0 right-0 w-full text-right text-[10px] leading-3 text-muted-foreground">هر بازگردانی آخرین تغییر را برمی‌گرداند.</p></> : <>{list}{undo}</>}
  </section>{dialog}</>;
}

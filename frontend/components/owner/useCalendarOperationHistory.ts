"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import { applyInventoryUndo, applyPricingUndo, previewInventoryUndo, previewPricingUndo,
  type PricingGuestType } from "@/lib/owner-api";
import { latestCalendarOperation, readCalendarOperationHistory, recordSuccessfulCalendarOperation,
  removeLatestCalendarOperation, type CalendarHistoryOperation, type CalendarHistoryScope,
  type CalendarOperationKind } from "@/lib/calendar-operation-history";
import { formatInventoryError } from "@/lib/inventory-errors";

export function useCalendarOperationHistory(propertyId: number, calendarType: "inventory" | "pricing",
  guestType: PricingGuestType, refresh: () => Promise<void>) {
  const session = useAuthSession();
  const userId = session.authenticated && !session.loading ? session.user?.userId : undefined;
  const scope: CalendarHistoryScope | null = userId ? calendarType === "inventory"
    ? { userId, propertyId, calendarType } : { userId, propertyId, calendarType, guestType } : null;
  const key = `${userId}:${propertyId}:${calendarType}:${guestType}`;
  const live = useRef(key); live.current = key;
  const generation = useRef({ key, value: 0 });
  if (generation.current.key !== key) generation.current = { key, value: generation.current.value + 1 };
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  const mounted = useRef(false);
  const lock = useRef<symbol | null>(null);
  const controller = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<"write" | "undo" | null>(null);
  const [stored, setStored] = useState<{ key: string; items: CalendarHistoryOperation[] }>({ key, items: [] });
  const sync = () => { if (mounted.current && live.current === key) setStored({ key, items: scope ? readCalendarOperationHistory(scope) : [] }); };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; controller.current?.abort(); };
  }, []);
  useEffect(() => {
    sync();
    const timer = setInterval(sync, 15_000); // Lazy storage expiry without extending its inactivity clock.
    return () => { clearInterval(timer); controller.current?.abort(); };
    // Identity and calendar scope, deliberately not month or recreated callback/value objects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  function acquire(next: "write" | "undo") {
    if (lock.current) return null;
    const token = Symbol(next); lock.current = token; setPhase(next);
    const version = generation.current.value;
    const isCurrent = () => mounted.current && live.current === key && generation.current.value === version;
    const finish = () => {
      if (lock.current !== token) return;
      lock.current = null;
      if (mounted.current) setPhase(null);
    };
    return { isCurrent, finish };
  }

  function startWrite() {
    const task = acquire("write");
    if (!task) return null;
    return { ...task, async record(operationId: string | null | undefined, kind: CalendarOperationKind, destination = guestType) {
      if (!operationId || !scope || !task.isCurrent()) return;
      const target: CalendarHistoryScope = kind === "inventoryUpdate" ? { userId: scope.userId, propertyId, calendarType: "inventory" }
        : { userId: scope.userId, propertyId, calendarType: "pricing", guestType: destination };
      try {
        const preview = target.calendarType === "inventory" ? await previewInventoryUndo(propertyId, operationId)
          : await previewPricingUndo(propertyId, operationId);
        if (!task.isCurrent()) return;
        if (preview.operationId !== operationId || preview.propertyId !== propertyId) throw new Error("پاسخ سابقه با عملیات ثبت‌شده مطابقت ندارد.");
        if (target.calendarType === "pricing" && preview.cells.some(cell => !("guestType" in cell) || cell.guestType !== target.guestType))
          throw new Error("نوع مهمان سابقه با قیمت‌گذاری انتخاب‌شده مطابقت ندارد.");
        recordSuccessfulCalendarOperation(target, { operationId, kind, affectedCells: preview.cells });
        sync();
      } catch {
        if (task.isCurrent()) toast.error("تغییر ذخیره شد، اما دریافت سابقهٔ بازگردانی انجام نشد.");
      }
    } };
  }

  async function undo(expectedId: string) {
    if (!scope) return;
    const task = acquire("undo"); if (!task) return;
    const abort = new AbortController(); controller.current = abort;
    try {
      const latest = latestCalendarOperation(scope);
      if (!latest || latest.operationId !== expectedId) throw new Error("آخرین تغییر عوض شده یا سابقه منقضی شده است؛ دوباره بررسی کنید.");
      const preview = scope.calendarType === "inventory" ? await previewInventoryUndo(propertyId, expectedId, abort.signal)
        : await previewPricingUndo(propertyId, expectedId, abort.signal);
      if (!task.isCurrent()) return;
      if (preview.operationId !== expectedId || preview.propertyId !== propertyId) throw new Error("پاسخ بررسی با عملیات انتخاب‌شده مطابقت ندارد.");
      if (scope.calendarType === "pricing" && preview.cells.some(cell => !("guestType" in cell) || cell.guestType !== scope.guestType))
        throw new Error("نوع مهمان عملیات با قیمت‌گذاری انتخاب‌شده مطابقت ندارد.");
      if (!preview.canUndo || !preview.reviewHash) throw new Error(preview.conflicts[0]?.message ?? "بازگردانی این تغییر ایمن نیست.");
      if (latestCalendarOperation(scope)?.operationId !== expectedId) throw new Error("آخرین تغییر عوض شده یا سابقه منقضی شده است؛ دوباره بررسی کنید.");
      const result = scope.calendarType === "inventory" ? await applyInventoryUndo(propertyId, expectedId, preview.reviewHash, abort.signal)
        : await applyPricingUndo(propertyId, expectedId, preview.reviewHash, abort.signal);
      if (!task.isCurrent()) return;
      if (result.operationId !== expectedId) throw new Error("نتیجهٔ بازگردانی با عملیات انتخاب‌شده مطابقت ندارد.");
      if (!removeLatestCalendarOperation(scope, result)) toast.error("بازگردانی انجام شد؛ ذخیرهٔ سابقهٔ مرورگر انجام نشد.");
      sync();
      try { await refreshRef.current(); }
      catch { if (task.isCurrent()) toast.error("بازگردانی انجام شد؛ دریافت اطلاعات تازهٔ تقویم انجام نشد."); }
    } catch (error) {
      if (task.isCurrent() && !abort.signal.aborted) toast.error(formatInventoryError(error));
    } finally { if (controller.current === abort) controller.current = null; task.finish(); }
  }

  return { items: stored.key === key ? stored.items : [], busy: phase !== null, undoing: phase === "undo", startWrite, undo };
}

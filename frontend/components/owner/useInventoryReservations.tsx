"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuthSession } from "@/components/auth/AuthSessionProvider";
import { KoochButton } from "@/components/KoochButton";
import { KoochIcon } from "@/components/KoochIcon";
import { ReservationStatusBadge, type ReservationTableItem } from "@/components/reservations/ReservationTable";
import { ReservationDetailsDialog } from "@/components/reservations/ReservationDetailsDialog";
import { apiRequest, getInventoryReservationSummaries, type InventoryReservationSummaryResponse } from "@/lib/owner-api";
import { canViewOwnerMenuItem } from "@/lib/property-menu-permissions";
import { formatCalendarDate } from "@/lib/date-utils";
import { toPersianDigits } from "@/lib/persian-digits";
import { useAnchoredPopover } from "@/lib/use-anchored-popover";

type ActiveCell = { key: string; scope: string; roomTypeId: number; roomName: string; date: string; claimed: number; keyboard: boolean };

/** One on-demand layer per management calendar, never one request/detail dialog per cell. */
export function useInventoryReservations(propertyId: number, context: "admin" | "owner", scopeKey: string,
  refreshInventory: () => void | Promise<void>) {
  const session = useAuthSession();
  const member = session.propertyMemberships?.find(item => item.propertyId === propertyId && item.isActive && item.membershipStatus === "Active");
  const canView = session.authenticated && !session.loading && (session.platformRole === "SuperAdmin" ||
    (canViewOwnerMenuItem(member?.effectivePermissions, "Bookings") &&
      (session.platformRole !== "AdminAssistant" || session.platformPermissions.includes("ManageReservations"))));
  const scope = `${context}:${propertyId}:${scopeKey}`;
  const [active, setActive] = useState<ActiveCell | null>(null);
  const [response, setResponse] = useState<{ key: string; data: InventoryReservationSummaryResponse } | null>(null);
  const data = response?.key === active?.key ? response?.data : null;
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detail, setDetail] = useState<{ scope: string; reservation: ReservationTableItem } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const detailOrigin = useRef<HTMLButtonElement | null>(null);
  const detailFallback = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useRef(refreshInventory);
  refresh.current = refreshInventory;
  const detailRequest = useRef<AbortController | null>(null);
  const liveScope = useRef(scope);
  liveScope.current = canView ? scope : "";
  const popupId = useId();
  const open = Boolean(canView && active?.scope === scope);
  function cancelLeave() { if (timer.current) clearTimeout(timer.current); }
  function dismiss(restore = false) {
    cancelLeave(); setActive(null); detailRequest.current?.abort();
    if (restore) triggerRef.current?.focus({ preventScroll: true });
  }
  function leave() {
    cancelLeave();
    timer.current = setTimeout(() => {
      if (!panelRef.current?.contains(document.activeElement) && document.activeElement !== triggerRef.current) dismiss();
    }, 250);
  }
  const [position, , portalTarget, nativePopover] = useAnchoredPopover(open, triggerRef, panelRef, false,
    { portal: "dialog", gap: 8, onDismiss: reason => dismiss(reason === "escape") });
  useEffect(() => () => { cancelLeave(); detailRequest.current?.abort(); }, []);
  useEffect(() => {
    setActive(null); setDetail(null); detailRequest.current?.abort();
  }, [scope, canView]);
  useEffect(() => {
    if (!open || !active) return;
    const controller = new AbortController();
    let cancelled = false;
    setResponse(null); setError(""); setDetailBusy(false);
    getInventoryReservationSummaries(propertyId, active.roomTypeId, active.date, controller.signal)
      .then(result => {
        if (cancelled) return;
        setResponse({ key: active.key, data: result });
        // Once per response, not an effect of the refreshed calendar value (which can change again).
        if (result.claimedCapacity !== active.claimed) Promise.resolve(refresh.current()).catch(() => undefined);
      }).catch(caught => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "دریافت رزروها ناموفق بود.");
      });
    return () => { cancelled = true; controller.abort(); detailRequest.current?.abort(); };
  }, [open, active?.key, propertyId, retry]);
  useEffect(() => {
    if (open && active?.keyboard) panelRef.current?.focus({ preventScroll: true });
  }, [open, active?.key, portalTarget]);

  async function showDetails(id: number) {
    if (!canView || detailBusy) return;
    const controller = new AbortController();
    detailRequest.current?.abort(); detailRequest.current = controller;
    setDetailBusy(true); setError("");
    const requestScope = scope;
    const origin = triggerRef.current;
    try {
      const reservation = await apiRequest<ReservationTableItem>(context === "admin"
        ? `/admin/reservations/${id}` : `/owner/properties/${propertyId}/reservations/${id}`, { signal: controller.signal });
      if (controller.signal.aborted || liveScope.current !== requestScope) return;
      detailOrigin.current = origin;
      detailFallback.current = origin?.parentElement?.parentElement?.querySelector<HTMLButtonElement>("button") ?? null;
      setActive(null);
      setDetail({ scope: requestScope, reservation });
      // The existing details read may process expiry; refresh without clearing selection.
      Promise.resolve(refresh.current()).catch(() => undefined);
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "دریافت جزئیات ناموفق بود.");
    } finally { if (!controller.signal.aborted) setDetailBusy(false); }
  }

  const popup = open && active ? <div ref={panelRef} id={popupId} role="dialog" tabIndex={-1}
    aria-label={`رزروهای ${active.roomName}، ${formatCalendarDate(active.date, "jalali", "")}`} dir="rtl"
    popover={nativePopover ? "manual" : undefined}
    className="z-50 w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
    style={{ position: "fixed", inset: "auto", margin: 0, top: position?.top ?? 0, left: position?.left ?? 0,
      maxHeight: position?.maxHeight, visibility: position ? "visible" : "hidden" }}
    onPointerEnter={cancelLeave} onPointerLeave={leave}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== triggerRef.current) dismiss(); }}>
    <div className="flex items-start justify-between gap-2">
      <div><h3 className="font-semibold">{active.roomName}</h3><p className="text-xs text-muted-foreground">{formatCalendarDate(active.date, "jalali", "")}</p></div>
      <KoochButton size="sm" variant="ghost" aria-label="بستن خلاصهٔ رزروها" onClick={() => dismiss(true)}><KoochIcon name="close" className="!h-4 !w-4" /></KoochButton>
    </div>
    {!data && !error && <p role="status" className="py-3 text-muted-foreground">در حال دریافت رزروها…</p>}
    {data && <>
      <p className="py-2 text-xs text-muted-foreground">{toPersianDigits(data.claimedCapacity)} واحد متعهد</p>
      {data.claimedCapacity !== active.claimed && <p role="status" className="mb-2 text-xs text-muted-foreground">اطلاعات موجودی تغییر کرده است؛ فهرست فعلی سرور نمایش داده می‌شود.</p>}
      {data.reservations.length === 0 ? <p className="py-2 text-muted-foreground">رزرو متعهدی برای این روز وجود ندارد.</p> :
        <ul className="divide-y divide-border">{data.reservations.map(row => <li key={row.reservationId} className="space-y-1 py-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <KoochButton size="sm" variant="ghost" disabled={detailBusy} onClick={() => void showDetails(row.reservationId)}>{toPersianDigits(row.reservationNumber ?? row.reservationId)}</KoochButton>
            <ReservationStatusBadge status={row.status} />
          </div>
          {row.guestDisplayName && <p>{row.guestDisplayName}</p>}
          <p className="text-xs text-muted-foreground">ورود: {formatCalendarDate(row.checkInDate, "jalali", "")} · خروج: {formatCalendarDate(row.checkOutDate, "jalali", "")}</p>
          <p className="text-xs text-muted-foreground">{toPersianDigits(row.claimedQuantity)} واحد از این نوع اتاق</p>
        </li>)}</ul>}
    </>}
    {detailBusy && <p role="status">در حال دریافت جزئیات…</p>}
    {error && <div role="alert" className="py-2 text-destructive">{error}<KoochButton size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>تلاش دوباره</KoochButton></div>}
  </div> : null;

  return {
    canView,
    indicator(roomTypeId: number, roomName: string, date: string, claimed: number | undefined) {
      if (!canView || !claimed || claimed <= 0) return null;
      const key = `${scope}:${roomTypeId}:${date}`;
      function activate(button: HTMLButtonElement, keyboard: boolean) {
        cancelLeave(); triggerRef.current = button;
        if (keyboard && active?.key === key) panelRef.current?.focus({ preventScroll: true });
        setActive(current => current?.key === key ? current : { key, scope, roomTypeId, roomName, date, claimed: claimed!, keyboard });
      }
      return <KoochButton type="button" size="sm" variant="ghost"
        className="!min-h-5 !h-5 !gap-0.5 !rounded !px-0.5 !py-0 text-[9px] !text-primary"
        aria-label={`${toPersianDigits(claimed)} واحد متعهد؛ رزروهای ${roomName} در ${formatCalendarDate(date, "jalali", "")}`}
        aria-haspopup="dialog" aria-expanded={open && active?.key === key} aria-controls={open && active?.key === key ? popupId : undefined}
        onPointerDown={event => event.stopPropagation()} onPointerEnter={event => { if (event.pointerType === "mouse") activate(event.currentTarget, false); }}
        onPointerLeave={leave} onClick={event => { event.stopPropagation(); activate(event.currentTarget, event.detail === 0); }}
        onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); activate(event.currentTarget, true); } }}>
        <KoochIcon name="capacity" className="!h-3 !w-3" />{toPersianDigits(claimed)}
      </KoochButton>;
    },
    overlay: <>{popup && (portalTarget ? createPortal(popup, portalTarget) : popup)}
      {canView && detail?.scope === scope && <ReservationDetailsDialog open reservation={detail.reservation}
        ownerActivityPropertyId={context === "owner" ? propertyId : undefined}
        onOpenChange={next => { if (!next) {
          setDetail(null);
          (detailOrigin.current?.isConnected ? detailOrigin.current : detailFallback.current)?.focus({ preventScroll: true });
        } }} />}
    </>,
  };
}

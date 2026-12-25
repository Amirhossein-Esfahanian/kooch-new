"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { KoochInput } from "@/components/KoochFormControls";
import { KoochButton } from "@/components/KoochButton";
import { KoochIcon, type KoochIconName } from "@/components/KoochIcon";
import { KoochSvgIcon } from "@/components/KoochSvgIcon";
import { useAnchoredPopover } from "@/lib/use-anchored-popover";
import { getDashboardSearchResults } from "@/lib/dashboard-search";
import { canLookupAdminProperties, lookupAdminProperties, propertySearchResults, type PropertyLookupItem } from "@/lib/dashboard-property-search";
import { lookupReservations, normalizeReservationLookupQuery, reservationLookupDestination, reservationSearchResults, type ReservationLookupItem } from "@/lib/dashboard-reservation-search";
import { ReservationStatusBadge } from "@/components/reservations/ReservationTable";
import type { SettingsSearchContext } from "@/lib/dashboard-settings-search";
import styles from "./DashboardGlobalSearch.module.css";

export type DashboardGlobalSearchProps = {
  workspace: "admin" | "owner";
  context: SettingsSearchContext;
  propertyName?: string;
  accountId?: number;
  darkMode: boolean;
};

export function DashboardGlobalSearch({ workspace, context, propertyName, accountId, darkMode }: DashboardGlobalSearchProps) {
  const router = useRouter();
  const pathname = usePathname();
  const prefix = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoringFocus = useRef(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const local = useMemo(() => getDashboardSearchResults(query, workspace, context, propertyName), [query, workspace, context, propertyName]);
  // Semantic scope keys avoid refetching when parents recreate equivalent context objects.
  const scopeKey = JSON.stringify([workspace, accountId, pathname, context]);
  const term = query.trim();
  const lookupKey = JSON.stringify([scopeKey, term]);
  const lookupEnabled = workspace === "admin" && canLookupAdminProperties(context) && term.length >= 3 && term.length <= 200;
  const [lookup, setLookup] = useState<{ key: string; items: PropertyLookupItem[]; status: "loading" | "ready" | "error" }>({ key: "", items: [], status: "ready" });
  const currentLookup = open && lookup.key === lookupKey ? lookup : undefined;
  const propertyItems = propertySearchResults(workspace, context, query, currentLookup?.items);
  const reservationTerm = normalizeReservationLookupQuery(query);
  const reservationDestination = reservationLookupDestination(workspace, context);
  const reservationPropertyId = reservationDestination?.propertyId ?? null;
  const reservationEnabled = Boolean(reservationDestination) && reservationTerm.length >= 3 && reservationTerm.length <= 200;
  const reservationKey = JSON.stringify([scopeKey, reservationTerm]);
  const [reservationLookup, setReservationLookup] = useState<{ key: string; items: ReservationLookupItem[]; status: "loading" | "ready" | "error" }>({ key: "", items: [], status: "ready" });
  const currentReservations = open && reservationLookup.key === reservationKey && reservationEnabled ? reservationLookup : undefined;
  const reservationItems = reservationSearchResults(workspace, context, currentReservations?.items);
  const groups = [...local.groups, ...(propertyItems.length ? [{ id: "properties", title: "اقامتگاه‌ها", items: propertyItems }] : []),
    ...(reservationItems.length ? [{ id: "reservations", title: "رزروها", items: reservationItems }] : [])];
  const guidance = local.guidance;
  const items = groups.flatMap(group => group.items);
  const activeIndex = Math.max(0, items.findIndex(item => item.id === activeId));
  const listId = `${prefix}-results`;
  const activeOptionId = open && items.length ? `${prefix}-option-${activeIndex}` : undefined;
  const [position] = useAnchoredPopover(open, anchorRef, panelRef, true, {
    portal: false, gap: 6, maxHeight: height => Math.min(420, height - 32),
    onDismiss: reason => {
      setOpen(false);
      if (reason === "escape") {
        restoringFocus.current = true;
        inputRef.current?.focus({ preventScroll: true });
        restoringFocus.current = false;
      }
    },
  });

  useEffect(() => { setOpen(false); setQuery(""); setActiveId(null); }, [workspace, pathname, accountId, context.ownerProperty?.propertyId]);
  useEffect(() => {
    if (!open || !lookupEnabled) return;
    const controller = new AbortController();
    let active = true;
    setLookup({ key: lookupKey, items: [], status: "loading" });
    const timer = window.setTimeout(() => {
      void lookupAdminProperties(term, controller.signal).then(items => {
        if (active) setLookup({ key: lookupKey, items, status: "ready" });
      }).catch(() => {
        if (active && !controller.signal.aborted) setLookup({ key: lookupKey, items: [], status: "error" });
      });
    }, 300);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [open, lookupEnabled, lookupKey, term]);
  useEffect(() => {
    if (!open || !reservationEnabled) return;
    const controller = new AbortController();
    let active = true;
    setReservationLookup({ key: reservationKey, items: [], status: "loading" });
    const timer = window.setTimeout(() => {
      void lookupReservations(reservationTerm, reservationPropertyId, controller.signal).then(items => {
        if (active) setReservationLookup({ key: reservationKey, items, status: "ready" });
      }).catch(() => {
        if (active && !controller.signal.aborted) setReservationLookup({ key: reservationKey, items: [], status: "error" });
      });
    }, 300);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [open, reservationEnabled, reservationKey, reservationTerm, reservationPropertyId]);
  useEffect(() => {
    function activate(event: KeyboardEvent) {
      if (!event.ctrlKey || event.altKey || (event.code !== "KeyK" && event.key.toLowerCase() !== "k") || event.isComposing ||
          document.querySelector('[role="dialog"][aria-modal="true"]') || context.session.loading ||
          !context.session.authenticated || !context.session.workspaces.includes(workspace)) return;
      event.preventDefault();
      inputRef.current?.focus(); inputRef.current?.select(); setOpen(true);
    }
    document.addEventListener("keydown", activate);
    return () => document.removeEventListener("keydown", activate);
  }, [workspace, context.session]);
  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeOptionId]);

  function choose(id: string) {
    // Resolve again from the current scope/permissions; never use a previous scope's cached href.
    const current = [...getDashboardSearchResults(query, workspace, context, propertyName).groups.flatMap(group => group.items),
      ...propertySearchResults(workspace, context, query, currentLookup?.items),
      ...reservationSearchResults(workspace, context, currentReservations?.items)].find(item => item.id === id);
    if (!current) return;
    let href = current.href;
    if (workspace === "owner" && id.startsWith("reservation:")) {
      const target = new URL(href, "https://kooch.invalid");
      if (pathname === target.pathname) {
        const params = new URLSearchParams(window.location.search);
        params.set("reservationId", target.searchParams.get("reservationId")!);
        href = `${target.pathname}?${params}`;
      }
    }
    setOpen(false); router.push(href);
  }

  let index = 0;
  return <div ref={anchorRef} className={`${styles.search} flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 py-2 md:max-w-md ${darkMode ? "border-white/10 bg-white/5" : "border-slate-200 bg-slate-50"}`}>
    <KoochSvgIcon src="/svgs/search-l.svg" size="sm" className="text-muted-foreground" />
    <KoochInput ref={inputRef} className={styles.input} type="search" role="combobox" autoComplete="off"
      aria-label="جست‌وجوی صفحات، تنظیمات و اقامتگاه‌ها" aria-keyshortcuts="Control+k" aria-autocomplete="list" aria-haspopup="listbox"
      aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={activeOptionId}
      placeholder="جست‌وجوی صفحات و تنظیمات..." value={query}
      onFocus={() => { if (!restoringFocus.current) setOpen(true); }}
      onBlur={event => { if (!panelRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false); }}
      onChange={event => { setQuery(event.target.value); setActiveId(null); setOpen(true); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { if (open) { event.preventDefault(); event.stopPropagation(); setOpen(false); } return; }
        if (["ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault(); setOpen(true);
          if (items.length) setActiveId(items[!open ? event.key === "ArrowDown" ? 0 : items.length - 1
            : (activeIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].id);
        }
        if (event.key === "Enter") { event.preventDefault(); if (!event.repeat && open && items[activeIndex]) choose(items[activeIndex].id); }
        if (event.key === "Tab") setActiveId(null);
      }} />
    {open && <div ref={panelRef} className={styles.panel} dir="rtl"
      style={{ position: "fixed", top: position?.top ?? 0, left: position?.left ?? 0, width: position?.width,
        maxHeight: position?.maxHeight, visibility: position ? "visible" : "hidden" }}>
      <div id={listId} role="listbox" aria-label="نتایج جست‌وجو">
        {groups.map(group => <div key={group.id} role="group" aria-labelledby={`${prefix}-${group.id}`}>
          <p id={`${prefix}-${group.id}`} className={styles.heading}>{group.title}</p>
          {group.items.map(item => {
            const itemIndex = index++;
            const reservation = reservationItems.find(row => row.id === item.id)?.reservation;
            return <button key={item.id} id={`${prefix}-option-${itemIndex}`} type="button" role="option" tabIndex={-1}
              aria-selected={itemIndex === activeIndex} className={styles.result}
              onPointerDown={event => event.preventDefault()} onMouseEnter={() => setActiveId(item.id)}
              onClick={() => choose(item.id)}>
              {item.icon.startsWith("/") ? <KoochSvgIcon src={item.icon} size="md" /> : <KoochIcon name={item.icon as KoochIconName} size="md" />}
              <span className={styles.copy}><span className={styles.title}>{reservation ? <bdi dir="ltr">{item.title}</bdi> : item.title}</span>
                <span className={styles.hierarchy}>{item.hierarchy}</span>
                {item.hint && <span className={styles.hint}>{item.hint}</span>}
                {reservation && <span aria-label="وضعیت ثبت‌شده"><ReservationStatusBadge status={String(reservation.status)} /></span>}</span>
            </button>;
          })}
        </div>)}
      </div>
      {lookupEnabled && (!currentLookup || currentLookup.status !== "ready" || !propertyItems.length) && <p className={styles.message} role="status" aria-label="وضعیت جست‌وجوی اقامتگاه‌ها">
        {!currentLookup || currentLookup.status === "loading" ? "در حال جست‌وجوی اقامتگاه‌ها…"
          : currentLookup.status === "error" ? "جست‌وجوی اقامتگاه‌ها انجام نشد؛ دوباره تلاش کنید."
          : !propertyItems.length ? "اقامتگاهی با دسترسی فعلی پیدا نشد." : null}
      </p>}
      {reservationEnabled && (!currentReservations || currentReservations.status !== "ready" || !reservationItems.length) && <p className={styles.message} role="status" aria-label="وضعیت جست‌وجوی رزروها">
        {!currentReservations || currentReservations.status === "loading" ? "در حال جست‌وجوی رزروها…"
          : currentReservations.status === "error" ? "جست‌وجوی رزروها انجام نشد؛ دوباره تلاش کنید." : "رزروی با دسترسی فعلی پیدا نشد."}
      </p>}
      {!items.length && !lookupEnabled && !reservationEnabled && <p className={styles.message} role="status">{query.trim() ? "نتیجه‌ای با دسترسی فعلی پیدا نشد." : "نام صفحه یا تنظیم موردنظر را جست‌وجو کنید."}</p>}
      {guidance.map(item => <div key={item.id} className={styles.guidance}>
        <p role="status">{item.message}</p>
        {item.href && <KoochButton size="sm" variant="ghost" onClick={() => {
          const current = getDashboardSearchResults(query, workspace, context, propertyName).guidance.find(current => current.id === item.id);
          if (current?.href) { setOpen(false); router.push(current.href); }
        }}>{item.action}</KoochButton>}
      </div>)}
    </div>}
  </div>;
}

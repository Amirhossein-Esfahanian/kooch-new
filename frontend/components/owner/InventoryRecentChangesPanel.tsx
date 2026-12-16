"use client";

import { useEffect, useId, useRef, useState } from "react";
import { KoochIcon } from "@/components/KoochIcon";
import { KoochButton } from "@/components/KoochButton";
import { CalendarRecentChanges } from "./CalendarRecentChanges";
import type { useCalendarOperationHistory } from "./useCalendarOperationHistory";
import styles from "./InventoryRecentChangesPanel.module.css";

export function InventoryRecentChangesPanel({ history, propertyId }: { history: ReturnType<typeof useCalendarOperationHistory>; propertyId: number }) {
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open || detailsOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, detailsOpen]);

  return <div ref={root} className={styles.root} data-open={open} onKeyDown={event => {
    if (event.key === "Escape" && open && !detailsOpen) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
    }
  }}>
    <div id={id} className={styles.panel} inert={!open} aria-hidden={!open}>
      <CalendarRecentChanges history={history} context={{ propertyId, calendarType: "inventory" }} presentation="inventory" onDetailsOpenChange={setDetailsOpen} />
      {!history.items.length && <p className="w-full text-right text-xs text-muted-foreground" dir="rtl">تغییرات اخیر در این بخش نمایش داده می‌شوند.</p>}
    </div>
    <KoochButton ref={trigger} type="button" variant="ghost" size="sm" className={styles.trigger} aria-expanded={open} aria-controls={id}
      aria-label={open ? "بستن تغییرات اخیر" : "تغییرات اخیر"} onClick={() => setOpen(value => !value)}>
      <span className={styles.label} aria-hidden={open}>تغییرات اخیر</span>
      <span className={styles.close} aria-hidden={!open}><KoochIcon name="close" /></span>
    </KoochButton>
  </div>;
}

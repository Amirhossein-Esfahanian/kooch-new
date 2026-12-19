"use client";

import { useEffect, useId, useRef, useState } from "react";
import { KoochIcon } from "@/components/KoochIcon";
import { KoochButton } from "@/components/KoochButton";
import { CalendarRecentChanges } from "./CalendarRecentChanges";
import type { useCalendarOperationHistory } from "./useCalendarOperationHistory";
import styles from "./InventoryRecentChangesPanel.module.css";

export function InventoryRecentChangesPanel({ history, propertyId, disabled = false }: { history: ReturnType<typeof useCalendarOperationHistory>; propertyId: number; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const expanded = open && !disabled;
  useEffect(() => {
    if (!expanded || detailsOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded, detailsOpen]);

  return <div ref={root} className={styles.root} data-open={expanded} onKeyDown={event => {
    if (event.key === "Escape" && expanded && !detailsOpen) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
    }
  }}>
    <div id={id} className={styles.panel} inert={!expanded} aria-hidden={!expanded}>
      {!disabled && <CalendarRecentChanges history={history} context={{ propertyId, calendarType: "inventory" }} presentation="inventory" onDetailsOpenChange={setDetailsOpen} />}
      {!history.items.length && <p className="w-full text-right text-xs text-muted-foreground" dir="rtl">تغییرات اخیر در این بخش نمایش داده می‌شوند.</p>}
    </div>
    <KoochButton ref={trigger} type="button" variant="ghost" size="sm" className={styles.trigger} aria-expanded={expanded} aria-controls={id} disabled={disabled}
      aria-label={expanded ? "بستن تغییرات اخیر" : "تغییرات اخیر"} onClick={() => { if (!disabled) setOpen(value => !value); }}>
      <span className={styles.label} aria-hidden={expanded}>تغییرات اخیر</span>
      <span className={styles.close} aria-hidden={!expanded}><KoochIcon name="close" /></span>
    </KoochButton>
  </div>;
}

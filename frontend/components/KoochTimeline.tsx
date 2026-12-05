import type { ReactNode } from "react";
import styles from "./KoochTimeline.module.css";

export type KoochTimelineItem = {
  id: string;
  title: ReactNode;
  timestamp?: ReactNode;
  status?: ReactNode;
  actor?: ReactNode;
  description?: ReactNode;
};

export function KoochTimeline({ items, orientation = "vertical", label }: {
  items: KoochTimelineItem[];
  orientation?: "horizontal" | "vertical";
  label: string;
}) {
  return <div className={styles.viewport} tabIndex={orientation === "horizontal" && items.length > 1 ? 0 : undefined}
    role={orientation === "horizontal" ? "region" : undefined} aria-label={orientation === "horizontal" ? `${label}، پیمایش افقی` : undefined}>
    <ol className={styles.timeline} data-orientation={orientation} aria-label={label} dir="rtl">
      {items.map((item, index) => <li className={styles.event} key={item.id}>
        <div className={styles.title}>{item.title}</div>
        <div className={styles.markerLane} aria-hidden="true">
          <span className={styles.marker} />
          {index < items.length - 1 && <span className={styles.connector} data-timeline-connector />}
        </div>
        <div className={styles.metadata}>
          {[item.timestamp, item.status, item.actor, item.description].map((value, row) =>
            value != null && value !== false && !(typeof value === "string" && !value.trim())
              ? <div key={row}>{value}</div> : null)}
        </div>
      </li>)}
    </ol>
  </div>;
}
